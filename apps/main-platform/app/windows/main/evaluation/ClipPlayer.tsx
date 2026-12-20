import { Pause, Play, RotateCcw } from "lucide-react";
import { useRef, useState } from "react";
import {
  type Clip,
  useEvaluationWorkspace,
} from "./EvaluationWorkspaceProvider";

export function ClipPlayer({ clip }: { clip: Clip }) {
  const video = useRef<HTMLVideoElement>(null);
  const { start, end, setStart, setEnd } = useEvaluationWorkspace();
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [convert, setConvert] = useState(false);
  const [position, setPosition] = useState(0);
  const base = "/api/clips/" + clip.id;
  const duration = clip.duration_seconds;
  function seek(time: number) {
    const player = video.current;
    if (!player || !ready) return;
    player.pause();
    player.currentTime = Math.max(0, Math.min(time, player.duration));
  }
  async function toggle() {
    const player = video.current;
    if (!player) return;
    if (!player.paused) {
      player.pause();
      return;
    }
    try {
      await player.play();
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotAllowedError")
        setFailed(true);
    }
  }
  function mark(set: (time: number) => void) {
    const player = video.current;
    if (!player) return;
    player.pause();
    set(Math.min(duration, Number(player.currentTime.toFixed(2))));
  }
  return (
    <>
      <header className="evaluation-panel-header clip-heading">
        <div>
          <span className="evaluation-eyebrow">CLIP PREVIEW</span>
          <h2>{clip.name}</h2>
        </div>
        {failed ? (
          <button
            className="evaluation-secondary-button"
            onClick={() => {
              setFailed(false);
              video.current?.load();
            }}
          >
            <RotateCcw size={15} />
            重试
          </button>
        ) : (
          <button
            type="button"
            className="evaluation-primary-button"
            onClick={toggle}
            disabled={!ready}
          >
            {playing ? <Pause size={15} /> : <Play size={15} />}
            {playing ? "暂停" : ready ? "播放" : "准备中"}
          </button>
        )}
      </header>
      <video
        className="local-preview"
        ref={video}
        controls
        playsInline
        preload="metadata"
        aria-label="原视频预览"
        poster={base + "/preview?frame=0"}
        src={base + "/video" + (convert ? "?convert=true" : "")}
        onLoadedMetadata={(ev) => {
          setReady(true);
          setFailed(false);
          if (start > 0 && start < duration)
            ev.currentTarget.currentTime = start;
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(ev) => setPosition(ev.currentTarget.currentTime)}
        onError={() => {
          setReady(false);
          setPlaying(false);
          if (
            !convert &&
            clip.source === "video" &&
            /\.(mp4|m4v)$/i.test(clip.relative_path)
          ) {
            setConvert(true);
          } else setFailed(true);
        }}
      />
      {failed ? (
        <p role="alert">预览加载失败，请重试或更换视频。</p>
      ) : (
        <div className="local-actions clip-tools">
          <span>
            {position.toFixed(2)} / {duration.toFixed(2)} 秒
          </span>
          <button disabled={!ready} onClick={() => mark(setStart)}>
            设为起点
          </button>
          <button disabled={!ready} onClick={() => mark(setEnd)}>
            设为终点
          </button>
        </div>
      )}
      <div className="local-actions">
        <label>
          起点 (秒){" "}
          <input
            type="number"
            min={0}
            max={duration}
            step=".01"
            value={start}
            onChange={(ev) => {
              setStart(+ev.target.value);
              seek(+ev.target.value);
            }}
          />
        </label>
        <label>
          终点 (秒){" "}
          <input
            type="number"
            min={0}
            max={duration}
            step=".01"
            value={end}
            onChange={(ev) => {
              setEnd(+ev.target.value);
              seek(+ev.target.value);
            }}
          />
        </label>
        <button
          onClick={() => {
            setStart(0);
            setEnd(duration);
            seek(0);
          }}
        >
          整段
        </button>
      </div>
    </>
  );
}
