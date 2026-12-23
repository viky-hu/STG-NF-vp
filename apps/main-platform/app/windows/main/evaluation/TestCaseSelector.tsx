import { ClipPlayer } from "./ClipPlayer";
import { Search, CheckSquare2, Upload, Play } from "lucide-react";
import { useState } from "react";
import { useEvaluationWorkspace } from "./EvaluationWorkspaceProvider";
export function TestCaseSelector() {
  const {
    clips,
    clip,
    start,
    end,
    choose,
    upload,
    run,
    pending,
    status,
    refresh,
  } = useEvaluationWorkspace();
  const [query, filter] = useState("");
  const visible = clips.filter((item) =>
    item.name.toLowerCase().includes(query.toLowerCase()),
  );
  const duration = clip?.duration_seconds ?? 0;
  return (
    <div className="local-grid">
      <section className="evaluation-selector" aria-label="视频选择器">
        <header className="evaluation-selector-header">
          <h2>视频素材</h2>
          <div className="evaluation-selector-count">
            <strong>{visible.length}</strong>
            <span>段视频</span>
          </div>
        </header>
        <div className="evaluation-selector-toolbar">
          <label className="evaluation-search-control">
            <Search size={15} />
            <input
              value={query}
              onChange={(ev) => filter(ev.target.value)}
              placeholder="搜索视频名称"
            />
          </label>
          <label className="evaluation-secondary-button">
            <Upload size={15} />
            导入视频
            <input
              type="file"
              aria-label="导入视频"
              hidden
              disabled={pending}
              accept=".mp4,.avi,.mkv,.mov,.m4v"
              onChange={(ev) => {
                const f = ev.target.files?.[0];
                if (f) {
                  filter("");
                  void upload(f);
                }
                ev.target.value = "";
              }}
            />
          </label>
        </div>
        <div className="evaluation-selector-list">
          {visible.length === 0 && <p>没有匹配素材，可导入本地视频。</p>}
          {visible.map((item) => (
            <label
              key={item.id}
              className={
                "evaluation-selector-row " +
                (clip?.id === item.id ? "is-selected" : "")
              }
            >
              <input
                type="checkbox"
                checked={clip?.id === item.id}
                onChange={() => choose(item)}
                disabled={pending}
              />
              <span className="evaluation-selector-check">
                {clip?.id === item.id && <CheckSquare2 size={16} />}
              </span>
              <span className="evaluation-selector-main">
                <strong>{item.name}</strong>
                <small>
                  {item.fps_action === "downsampled" && item.source_fps
                    ? `已从 ${item.source_fps.toFixed(2)} 归一至 ${item.fps.toFixed(2)} FPS`
                    : `${item.width} × ${item.height} · ${item.frame_count} 帧 · ${item.fps.toFixed(2)} FPS`}
                </small>
              </span>
              <span className="evaluation-selector-meta">
                <b>{item.duration_seconds} s</b>
                <small>
                  {item.relative_path.startsWith("validation/")
                    ? "校准素材"
                    : item.source === "frames"
                      ? "帧序列"
                      : "本地视频"}
                </small>
              </span>
            </label>
          ))}
        </div>
        <footer className="evaluation-selector-footer">
          <span>导入文件保存在本机视频库 · 最大 2 GiB</span>
          <button onClick={refresh}>刷新</button>
        </footer>
      </section>
      <section className="local-panel">
        {clip ? (
          <>
            <ClipPlayer key={clip.id} clip={clip} />
            <footer className="evaluation-selector-footer">
              <span>
                {end <= start || start < 0 || end > duration
                  ? "请检查区间"
                  : (end - start) * clip.fps < 24
                    ? "不足 24 帧，无法评分"
                    : (end - start).toFixed(2) + " 秒 · 24 帧滑窗"}
                {clip.fps_warning && (
                  <small role="status"><br />{clip.fps_warning}</small>
                )}
              </span>
              <button
                className="evaluation-primary-button"
                onClick={run}
                disabled={
                  pending ||
                  !status?.checkpoint_ready ||
                  start < 0 ||
                  end <= start ||
                  end > duration
                }
              >
                <Play size={16} />
                {pending ? "处理中" : "开始检测"}
              </button>
            </footer>
          </>
        ) : (
          <p>请先选择或导入视频</p>
        )}
      </section>
    </div>
  );
}
