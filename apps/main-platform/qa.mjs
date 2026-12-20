import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { join } from "node:path";
const errors = [];
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(9000);
page.on("pageerror", (e) => errors.push(e.message));
page.on("response", (r) => {
  if (r.status() >= 400) errors.push(r.status() + " " + r.url());
});
const wait = (t) => page.waitForTimeout(t);
async function snap(name) {
  await wait(1100);
  await page.screenshot({
    path: join(
      process.env.STGNF_QA_OUTPUT_DIR || "../../outputs",
      name + ".jpg",
    ),
    quality: 76,
  });
  console.log(name, (await page.locator("body").innerText()).slice(0, 210));
}
try {
  await page.goto(process.env.BASE || "http://127.0.0.1:3110");
  await wait(1800);
  await snap("intro");
  const entry = page.getByRole("button", { name: "本地检测", exact: true });
  await entry.click();
  await page
    .locator(".login-placeholder-page[data-agent-entry-stage=loading]")
    .waitFor();
  assert.equal(
    await page.getByRole("button", { name: "进入工作台" }).count(),
    0,
  );
  await page.getByRole("region", { name: "视频选择器" }).waitFor();
  await entry.waitFor({ state: "detached" });
  assert.equal(await page.locator(".topology-mode-nav").count(), 0);
  assert.match(
    await page.locator(".main-window-brand-word").textContent(),
    /STG-NF.*人体姿态异常检测/s,
  );
  const preview = page.getByLabel("原视频预览");
  await page
    .getByRole("button", { name: "播放", exact: true })
    .click({ timeout: 60000 });
  await page.waitForFunction(
    () => document.querySelector("video")?.currentTime > 0.4,
  );
  await page.getByRole("button", { name: "暂停", exact: true }).click();
  assert.ok(
    await preview.evaluate((video) => video.paused && video.videoWidth > 0),
  );
  await page.getByText("设为起点", { exact: true }).click();
  assert.ok(
    Number(await page.locator('input[type="number"]').first().inputValue()) > 0,
  );
  await page.getByText("整段", { exact: true }).click();
  await snap("home");
  await page
    .locator(".evaluation-selector-row")
    .filter({ hasText: "01_0162" })
    .click();
  await page.getByText("开始检测", { exact: true }).click();
  await snap("run");
  await page.getByText("查看报告", { exact: true }).waitFor({ timeout: 90000 });
  await page.getByText("查看报告", { exact: true }).click();
  await wait(1200);
  await snap("report");
  const report = await page.locator(".score-report").innerText();
  for (const text of ["47.7%", "漏报", "104", "71", "2.56", "7.14"])
    assert.ok(report.includes(text), text);
  await page.getByText(/定位最高分/).click();
  await snap("peak");
  assert.ok(await page.locator("video").evaluate((el) => el.currentTime > 0));

  for (const [name, key] of [
    ["模型剖析", "graph"],
    ["训练实验", "training"],
    ["视频检测", "return"],
  ]) {
    await page
      .locator(".main-line-sidebar")
      .getByRole("button", { name: new RegExp(name) })
      .click();
    await snap(key);
    if (key === "graph") {
      const source = page.getByRole("region", { name: "Python 实现" });
      const graph = page.locator(".anatomy-graph");
      const sourceBox = await source.boundingBox();
      const graphBox = await graph.boundingBox();
      assert.ok(
        sourceBox.x >= graphBox.x + graphBox.width &&
          Math.abs(sourceBox.y - graphBox.y) < 2 &&
          sourceBox.height > graphBox.height,
      );
      for (const [step, line] of [
        ["人体姿态", 284],
        ["时空骨架", 179],
        ["可逆变换", 152],
        ["姿态似然", 386],
        ["时间定位", 215],
      ]) {
        await graph.getByRole("button", { name: step }).click();
        assert.equal(
          await source
            .locator(".d1-source-code .is-active")
            .getAttribute("data-source-line"),
          String(line),
        );
      }
      const principleBox = await page.locator(".anatomy-detail").boundingBox();
      assert.ok(principleBox.y >= graphBox.y + graphBox.height);
      assert.ok(Math.abs(principleBox.x - graphBox.x) < 2);
      assert.ok(principleBox.x + principleBox.width <= sourceBox.x);
      assert.ok(
        Math.abs(
          sourceBox.y + sourceBox.height - principleBox.y - principleBox.height,
        ) < 2,
      );
      const connectorWidth = await graph
        .locator(".topology-risk-edge-stroke")
        .first()
        .evaluate((edge) => edge.getBBox().width);
      assert.ok(connectorWidth >= 12);
      const timeline = page.getByRole("region", { name: "从帧分数找告警区间" });
      assert.match(await timeline.innerText(), /告警 · 第 114–116 帧/);
      assert.match(await timeline.innerText(), /117 帧未评分/);
      await source.getByRole("button", { name: "告警区间" }).click();
      assert.equal(
        await source
          .locator(".d1-source-code .is-active")
          .getAttribute("data-source-line"),
        "169",
      );
      await graph.getByRole("button", { name: "姿态似然" }).focus();
      await page.keyboard.press("Space");
      assert.equal(
        await source
          .locator(".d1-source-code .is-active")
          .getAttribute("data-source-line"),
        "386",
      );
      await snap("likelihood");
    }
    if (key === "training") {
      const dashboard = await page.locator(".local-page").innerText();
      for (const text of ["85.96%", "87.32%", "85.94%"])
        assert.ok(dashboard.includes(text), text);
      await page.getByText("分数分布与样例").click();
      await page.locator(".experiment-chart-grid canvas").nth(1).waitFor();
      assert.ok(
        (
          await page
            .locator(".experiment-chart-grid .echarts-for-react")
            .first()
            .boundingBox()
        ).height > 310,
      );
      assert.doesNotMatch(
        await page.locator(".experiment-page").innerText(),
        /SHA-256|本地校准/,
      );
      await snap("distribution");
    }
  }
  await page.getByText("重新选片").click();
  await page.setViewportSize({ width: 1280, height: 720 });
  await snap("small");
  const desktopSidebar = page.locator(".main-line-sidebar");
  await desktopSidebar.getByRole("button", { name: /模型剖析/ }).click();
  const compactSource = page.getByRole("region", { name: "Python 实现" });
  await compactSource.waitFor();
  const compactSourceBox = await compactSource.boundingBox();
  assert.ok(
    await page
      .locator(".anatomy-page")
      .evaluate((panel) => panel.scrollHeight <= panel.clientHeight + 1),
  );
  assert.ok(compactSourceBox.height >= 480);
  await snap("anatomy-1280");
  await page
    .locator(".anatomy-graph")
    .getByRole("button", { name: "时间定位" })
    .click();
  await snap("timeline-1280");
  await desktopSidebar.getByRole("button", { name: /训练实验/ }).click();
  await page.getByText("分数分布与样例").click();
  await page.locator(".experiment-chart-grid canvas").nth(1).waitFor();
  await snap("distribution-1280");
  await desktopSidebar.getByRole("button", { name: /视频检测/ }).click();
  await page.getByRole("button", { name: "收起主导航" }).click();
  await snap("collapsed");
  await page
    .locator(".evaluation-selector-row")
    .filter({ hasText: "07_007" })
    .click();
  await page.getByText("开始检测", { exact: true }).click();
  await page.getByText("查看报告", { exact: true }).waitFor({ timeout: 90000 });
  await snap("normal");
  assert.ok(
    (await page.locator(".local-summary").innerText()).includes("79.2%"),
  );
  await page.getByRole("button", { name: "返回首页" }).click();
  await page.getByRole("button", { name: "本地检测", exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.setViewportSize({ width: 1100, height: 700 });
  await page.getByRole("region", { name: "视频选择器" }).waitFor();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "返回首页" }).click();
  await page.setViewportSize({ width: 660, height: 820 });
  await page.getByRole("button", { name: "本地检测", exact: true }).click();
  const sidebar = page.locator(".main-line-sidebar");
  await sidebar.getByRole("button", { name: /模型剖析/ }).click();
  const narrowGraph = await page.locator(".anatomy-graph").boundingBox();
  const narrowCode = await page
    .getByRole("region", { name: "Python 实现" })
    .boundingBox();
  assert.ok(narrowCode.y >= narrowGraph.y + narrowGraph.height);
  assert.ok(
    await page
      .locator(".anatomy-page")
      .evaluate((panel) => panel.scrollHeight <= panel.clientHeight + 1),
  );
  assert.deepEqual(errors, []);
} catch (e) {
  await snap("failure");
  throw e;
} finally {
  await browser.close();
}
