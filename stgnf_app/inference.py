from __future__ import annotations

import json
import subprocess
import time
import uuid
from pathlib import Path
from typing import Callable

import cv2
import imageio_ffmpeg
import numpy as np
import torch
from ultralytics import YOLO

from models.STG_NF.model_pose import STG_NF
from stgnf_app.clips import resolve_clip
from stgnf_app.config import JOB_ROOT, MAX_VIDEO_FRAMES, OFFICIAL_CHECKPOINT, SEGMENT_LENGTH, TRAINED_CHECKPOINT, YOLO_WEIGHTS
from utils.data_utils import normalize_pose
from utils.scoring_utils import smooth_scores

SKELETON_EDGES = (
    (1, 2), (2, 3), (3, 4), (1, 5), (5, 6), (6, 7), (1, 8),
    (8, 9), (9, 10), (1, 11), (11, 12), (12, 13), (1, 0),
    (0, 14), (14, 16), (0, 15), (15, 17),
)


def _load_checkpoint(path: Path, device: str) -> STG_NF:
    if not path.is_file():
        raise FileNotFoundError(f"STG-NF checkpoint was not found at {path}")
    checkpoint = torch.load(path, map_location=device, weights_only=False)
    model_args = {
        "pose_shape": (2, SEGMENT_LENGTH, 18),
        "hidden_channels": 0,
        "K": 8,
        "L": 1,
        "R": 3.0,
        "actnorm_scale": 1.0,
        "flow_permutation": "permute",
        "flow_coupling": "affine",
        "LU_decomposed": True,
        "learn_top": False,
        "edge_importance": False,
        "temporal_kernel_size": None,
        "strategy": "uniform",
        "max_hops": 8,
        "device": device,
    }
    if isinstance(checkpoint, dict) and checkpoint.get("args") is not None:
        checkpoint_args = checkpoint["args"]
        saved_args = checkpoint_args if isinstance(checkpoint_args, dict) else vars(checkpoint_args)
        for key in ("K", "L", "R", "model_hidden_dim", "flow_permutation", "edge_importance", "temporal_kernel", "adj_strategy", "max_hops"):
            if key in saved_args:
                model_args[{"model_hidden_dim": "hidden_channels", "temporal_kernel": "temporal_kernel_size", "adj_strategy": "strategy"}.get(key, key)] = saved_args[key]
    model = STG_NF(**model_args).to(device)
    state = checkpoint.get("state_dict", checkpoint) if isinstance(checkpoint, dict) else checkpoint
    model.load_state_dict(state, strict=True)
    model.eval()
    return model


def _read_frames(path: Path, source: str, limit: int = MAX_VIDEO_FRAMES) -> tuple[list[np.ndarray], float]:
    frames: list[np.ndarray] = []
    if source == "video":
        capture = cv2.VideoCapture(str(path))
        fps = float(capture.get(cv2.CAP_PROP_FPS)) or 25.0
        while len(frames) < limit:
            ok, frame = capture.read()
            if not ok:
                break
            frames.append(frame)
        capture.release()
        return frames, fps
    fps = 25.0
    for frame_path in sorted(item for item in path.iterdir() if item.suffix.lower() in {".jpg", ".jpeg", ".png"})[:limit]:
        frame = cv2.imread(str(frame_path))
        if frame is not None:
            frames.append(frame)
    return frames, fps


def coco17_to_openpose18(keypoints: np.ndarray) -> np.ndarray:
    """Match the exact 17-to-18 reordering used by the official STG-NF loader."""
    keypoints = np.asarray(keypoints, dtype=np.float32)
    if keypoints.shape != (17, 3):
        raise ValueError(f"Expected COCO keypoints with shape (17, 3), received {keypoints.shape}.")
    neck = 0.5 * (keypoints[5] + keypoints[6])
    expanded = np.concatenate((keypoints, neck[None, :]), axis=0)
    return expanded[np.asarray([0, 17, 6, 8, 10, 5, 7, 9, 12, 14, 16, 11, 13, 15, 2, 1, 4, 3])]


