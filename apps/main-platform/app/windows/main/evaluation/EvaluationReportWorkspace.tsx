import { ReportSummaryPanel } from "./ReportSummaryPanel";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  useEvaluationWorkspace,
  type Result,
} from "./EvaluationWorkspaceProvider";
import { HistoryCleanupModal } from "./HistoryCleanupModal";
import { ReportHistoryPanel, bytes } from "./ReportHistoryPanel";
const Chart = dynamic(() => import("echarts-for-react"), { ssr: false });
export function EvaluationReportWorkspace() {
  const {
    navigate,
    selectedHistoryReport: r,
    selectedHistoryId: id,
    historyStorage,
    historyItems,
    historyDetailLoading,
    historyLoading,
    historyError,
    selectHistoryReport,
    updateHistoryReport,
    loadHistory,
    historyQuery,
  } = useEvaluationWorkspace();
  const [expanded, toggle] = useState<boolean>(),
    [modal, show] = useState(false);
  const meta = r?.history;
  useEffect(() => {
    if (
      !id &&
      !historyDetailLoading &&
      !historyLoading &&
      !historyError &&
      historyItems.length
    )
      void selectHistoryReport(historyItems[0].id);
  }, [
    id,
    historyDetailLoading,
    historyLoading,
    historyItems,
    historyError,
    selectHistoryReport,
  ]);
  return (
    <section
      className="evaluation-page local-page history-page"
      aria-label="检测报告"
    >
      <div>
        <header className="evaluation-page-header report-toolbar">
          <button
            className="evaluation-secondary-button"
            onClick={() =>
              toggle(
                !(expanded ?? window.matchMedia("(min-width:1121px)").matches),
              )
            }
          >
            历史报告 ({historyStorage?.report_count ?? 0})
          </button>
          {r && (
            <div className="report-heading">
              <h1>{r.verdict}</h1>
              <span>
                {r.clip.name} · {(r.first_frame / r.fps).toFixed(2)}–
                {(r.stop_frame / r.fps).toFixed(2)} s
              </span>
            </div>
          )}
          {meta && (
            <>
              <button
                className="evaluation-secondary-button"
                aria-pressed={meta.pinned}
                onClick={() =>
                  updateHistoryReport(meta.id, { pinned: !meta.pinned })
                }
              >
                {meta.pinned ? "取消置顶" : "置顶保护"}
              </button>
              <a
                className="evaluation-secondary-button"
                download
                href={meta.export_url}
              >
                导出曲线 JSON
              </a>
            </>
          )}
          {r &&
            (r.video_url ? (
              <a
                className="evaluation-secondary-button"
                download="stgnf.mp4"
                href={r.video_url}
              >
                保存标注视频
              </a>
            ) : (
              <button
                className="evaluation-secondary-button"
                disabled
                title="视频已释放"
              >
                保存标注视频 · 视频已释放
              </button>
            ))}
          <button
            className="evaluation-secondary-button"
            onClick={() => show(true)}
          >
            清理管理
          </button>
        </header>
        {historyError && (
          <button role="alert" onClick={() => loadHistory(historyQuery)}>
            {historyError} · 重试
          </button>
        )}
      </div>
      <div className="history-layout" data-expanded={expanded}>
        {expanded !== false && <ReportHistoryPanel />}
        <div className="history-detail">
          {meta && (
            <div className="history-metrics">
              <span>峰值 {meta.peak_score?.toFixed(2) ?? "—"}</span>
              <span>均值 {meta.mean_score?.toFixed(2) ?? "—"}</span>
              <span>P95 {meta.p95_score?.toFixed(2) ?? "—"}</span>
              <span>告警 {meta.alert_count} 段</span>
              <span>{meta.pipeline}</span>
              <span>{bytes(meta.total_size_bytes)}</span>
              <input
                key={meta.id + meta.note}
                aria-label="报告备注"
                placeholder="添加备注，回车保存"
                maxLength={200}
                defaultValue={meta.note}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing)
                    e.currentTarget.blur();
                }}
                onBlur={(e) => {
                  if (e.target.value !== meta.note)
                    void updateHistoryReport(meta.id, { note: e.target.value });
                }}
              />
            </div>
          )}
          {r ? (
            <ReportView key={id} r={r} activeId={id} />
          ) : historyDetailLoading || historyLoading ? (
            <p>正在读取报告…</p>
          ) : (
            <div>
              {historyStorage?.report_count
                ? "请选择历史报告"
                : "完成一次视频检测后可查看对应报告。"}{" "}
              <button
                className="evaluation-primary-button"
                onClick={() => navigate("run")}
              >
                返回检测
              </button>
            </div>
          )}
        </div>
      </div>
      {modal && <HistoryCleanupModal close={() => show(false)} />}
    </section>
  );
}
function ReportView({ r, activeId }: { r: Result; activeId?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [index, set] = useState(0);
  const [failed, fail] = useState(false);
  const time = (i: number) => ((i + r.first_frame) / r.fps).toFixed(2);
  function seek(i: number) {
    if (video.current) {
      video.current.currentTime = (i + 0.1) / r.fps;
      video.current.pause();
    }
    set(i);
  }
  const peak = r.frame_scores.reduce<number>(
    (best, x, i) =>
      x !== null && (best < 0 || x > r.frame_scores[best]!) ? i : best,
    -1,
  );

  return (
    <div className="local-grid">
      <section className="local-panel">
        {r.video_url && !failed ? (
          <video
            key={activeId}
            onError={() => fail(true)}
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
        ) : (
          <div className="history-released">
            {failed ? "标注视频不可用" : "标注视频已释放"} · 仅保留曲线模式
          </div>
        )}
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
        {r.clip.relative_path === "testing/01_0162" && r.threshold !== null && (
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
  );
}
