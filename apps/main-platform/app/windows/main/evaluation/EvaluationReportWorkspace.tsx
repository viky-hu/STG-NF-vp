import { ReportSummaryPanel } from "./ReportSummaryPanel";
import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useEvaluationWorkspace } from "./EvaluationWorkspaceProvider";
const Chart = dynamic(() => import("echarts-for-react"), { ssr: false });
export function EvaluationReportWorkspace() {
  const { job, navigate } = useEvaluationWorkspace(),
    r = job?.result;
  const video = useRef<HTMLVideoElement>(null);
  const [index, set] = useState(0);
  if (!r)
    return (
      <section className="evaluation-page local-page" aria-label="检测报告">
        <div>
          完成一次视频检测后可查看对应报告。　
          <button
            className="evaluation-primary-button"
            onClick={() => navigate("run")}
          >
            返回检测
          </button>
        </div>
      </section>
    );
  const time = (i: number) => ((i + r.first_frame) / r.fps).toFixed(2);
  function seek(i: number) {
    if (video.current) {
      video.current.currentTime = (i + 0.1) / r!.fps;
      video.current.pause();
      set(i);
    }
  }
  const peak = r.frame_scores.reduce<number>(
    (best, x, i) =>
      x !== null && (best < 0 || x > r!.frame_scores[best]!) ? i : best,
    -1,
  );
  return (
    <section className="evaluation-page local-page" aria-label="检测报告">
      <header className="evaluation-page-header report-toolbar">
        <div className="report-heading">
          <h1>{r.verdict}</h1>
          <span>{r.clip.name} · {time(0)}–{time(r.frames_processed)} s</span>
        </div>
        <a
          className="evaluation-secondary-button"
          download="stgnf.mp4"
          href={r.video_url}
        >
          保存标注视频
        </a>
      </header>
      <div className="local-grid">
        <section className="local-panel">
          <video
            className="local-preview"
            playsInline
            controls
            ref={video}
            src={r.video_url}
            onTimeUpdate={(ev) =>
              set(
                Math.min(
                  r.frames_processed - 1,
                  Math.floor(ev.currentTarget.currentTime * r.fps),
                ),
              )
            }
          />
          <p>
            原视频 {time(index)} s　·　帧 {index + r.first_frame}{" "}
            {r.reference?.mask[index] ? "· 标注异常" : ""}　·　分数{" "}
            {r.frame_scores[index]?.toFixed(3) ?? "未评分"}
          </p>
          <div className="local-actions">
            <button onClick={() => seek(Math.max(index - 1, 0))}>上一帧</button>
            <button
              onClick={() => seek(Math.min(index + 1, r.frames_processed - 1))}
            >
              下一帧
            </button>
            {r.intervals.map(([i, j]) => (
              <button key={i} onClick={() => seek(i)}>
                {time(i)} – {time(j)} s
              </button>
            ))}
            {peak >= 0 && (
              <button
                className="evaluation-primary-button"
                onClick={() => seek(peak)}
              >
                定位最高分 · {time(peak)} s
              </button>
            )}
          </div>
        </section>
        <section className="score-report">
          <ReportSummaryPanel r={r} />
          <header className="evaluation-summary-heading">
            <h2>异常分数</h2>
            <span>
              有效帧 {r.scored_frame_count} / {r.frames_processed}
            </span>
          </header>
          {r.scored_frame_count > 0 ? (
            <Chart
              style={{ height: 198 }}
              onEvents={{
                click: (p: { dataIndex: number }) => {
                  if (Number.isInteger(p.dataIndex)) seek(p.dataIndex);
                },
              }}
              option={{
                animation: false,
                tooltip: { trigger: "axis" },
                grid: { top: 24, left: 40, right: 28, bottom: 40 },
                xAxis: {
                  type: "category",
                  data: r.frame_scores.map((_, i) => time(i)),
                  name: "s",
                },
                yAxis: {
                  type: "value",
                  scale: true,
                  max: (v: { max: number }) =>
                    Math.ceil(Math.max(v.max, r.threshold ?? 0) * 1.05),
                },
                series: [
                  {
                    type: "line",
                    data: r.frame_scores,
                    connectNulls: false,
                    showSymbol: true,
                    symbolSize: 5,
                    itemStyle: { opacity: 0.05 },
                    lineStyle: { opacity: 1 },
                    triggerLineEvent: true,
                    color: "#3152f4",
                    areaStyle: { opacity: 0.08 },
                    markLine: {
                      symbol: "none",
                      label: { show: false },
                      data: [
                        { xAxis: index },
                        ...(r.threshold === null
                          ? []
                          : [
                              {
                                yAxis: r.threshold,
                                lineStyle: { color: "#bc3838" },
                              },
                            ]),
                      ],
                    },
                  },
                ],
              }}
            />
          ) : (
            <p>此片段中没有可评分的窗口。</p>
          )}
          <input
            type="range"
            className="local-range"
            aria-label="定位帧"
            min={0}
            max={r.frames_processed - 1}
            value={index}
            onChange={(ev) => seek(+ev.target.value)}
          />
          <p>
            分数不是概率。未触发告警不能证明视频正常，缺少连续骨架的帧无法评分。
          </p>
          {r.clip.relative_path === "testing/01_0162" &&
            r.threshold !== null && (
              <details open>
                <summary>历史漏报记录 · 原评分版本</summary>
                <p>
                  完整片段覆盖 92/193 帧。104 个标注异常帧中 71 帧可评分，最高
                  8.91，低于当时阈值
                  15.92。当前版本使用正常类先验并重新校准，分值不可跨版本比较。
                </p>
              </details>
            )}
        </section>
      </div>
    </section>
  );
}
