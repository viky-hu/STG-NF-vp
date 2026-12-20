from __future__ import annotations

import hashlib
from pathlib import Path

import cv2
import numpy as np

from stgnf_app.config import VIDEO_ROOT

VIDEO_EXTENSIONS = {".avi", ".mkv", ".mov", ".mp4", ".m4v"}
FRAME_EXTENSIONS = {".jpg", ".jpeg", ".png"}


def read_image_frame(path: Path) -> np.ndarray | None:
    try:
        encoded = np.fromfile(path, dtype=np.uint8)
    except OSError:
        return None
    return cv2.imdecode(encoded, cv2.IMREAD_COLOR) if encoded.size else None


def discover_clips() -> list[dict]:
    if not VIDEO_ROOT.is_dir():
        return []

    clips = []
    for path in VIDEO_ROOT.rglob("*"):
        if not path.is_file() or path.suffix.lower() not in VIDEO_EXTENSIONS:
            continue
        relative = path.relative_to(VIDEO_ROOT).as_posix()
        clip_id = hashlib.sha1(relative.encode("utf-8")).hexdigest()[:12]
        capture = cv2.VideoCapture(str(path))
        frame_count = int(capture.get(cv2.CAP_PROP_FRAME_COUNT))
        fps = float(capture.get(cv2.CAP_PROP_FPS)) or 25.0
        width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
        capture.release()
        clips.append({
            "id": clip_id,
            "name": path.stem,
            "source": "video",
            "relative_path": relative,
            "frame_count": frame_count,
            "fps": fps,
            "width": width,
            "height": height,
            "duration_seconds": round(frame_count / fps, 2) if fps > 0 else 0,
        })

    for folder in sorted(path for path in VIDEO_ROOT.rglob("*") if path.is_dir()):
        frames = sorted(path for path in folder.iterdir() if path.is_file() and path.suffix.lower() in FRAME_EXTENSIONS)
        if len(frames) < 24:
            continue
        relative = folder.relative_to(VIDEO_ROOT).as_posix()
        clip_id = hashlib.sha1(relative.encode("utf-8")).hexdigest()[:12]
        image = read_image_frame(frames[0])
        height, width = image.shape[:2] if image is not None else (0, 0)
        clips.append({
            "id": clip_id,
            "name": folder.name,
            "source": "frames",
            "relative_path": relative,
            "frame_count": len(frames),
            "fps": 25.0,
            "width": width,
            "height": height,
            "duration_seconds": round(len(frames) / 25.0, 2),
        })

    return sorted(clips, key=lambda item: item["name"])


def resolve_clip(clip_id: str) -> tuple[dict, Path]:
    for clip in discover_clips():
        if clip["id"] == clip_id:
            path = (VIDEO_ROOT / clip["relative_path"]).resolve()
            if VIDEO_ROOT not in path.parents:
                raise ValueError("Clip path escaped the configured video directory.")
            return clip, path
    raise KeyError(f"Unknown clip id: {clip_id}")
