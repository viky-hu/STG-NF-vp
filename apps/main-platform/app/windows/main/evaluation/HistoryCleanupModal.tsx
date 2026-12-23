import { useState, useEffect } from "react";
import {
  type HistoryCleanupRequest,
  type HistoryCleanupResult,
  useEvaluationWorkspace,
} from "./EvaluationWorkspaceProvider";
import { bytes } from "./ReportHistoryPanel";
export function HistoryCleanupModal({ close }: { close: () => void }) {
  const { previewHistoryCleanup, runHistoryCleanup, historyError } =
    useEvaluationWorkspace();
  const [form, set] = useState<HistoryCleanupRequest>({
    mode: "keep_latest",
    keep_count: 20,
    days: 7,
    include_pinned: false,
  });
  const [preview, show] = useState<HistoryCleanupResult>(),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  function change(value: Partial<HistoryCleanupRequest>) {
    show(undefined);
    warn("");
    set({ ...form, ...value });
  }
  useEffect(() => {
    let active = true;
    const timer = setTimeout(
      () =>
        previewHistoryCleanup(form).then(
          (p) => {
            if (active) show(p);
          },
          (e) => {
            if (active) warn(String(e));
          },
        ),
      150,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [form, previewHistoryCleanup]);
  return (
    <div className="evaluation-confirmation-backdrop">
      <section
        role="dialog"
        aria-modal="true"
        aria-label="清理管理"
        className="evaluation-confirmation-dialog history-modal"
      >
        <h2>清理管理</h2>
        <fieldset disabled={busy}>
          <select
            aria-label="清理方式"
            value={form.mode}
            onChange={(e) =>
              change({ mode: e.target.value as HistoryCleanupRequest["mode"] })
            }
          >
            <option value="keep_latest">保留最近的报告</option>
            <option value="older_than_days">删除指定天数以前的报告</option>
            <option value="deduplicate">相同片段与管线只保留最新</option>
            <option value="legacy_pipeline">删除旧管线报告</option>
            <option value="video_only">仅释放视频，保留曲线</option>
            <option value="all">删除全部报告</option>
          </select>
          {form.mode === "keep_latest" && (
            <label>
              保留份数{" "}
              <input
                type="number"
                min="0"
                value={form.keep_count}
                onChange={(e) => change({ keep_count: +e.target.value })}
              />
            </label>
          )}
          {form.mode === "older_than_days" && (
            <label>
              天数{" "}
              <input
                type="number"
                min="0"
                value={form.days}
                onChange={(e) => change({ days: +e.target.value })}
              />
            </label>
          )}
          <label>
            <input
              type="checkbox"
              checked={!form.include_pinned}
              onChange={(e) => change({ include_pinned: !e.target.checked })}
            />{" "}
            保护已置顶报告
          </label>
        </fieldset>
        <p aria-live="polite">
          {preview ? (
            <>
              命中 {preview.matched_count} 份 · 预计释放{" "}
              {bytes(preview.estimated_freed_bytes ?? 0)}
              <br />
              保护置顶 {preview.pinned_protected_count} 份 · 清除孤儿文件{" "}
              {preview.orphan_file_count} 个 · 跳过 {preview.skipped_ids.length}{" "}
              项
            </>
          ) : (
            error || "正在预览…"
          )}
        </p>
        <p>
          {form.mode === "video_only"
            ? "视频删除后仍可浏览与导出曲线。"
            : "将永久删除命中的报告、视频及未索引文件，无法撤销。"}
        </p>
        {historyError && <p role="alert">{historyError}</p>}
        <footer className="history-line">
          <button disabled={busy} onClick={close}>
            取消
          </button>
          <button
            className="evaluation-primary-button"
            disabled={
              busy ||
              !preview ||
              !(preview.matched_count || preview.orphan_file_count)
            }
            onClick={async () => {
              wait(true);
              if (await runHistoryCleanup(form)) close();
              else wait(false);
            }}
          >
            {busy ? "正在清理…" : "确认清理"}
          </button>
        </footer>
      </section>
    </div>
  );
}
