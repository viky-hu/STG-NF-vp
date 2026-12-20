import { useState } from "react";
import dynamic from "next/dynamic";
import { useEvaluationWorkspace } from "../evaluation/EvaluationWorkspaceProvider";
const Chart = dynamic(() => import("echarts-for-react"), { ssr: false });
export function OverviewDashboard() {
  const { status } = useEvaluationWorkspace(),
    s = status?.evaluation;
  const [detail, more] = useState(false);
  if (!s)
    return (
      <section className="evaluation-page">
        {status?.checkpoint_ready ? "尚未找到与自训权重匹配的实验记录。" : "自训模型未就绪。"}
      </section>
    );
  const history = s.training_history;
  return (
    <section className="evaluation-page local-page local-page-full experiment-page" aria-label="训练实验">
      <div className="evaluation-summary-panel">
        <header className="evaluation-summary-heading">
          <h2>ShanghaiTech · 帧级 Micro AUC</h2>
          <div className="evaluation-summary-overall">
            <span>{s.clip_count} 段测试视频</span>
            <span>{s.frame_count.toLocaleString()} 帧</span>
            <strong>{(100 * s.frame_level_micro_auc).toFixed(2)}%</strong>
          </div>
        </header>
        <div className="metrics">
          {s.shanghaitech_hr && (
            <span>
              ShanghaiTech-HR · 帧级 Micro AUC{" "}
              <b>
                {(s.shanghaitech_hr.frame_level_micro_auc * 100).toFixed(2)}%
              </b>
              　{s.shanghaitech_hr.clip_count} 段 /{" "}
              {s.shanghaitech_hr.frame_count.toLocaleString()} 帧
            </span>
          )}
          {status?.official_auc != null && (
            <span>
              作者权重 · 本机复测 {(status.official_auc * 100).toFixed(2)}%
            </span>
          )}
        </div>
        <div className="local-actions">
          <button
            className={!detail ? "evaluation-primary-button" : ""}
            onClick={() => more(false)}
          >
            损失与 ROC
          </button>
          <button
            className={detail ? "evaluation-primary-button" : ""}
            onClick={() => more(true)}
          >
            分数分布与样例
          </button>
        </div>
        {detail && s.score_histogram && s.example_timeline ? (
          <div className="local-grid experiment-chart-grid">
            {[false, true].map((t) => {
              const h = s.score_histogram,
                ex = s.example_timeline;
              return (
                <div className="local-panel" key={String(t)}>
                  <h2>{t ? "测试样例 · " + ex.clip : "帧分数分布"}</h2>
                  <Chart
                    style={{ height: "var(--experiment-chart-height)" }}
                    option={{
                      animation: false,
                      tooltip: { trigger: "axis" },
                      legend: { top: 4, left: "center", itemWidth: 18, itemHeight: 9 },
                      grid: { left: 54, right: 18, top: 50, bottom: 48 },
                      xAxis: {
                        type: "category",
                        name: t ? "帧索引" : "异常分数",
                        nameLocation: "middle",
                        nameGap: 28,
                        axisLabel: { hideOverlap: true },
                        data: t
                          ? ex.frame_scores.map((_, i) => i)
                          : h.edges.slice(0, -1).map((n) => n.toFixed(2)),
                      },
                      yAxis: [
                        { type: "value" },
                        { type: "value", show: false, max: 1 },
                      ],
                      color: ["#3152f4", "#c75832"],
                      series: t
                        ? [
                            {
                              name: "逐帧分数",
                              type: "line",
                              showSymbol: false,
                              data: ex.frame_scores,
                            },
                            {
                              name: "异常标注",
                              type: "line",
                              showSymbol: false,
                              yAxisIndex: 1,
                              areaStyle: { opacity: 0.12 },
                              data: ex.anomaly_mask,
                            },
                          ]
                        : [
                            { type: "bar", name: "正常帧", data: h.normal },
                            { type: "bar", name: "异常帧", data: h.abnormal },
                          ],
                    }}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="local-grid experiment-chart-grid">
            {["训练损失 · NLL", "测试集 · ROC"].map((title, i) => (
              <div key={title} className="local-panel">
                <h2>{title}</h2>
                <Chart
                  style={{ height: "var(--experiment-chart-height)" }}
                  option={{
                    animation: false,
                    tooltip: { trigger: "axis" },
                    grid: { left: 45, right: 30, top: 18, bottom: 46 },
                    xAxis: {
                      type: "value",
                      min: i ? 0 : 1,
                      max: i ? 1 : history.length,
                      name: i ? "假阳性率" : "轮次",
                      nameLocation: "middle",
                      nameGap: 24,
                    },
                    yAxis: {
                      type: "value",
                      scale: true,
                      name: i ? "真阳性率" : "Loss",
                      nameLocation: "middle",
                      nameGap: 30,
                    },
                    series: [
                      {
                        type: "line",
                        color: "#3152f4",
                        showSymbol: !i,
                        data: i
                          ? s.roc.fpr.map((x, j) => [x, s.roc.tpr[j]])
                          : history.map((h) => [h.epoch, h.loss]),
                      },
                    ],
                  }}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
