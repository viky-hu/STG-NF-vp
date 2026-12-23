import { useState } from "react";
import { ChartLine, Pin, RefreshCw, Trash2 } from "lucide-react";
import {
  useEvaluationWorkspace,
  type HistoryQuery,
} from "./EvaluationWorkspaceProvider";
import { HistorySparkline } from "./HistorySparkline";

export function bytes(n: number) {
  return n >= 1048576
    ? (n / 1048576).toFixed(1) + " MB"
    : n >= 1024
      ? (n / 1024).toFixed(1) + " KB"
      : n + " B";
}
function Thumb({ url }: { url: string | null }) {
  const [failed, fail] = useState(false);
  return url && !failed ? (
    <img loading="lazy" alt="" src={url} onError={() => fail(true)} />
  ) : (
    <span className="curve-only">
      <ChartLine size={17} />
      仅曲线
    </span>
  );
}
export function ReportHistoryPanel() {
  const {
    historyStorage: s,
    historyItems: rows,
    historyQuery: q,
    setHistoryQuery,
    historyTotal,
    loadHistory,
    historyLoading,
    selectedHistoryId,
    selectHistoryReport,
    updateHistoryReport,
    deleteHistoryReport,
    deleteHistoryBatch,
  } = useEvaluationWorkspace();
  const [batch, toggle] = useState(false),
    [checked, check] = useState<string[]>([]);
  const ids = rows.filter((r) => checked.includes(r.id)).map((r) => r.id);
  function filter(change: Partial<HistoryQuery>) {
    check([]);
    setHistoryQuery({ ...q, offset: 0, ...change });
  }
  return (
    <aside className="history-panel" aria-label="历史报告列表">
      <header className="history-line">
        <strong>
          {s?.report_count ?? 0} 份 · {bytes(s?.total_bytes ?? 0)}
        </strong>
        <button
          aria-label="刷新历史报告"
          disabled={historyLoading}
          onClick={() => loadHistory(q)}
        >
          <RefreshCw size={15} />
        </button>
        <button
          aria-pressed={batch}
          onClick={() => {
            toggle(!batch);
            check([]);
          }}
        >
          {batch ? "退出批量" : "批量"}
        </button>
      </header>
      {s && (
        <div>
          视频 {bytes(s.video_bytes)} · 曲线 {bytes(s.curve_bytes)}
          <div className="history-meter">
            <i
              style={{
                width: (100 * s.video_bytes) / (s.total_bytes || 1) + "%",
              }}
            />
            <i
              style={{
                width: (100 * s.curve_bytes) / (s.total_bytes || 1) + "%",
              }}
            />
          </div>
        </div>
      )}
      <div className="history-filters">
        <input
          type="search"
          aria-label="搜索报告"
          placeholder="搜索视频、路径或备注"
          value={q.q}
          onChange={(e) => filter({ q: e.target.value })}
        />
        <select
          aria-label="筛选结论"
          value={q.verdict}
          onChange={(e) => filter({ verdict: e.target.value })}
        >
          <option value="all">全部结论</option>
          <option value="alert">告警</option>
          <option value="normal">未告警</option>
          <option value="insufficient">评分不足</option>
        </select>
        <select
          aria-label="筛选管线"
          value={q.pipeline}
          onChange={(e) => filter({ pipeline: e.target.value })}
        >
          <option value="all">全部管线</option>
          {["normal-prior-v2", "normal-prior-v1", "legacy"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
        <select
          aria-label="排序"
          value={q.sort}
          onChange={(e) => filter({ sort: e.target.value })}
        >
          <option value="newest">时间最新</option>
          <option value="peak_desc">峰值最高</option>
          <option value="size_desc">体积最大</option>
        </select>
        <label>
          <input
            type="checkbox"
            checked={q.pinned_only}
            onChange={(e) => filter({ pinned_only: e.target.checked })}
          />{" "}
          仅置顶
        </label>
      </div>
      <div className="history-list" aria-busy={historyLoading}>
        {!rows.length && <p>{historyLoading ? "加载中…" : "没有匹配的报告"}</p>}
        {rows.map((r) => (
          <article key={r.id} aria-current={selectedHistoryId === r.id}>
            <button
              className="history-open"
              onClick={() => selectHistoryReport(r.id)}
            >
              <span>
                <Thumb url={r.thumb_url} />
                <HistorySparkline
                  sparkline={r.sparkline}
                  threshold={r.threshold}
                />
              </span>
              <span>
                <strong title={r.clip_name}>{r.clip_name}</strong>
                <b
                  style={{
                    color: r.has_alert
                      ? "#b6323a"
                      : r.coverage_ratio
                        ? "#218c63"
                        : "#b27618",
                  }}
                >
                  {r.verdict}
                </b>
                <time>
                  {new Date(r.created_at * 1000).toLocaleString("zh-CN", {
                    hour12: false,
                  })}
                </time>
                <span>
                  {r.start_sec.toFixed(1)}–{r.end_sec.toFixed(1)} s ·{" "}
                  {bytes(r.total_size_bytes)}
                </span>
                <span>
                  峰值 {r.peak_score?.toFixed(2) ?? "—"} · 覆盖{" "}
                  {(100 * r.coverage_ratio).toFixed(0)}%
                </span>
              </span>
            </button>
            <footer className="history-line">
              {batch && (
                <input
                  type="checkbox"
                  aria-label={"选择 " + r.clip_name}
                  checked={ids.includes(r.id)}
                  onChange={(e) =>
                    check(
                      e.target.checked
                        ? [...ids, r.id]
                        : ids.filter((x) => x !== r.id),
                    )
                  }
                />
              )}
              <small>{r.pipeline}</small>
              {!r.video_exists && "仅曲线"}
              <button
                aria-label={r.pinned ? "取消置顶" : "置顶保护"}
                aria-pressed={r.pinned}
                onClick={() => updateHistoryReport(r.id, { pinned: !r.pinned })}
              >
                <Pin size={15} fill={r.pinned ? "currentColor" : "none"} />
              </button>
              <button
                aria-label="删除报告"
                disabled={r.pinned}
                title={r.pinned ? "请先取消置顶" : "删除报告"}
                onClick={() => {
                  if (
                    confirm("永久删除 " + r.clip_name + " 的报告与标注视频？")
                  )
                    void deleteHistoryReport(r.id);
                }}
              >
                <Trash2 size={15} />
              </button>
            </footer>
          </article>
        ))}
      </div>
      {historyTotal > 100 && (
        <div className="history-line">
          <button
            disabled={!q.offset}
            onClick={() => filter({ offset: q.offset - 100 })}
          >
            上一页
          </button>
          {q.offset / 100 + 1} / {Math.ceil(historyTotal / 100)}
          <button
            disabled={q.offset + 100 >= historyTotal}
            onClick={() => filter({ offset: q.offset + 100 })}
          >
            下一页
          </button>
        </div>
      )}
      {batch && (
        <footer className="history-line">
          <button onClick={() => check(rows.map((x) => x.id))}>全选当前</button>
          <button onClick={() => check([])}>取消选择</button>
          <button
            disabled={
              !ids.length || rows.some((x) => x.pinned && ids.includes(x.id))
            }
            title="置顶项需先取消置顶或取消选择"
            onClick={async () => {
              if (confirm("永久删除所选 " + ids.length + " 份报告及视频？")) {
                await deleteHistoryBatch(ids);
                check([]);
              }
            }}
          >
            删除所选 ({ids.length})
          </button>
        </footer>
      )}
    </aside>
  );
}
