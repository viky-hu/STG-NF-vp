"""Frame-rate checks and local, lossless-when-possible video ingestion."""

import hashlib
import json
import math
import subprocess
import uuid
from pathlib import Path

import cv2
import imageio_ffmpeg
import numpy as np

from stgnf_app.config import (
    DUPLICATE_FRAME_MAD_THRESH,
    FPS_PASSTHROUGH_MAX,
    FPS_PASSTHROUGH_MIN,
    HIGH_DUP_RATIO_WARN,
    LOW_FPS_WARN_THRESHOLD,
    TARGET_EVAL_FPS,
)


def probe_video_fps(path: Path, max_sample_pairs: int = 240) -> dict:
    cap = cv2.VideoCapture(str(path))

    def gray():
        ok, frame = cap.read()
        if not ok:
            raise ValueError("无法解码此视频")
        return cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)

    try:
        fps = cap.get(cv2.CAP_PROP_FPS)
        count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        if not cap.isOpened() or not math.isfinite(fps) or fps <= 0 or count < 1:
            raise ValueError("视频帧率或帧数无效")
        left = gray()
        height, width = left.shape
        pairs = min(count - 1, max_sample_pairs)
        duplicates = position = 0
        for i in np.linspace(0, count - 2, pairs, dtype=int):
            if i != position:
                if not cap.set(cv2.CAP_PROP_POS_FRAMES, int(i)):
                    raise ValueError("无法定位视频采样帧")
                left = gray()
            right = gray()
            duplicates += cv2.mean(cv2.absdiff(left, right))[0] < DUPLICATE_FRAME_MAD_THRESH
            left, position = right, i + 1
        ratio = duplicates / max(1, pairs)
        return dict(width=width, height=height, frame_count=count, source_fps=fps,
                    duplicate_ratio=ratio, effective_fps=fps * (1 - ratio))
    except (cv2.error, OverflowError) as exc:
        raise ValueError("无法解码此视频") from exc
    finally:
        cap.release()


def build_fps_warning(source_fps: float, effective_fps: float, duplicate_ratio: float) -> str | None:
    if duplicate_ratio > HIGH_DUP_RATIO_WARN:
        reason = "重复帧较多"
    elif min(source_fps, effective_fps) < LOW_FPS_WARN_THRESHOLD:
        reason = "有效帧率偏低"
    else:
        return None
    return f"{reason}，24 帧窗口的有效时间跨度可能拉长，影响评分。"


def _sidecar(path: Path) -> Path:
    return path.with_name(path.name + ".ingest.json")


def read_ingest_metadata(video_path: Path) -> dict | None:
    try:
        info = json.loads(_sidecar(video_path).read_text(encoding="utf8"))
        if not isinstance(info, dict):
            return None
        for key in ("source_fps", "effective_fps", "target_fps", "duplicate_ratio"):
            if not math.isfinite(info[key]):
                return None
        if info["fps_action"] not in ("downsampled", "passthrough", "kept_low_fps"):
            return None
        if info["fps_warning"] is not None and not isinstance(info["fps_warning"], str):
            return None
        return info
    except (OSError, ValueError, TypeError, KeyError, OverflowError):
        return None


def normalize_video_fps(
    source: Path, dest_dir: Path, stem: str, original_suffix: str,
    target_fps: float = TARGET_EVAL_FPS,
) -> tuple[Path, dict]:
    info = probe_video_fps(source)
    fps = info["source_fps"]
    downsample = fps > FPS_PASSTHROUGH_MAX
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / (stem + (".mp4" if downsample else original_suffix))
    temp = dest_dir / f".{uuid.uuid4().hex}.part"
    meta = _sidecar(temp)
    try:
        output = info
        action = "kept_low_fps" if fps < FPS_PASSTHROUGH_MIN else "passthrough"
        if downsample:
            action = "downsampled"
            subprocess.run([
                imageio_ffmpeg.get_ffmpeg_exe(), "-nostdin", "-loglevel", "error",
                "-i", str(source), "-map", "0:v:0", "-map", "0:a:0?",
                "-vf", f"fps={target_fps:g},pad=ceil(iw/2)*2:ceil(ih/2)*2",
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
                "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-c:a", "aac",
                "-f", "mp4", str(temp),
            ], check=True)
            output = probe_video_fps(temp, max_sample_pairs=0)
            if not math.isclose(output["source_fps"], target_fps, abs_tol=0.01):
                raise ValueError("转码后帧率异常")
        info.update(
            target_fps=target_fps, fps_action=action,
            fps_warning=build_fps_warning(fps, info["effective_fps"], info["duplicate_ratio"]),
            output_fps=output["source_fps"], output_frame_count=output["frame_count"],
            width=output["width"], height=output["height"],
        )
        meta.write_text(json.dumps(info, ensure_ascii=False), encoding="utf8")
        if downsample:
            temp.replace(dest)
        elif source != dest:
            source.replace(dest)
        meta.replace(_sidecar(dest))
        return dest, info
    except subprocess.CalledProcessError as exc:
        raise ValueError("视频转码失败") from exc
    finally:
        temp.unlink(missing_ok=True)
        meta.unlink(missing_ok=True)


def ensure_normalized_cache(
    video_path: Path, cache_dir: Path, target_fps: float = TARGET_EVAL_FPS,
) -> Path:
    stat = video_path.stat()
    key = f"{video_path.resolve()}:{stat.st_mtime_ns}:{stat.st_size}:{target_fps:g}"
    stem = hashlib.sha256(key.encode()).hexdigest()
    cached = cache_dir / (stem + ".mp4")
    if cached.is_file() and read_ingest_metadata(cached):
        return cached
    if probe_video_fps(video_path, max_sample_pairs=0)["source_fps"] <= FPS_PASSTHROUGH_MAX:
        return video_path
    return normalize_video_fps(video_path, cache_dir, stem, video_path.suffix, target_fps)[0]