def _score_track(model: STG_NF, poses: list[np.ndarray | None], width: int, height: int, device: str) -> list[float | None]:
    scores: list[float | None] = [None] * len(poses)
    for start in range(max(0, len(poses) - SEGMENT_LENGTH + 1)):
        window = poses[start : start + SEGMENT_LENGTH]
        if any(pose is None for pose in window):
            continue
        array = np.stack(window, axis=0)[None, ...]
        array = normalize_pose(array, vid_res=[width, height])
        tensor = torch.from_numpy(array.transpose(0, 3, 1, 2)[:, :2]).float().to(device)
        with torch.inference_mode():
            _, nll = model(tensor)
        center = start + SEGMENT_LENGTH // 2
        scores[center] = float(nll[0].item())
    known = np.asarray([index for index, score in enumerate(scores) if score is not None], dtype=np.float64)
    values = np.asarray([score for score in scores if score is not None], dtype=np.float64)
    if values.size:
        interpolated = np.interp(np.arange(len(scores), dtype=np.float64), known, values)
        return interpolated.astype(float).tolist()
    return scores


def run_inference(clip_id: str, checkpoint_path: str | None = None, progress: Callable[[int, str], None] | None = None, job_id: str | None = None) -> dict:
    def update(value: int, message: str) -> None:
        if progress:
            progress(value, message)

    clip, source_path = resolve_clip(clip_id)
    checkpoint = Path(checkpoint_path).resolve() if checkpoint_path else next(
        (path for path in (TRAINED_CHECKPOINT, OFFICIAL_CHECKPOINT) if path.is_file()),
        TRAINED_CHECKPOINT,
    )
    device = "cuda:0" if torch.cuda.is_available() else "cpu"
    if not YOLO_WEIGHTS.is_file():
        raise FileNotFoundError(f"YOLO pose weights were not found at {YOLO_WEIGHTS}")

    update(2, "载入片段与 STG-NF 权重")
    frames, fps = _read_frames(source_path, clip["source"])
    if len(frames) < SEGMENT_LENGTH:
        raise ValueError(f"The selected clip has {len(frames)} readable frames, fewer than the {SEGMENT_LENGTH}-frame model window.")
    height, width = frames[0].shape[:2]
    model = _load_checkpoint(checkpoint, device)
    detector = YOLO(str(YOLO_WEIGHTS))

    track_poses: dict[int, list[np.ndarray | None]] = {}
    track_boxes: dict[int, dict[int, np.ndarray]] = {}
    for frame_index, frame in enumerate(frames):
        result = detector.track(frame, persist=True, tracker="bytetrack.yaml", verbose=False, device=0 if device.startswith("cuda") else "cpu")[0]
        if result.boxes is not None and result.keypoints is not None and result.boxes.xyxy is not None:
            box_values = result.boxes.xyxy.detach().cpu().numpy()
            keypoint_values = result.keypoints.data.detach().cpu().numpy()
            raw_ids = result.boxes.id
            track_ids = raw_ids.detach().cpu().numpy().astype(int).tolist() if raw_ids is not None else list(range(len(box_values)))
            for index, track_id in enumerate(track_ids):
                track_poses.setdefault(track_id, [None] * len(frames))
                track_boxes.setdefault(track_id, {})[frame_index] = box_values[index]
                xy = keypoint_values[index, :, :2]
                confidence = keypoint_values[index, :, 2] if keypoint_values.shape[-1] > 2 else np.ones(17)
                track_poses[track_id][frame_index] = coco17_to_openpose18(np.column_stack((xy, confidence)))
        if frame_index % 8 == 0 or frame_index + 1 == len(frames):
            update(5 + int(55 * (frame_index + 1) / len(frames)), f"YOLO 姿态提取与 ByteTrack 跟踪 {frame_index + 1}/{len(frames)} 帧")

    if not track_poses:
        raise RuntimeError("YOLO did not detect any people in the selected clip.")

    track_scores: dict[int, list[float | None]] = {}
    anomaly_scores: list[list[float]] = []
    for index, (track_id, poses) in enumerate(sorted(track_poses.items())):
        scores = _score_track(model, poses, width, height, device)
        track_scores[track_id] = scores
        anomaly_scores.append([float(score) if score is not None else float("nan") for score in scores])
        update(62 + int(20 * (index + 1) / len(track_poses)), f"STG-NF 对 Track {track_id} 逐窗评分")

    score_matrix = np.asarray(anomaly_scores, dtype=np.float64)
    valid_scores = np.isfinite(score_matrix)
    frame_scores = np.max(np.where(valid_scores, score_matrix, -np.inf), axis=0)
    finite_scores = frame_scores[np.isfinite(frame_scores)]
    if finite_scores.size == 0:
        raise RuntimeError("The clip produced no complete 24-frame pose windows.")
    frame_scores = np.nan_to_num(frame_scores, nan=float(np.min(finite_scores)))
    frame_scores = -np.asarray(smooth_scores([-frame_scores])[0], dtype=np.float64)
    default_threshold = float(np.quantile(frame_scores, 0.95))
    job_id = job_id or uuid.uuid4().hex
    JOB_ROOT.mkdir(parents=True, exist_ok=True)
    temporary_path = JOB_ROOT / f"{job_id}.raw.mp4"
    output_path = JOB_ROOT / f"{job_id}.mp4"
    writer = cv2.VideoWriter(str(temporary_path), cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height))
    if not writer.isOpened():
        raise RuntimeError("OpenCV could not open its MP4 preview writer.")

    track_poses_by_id = dict(sorted(track_poses.items()))
    for frame_index, frame in enumerate(frames):
        rendered = frame.copy()
        for track_id, boxes in track_boxes.items():
            keypoints = track_poses_by_id[track_id][frame_index]
            if keypoints is None or frame_index not in boxes:
                continue
            score = track_scores[track_id][frame_index]
            high_score = score is not None and score >= default_threshold
            color = (50, 64, 230) if high_score else (55, 196, 143)
            x1, y1, x2, y2 = boxes[frame_index].astype(int).tolist()
            cv2.rectangle(rendered, (x1, y1), (x2, y2), color, 2)
            cv2.putText(rendered, f"ID {track_id} | {score:.2f}" if score is not None else f"ID {track_id} | warmup", (x1, max(20, y1 - 8)), cv2.FONT_HERSHEY_SIMPLEX, 0.52, color, 2)
            for left, right in SKELETON_EDGES:
                point_a = keypoints[left, :2].astype(int)
                point_b = keypoints[right, :2].astype(int)
                if keypoints[left, 2] >= 0.15 and keypoints[right, 2] >= 0.15:
                    cv2.line(rendered, tuple(point_a), tuple(point_b), color, 2, cv2.LINE_AA)
            for x, y, confidence in keypoints:
                if confidence >= 0.15:
                    cv2.circle(rendered, (int(x), int(y)), 3, color, -1, cv2.LINE_AA)
        writer.write(rendered)
        if frame_index % 12 == 0:
            update(82 + int(14 * (frame_index + 1) / len(frames)), f"绘制骨架、Track ID 和逐帧分数 {frame_index + 1}/{len(frames)} 帧")
    writer.release()
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    subprocess.run([ffmpeg, "-y", "-loglevel", "error", "-i", str(temporary_path), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(output_path)], check=True)
    temporary_path.unlink(missing_ok=True)

    result = {
        "clip": clip,
        "video_url": f"/api/jobs/{job_id}/video",
        "frame_scores": [round(float(score), 6) for score in frame_scores],
        "threshold": round(default_threshold, 6),
        "fps": fps,
        "frames_processed": len(frames),
        "people_tracked": len(track_poses),
        "device": device,
        "checkpoint": checkpoint.name,
        "source_duration_seconds": round(float(len(frames) / fps), 2) if fps else None,
        "video_file": str(output_path),
        "completed_at": time.time(),
    }
    (JOB_ROOT / f"{job_id}.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    update(100, f"片段分析完成，跟踪 {len(track_poses)} 人并生成标注视频")
    return {**result, "job_id": job_id}
