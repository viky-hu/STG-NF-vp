import type { Result } from "./EvaluationWorkspaceProvider";
export function ReportSummaryPanel({ r }: { r: Result }) {
  const ref = r.reference;
  const ranges: number[][] = [];
  for (let i = 0; i < r.frame_scores.length; i++) {
    if (r.frame_scores[i] === null) continue;
    const start = i;
    while (i + 1 < r.frame_scores.length && r.frame_scores[i + 1] !== null) i++;
    ranges.push([start, i + 1]);
  }
  return (
    <section className="evaluation-summary-panel local-summary">
      <header className="evaluation-summary-heading">
        <h2>评分覆盖率</h2>
        <div className="evaluation-summary-overall">
          <span>
            {r.scored_frame_count} / {r.frames_processed} 帧
          </span>
          <strong>
            {((100 * r.scored_frame_count) / r.frames_processed).toFixed(1)}%
          </strong>
        </div>
      </header>
      <div className="coverage-rail" aria-label="蓝色为可评分帧，灰色为缺失帧">
        {ranges.map(([start, stop]) => (
          <i
            key={start}
            style={{
              left: (100 * start) / r.frames_processed + "%",
              width: (100 * (stop - start)) / r.frames_processed + "%",
            }}
          />
        ))}
      </div>
      <p>
        蓝色为可评分区间，灰色为缺失帧。
        {r.threshold === null
          ? "未校准，只显示分数。"
          : "告警阈值 " + r.threshold.toFixed(2) + " · 连续 3 帧超阈值"}
        {!!r.stitched_merges && r.stitched_merges > 0 && (
          <> · 自动缝合 {r.stitched_merges} 段断轨</>
        )}
      </p>
      {r.fps_info?.fps_warning && <p>{r.fps_info.fps_warning}</p>}
      {ref && ref.abnormal > 0 && (
        <div className="ref-note">
          <b>
            {r.threshold === null
              ? "参考标注"
              : ref.hits === 0
                ? "漏报 · 未命中标注异常"
                : "命中 " + ref.hits + " 个异常帧"}
          </b>
          　官方标注 {ref.abnormal} 个异常帧，其中 {ref.covered} 帧可评分
          {ref.peak !== null ? "，最高分 " + ref.peak.toFixed(2) : ""}
          。标注仅用于事后核对。
        </div>
      )}
    </section>
  );
}
