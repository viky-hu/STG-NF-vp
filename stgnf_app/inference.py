from __future__ import annotations

import hashlib
import json
import logging
import math
import subprocess
import time
import uuid
from collections.abc import Callable
from contextlib import suppress
from pathlib import Path

import cv2
import imageio_ffmpeg
import numpy as np
import torch
from ultralytics import YOLO

from models.STG_NF.model_pose import STG_NF
from stgnf_app.clips import read_image_frame, resolve_clip
from stgnf_app.config import (
    BYTETRACK_CONFIG,
    GROUND_TRUTH,
    JOB_ROOT,
    FPS_PASSTHROUGH_MAX,
    OUTPUT_ROOT,
    PIPELINE_VERSION,
    TARGET_EVAL_FPS,
    TRACK_INTERP_MAX_DIST_RATIO,
    TRACK_STITCH_MAX_AREA_RATIO,
    TRACK_STITCH_MAX_DIST_RATIO,
    TRACK_STITCH_MAX_GAP,
    SEGMENT_LENGTH,
    TRACK_MAX_INTERP_GAP,
    TRAINED_CHECKPOINT,
    YOLO_CONF,
    YOLO_IMGSZ,
    YOLO_WEIGHTS,
)
from stgnf_app.ingest import ensure_normalized_cache, probe_video_fps, read_ingest_metadata
from utils.data_utils import normalize_pose
from utils.scoring_utils import smooth_scores

SKELETON_EDGES = (
    (1, 2),
    (2, 3),
    (3, 4),
    (1, 5),
    (5, 6),
    (6, 7),
    (1, 8),
    (8, 9),
    (9, 10),
    (1, 11),
    (11, 12),
    (12, 13),
    (1, 0),
    (0, 14),
    (14, 16),
    (0, 15),
    (15, 17),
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
        saved_args = (
            checkpoint_args
            if isinstance(checkpoint_args, dict)
            else vars(checkpoint_args)
        )
        for key in (
            "K",
            "L",
            "R",
            "model_hidden_dim",
            "flow_permutation",
            "edge_importance",
            "temporal_kernel",
            "adj_strategy",
            "max_hops",
        ):
            if key in saved_args:
                model_args[
                    {
                        "model_hidden_dim": "hidden_channels",
                        "temporal_kernel": "temporal_kernel_size",
                        "adj_strategy": "strategy",
                    }.get(key, key)
                ] = saved_args[key]
    model = STG_NF(**model_args).to(device)
    state = (
        checkpoint.get("state_dict", checkpoint)
        if isinstance(checkpoint, dict)
        else checkpoint
    )
    model.load_state_dict(state, strict=True)
    model.set_actnorm_init()
    model.eval()
    return model


def frame_range(clip, start_ms=0, end_ms=None):
    fps = clip["fps"]
    total = clip["frame_count"]
    first = math.ceil(start_ms * fps / 1000)
    stop = min(total, math.ceil(end_ms * fps / 1000)) if end_ms is not None else total
    if not (0 <= first < stop <= total):
        raise ValueError("所选区间无有效帧")
    return range(first, stop)


def iter_frames(path, source, span):
    if source == "video":
        cap = cv2.VideoCapture(str(path))
        try:
            if span.start and not cap.set(cv2.CAP_PROP_POS_FRAMES, span.start):
                raise ValueError("视频无法定位到指定起点")
            for index in span:
                ok, frame = cap.read()
                if not ok:
                    raise ValueError(f"无法读取第 {index} 帧")
                yield frame
        finally:
            cap.release()
    else:
        files = sorted(
            p for p in path.iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png"}
        )
        for index in span:
            frame = read_image_frame(files[index])
            if frame is None:
                raise ValueError(f"无法读取第 {index} 帧")
            yield frame


def fingerprint(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def calibration(model_id):
    path = TRAINED_CHECKPOINT.with_suffix(".calibration.json")
    with suppress(OSError, ValueError, KeyError, TypeError, AttributeError):
        value = json.loads(path.read_text(encoding="utf8"))
        if (
            math.isfinite(value["threshold"])
            and value.get("minimum") == 3
            and value.get("pipeline") == PIPELINE_VERSION
            and value.get("target_fps") == TARGET_EVAL_FPS
            and value["model_id"] == model_id
            and value["pose_id"] == fingerprint(YOLO_WEIGHTS)
        ):
            return value
    return None


def alert_intervals(scores, mask, threshold, minimum):
    if threshold is None:
        return []
    flags = mask & (scores > threshold)
    edges = np.flatnonzero(np.diff(np.r_[False, flags, False]))
    return [[int(i), int(j)] for i, j in edges.reshape(-1, 2) if j - i >= minimum]


def coco17_to_openpose18(keypoints: np.ndarray) -> np.ndarray:
    """Match the exact 17-to-18 reordering used by the official STG-NF loader."""
    keypoints = np.asarray(keypoints, dtype=np.float32)
    if keypoints.shape != (17, 3):
        raise ValueError(
            f"Expected COCO keypoints with shape (17, 3), received {keypoints.shape}."
        )
    neck = 0.5 * (keypoints[5] + keypoints[6])
    expanded = np.concatenate((keypoints, neck[None, :]), axis=0)
    return expanded[
        np.asarray([0, 17, 6, 8, 10, 5, 7, 9, 12, 14, 16, 11, 13, 15, 2, 1, 4, 3])
    ]


def _box_distance(a, b):
    ax, ay, ar, ab = map(float, a)
    bx, by, br, bb = map(float, b)
    return math.hypot(ax + ar - bx - br, ay + ab - by - bb) / (
        2 * max(10.0, ab - ay, bb - by)
    )


def _stitch_tracklets(
    track_poses: dict[int, list[np.ndarray | None]],
    track_boxes: dict[int, dict[int, np.ndarray]],
    max_gap=TRACK_STITCH_MAX_GAP,
    max_dist_ratio=TRACK_STITCH_MAX_DIST_RATIO,
    max_area_ratio=TRACK_STITCH_MAX_AREA_RATIO,
):
    """Greedily link free endpoints. Joining chains never changes other endpoints."""
    starts = {}
    for tid, boxes in track_boxes.items():
        if boxes:
            starts.setdefault(min(boxes), []).append(tid)

    def area(box):
        x, y, r, b = map(float, box)
        return (r - x) * (b - y)

    candidates = []
    for tid, boxes in track_boxes.items():
        if not boxes:
            continue
        end = max(boxes)
        a = boxes[end]
        for gap in range(max_gap + 1):
            start = end + gap + 1
            for other in starts.get(start, ()):
                b = track_boxes[other][start]
                small, large = sorted((area(a), area(b)))
                distance = _box_distance(a, b)
                if large / max(1.0, small) <= max_area_ratio and distance <= max_dist_ratio:
                    candidates.append((distance + 0.05 * gap, tid, other))

    successors = {}
    linked = set()
    for _, left, right in sorted(candidates):
        if left not in successors and right not in linked:
            successors[left] = right
            linked.add(right)

    poses, boxes, members = {}, {}, {}
    for root in track_poses:
        if root in linked:
            continue
        poses[root] = track_poses[root].copy()
        boxes[root] = track_boxes[root].copy()
        members[root] = [root]
        tid = root
        while tid in successors:
            tid = successors[tid]
            members[root].append(tid)
            boxes[root].update(track_boxes[tid])
            for frame in track_boxes[tid]:
                poses[root][frame] = track_poses[tid][frame]
    return poses, boxes, members, len(successors)


def _interpolate_short_gaps(
    poses: list[np.ndarray | None], max_gap: int = TRACK_MAX_INTERP_GAP,
    boxes=None, max_dist_ratio=TRACK_INTERP_MAX_DIST_RATIO,
) -> list[np.ndarray | None]:
    """Fill bounded gaps for scoring while preserving the original track."""
    interpolated = poses.copy()
    previous_valid = None
    for index, pose in enumerate(poses):
        if pose is None or not np.isfinite(pose).all():
            continue
        if previous_valid is not None:
            left_index, left_pose = previous_valid
            gap = index - left_index - 1
            if 1 <= gap <= max_gap and (
                boxes is None or left_index not in boxes or index not in boxes
                or _box_distance(boxes[left_index], boxes[index]) <= max_dist_ratio
            ):
                for offset in range(1, gap + 1):
                    weight = offset / (gap + 1)
                    interpolated[left_index + offset] = (
                        (1 - weight) * left_pose + weight * pose
                    )
        previous_valid = index, pose
    return interpolated


def _score_track(
    model: STG_NF, poses: list[np.ndarray | None], width: int, height: int, device: str,
    boxes=None,
) -> list[float | None]:
    poses = _interpolate_short_gaps(poses, boxes=boxes)
    scores: list[float | None] = [None] * len(poses)
    valid = [pose is not None and np.isfinite(pose).all() for pose in poses]
    starts = [
        start
        for start in range(len(poses) - SEGMENT_LENGTH + 1)
        if all(valid[start : start + SEGMENT_LENGTH])
    ]
    batch_size = 64
    for offset in range(0, len(starts), batch_size):
        batch_starts = np.asarray(starts[offset : offset + batch_size])
        windows = np.stack(
            [np.stack(poses[start : start + SEGMENT_LENGTH]) for start in batch_starts]
        )
        with np.errstate(divide="ignore", invalid="ignore"):
            normalized = normalize_pose(windows, vid_res=[width, height])
        usable = np.isfinite(normalized).all(axis=(1, 2, 3))
        if not usable.any():
            continue
        tensor = (
            torch.from_numpy(normalized[usable].transpose(0, 3, 1, 2)[:, :2])
            .float()
            .to(device)
        )
        with torch.inference_mode():
            # Match Trainer.test: likelihood under the normal prior, never the zero-mean fallback.
            _, nll = model(tensor, label=torch.ones(tensor.shape[0], device=device))
        centers = batch_starts[usable] + SEGMENT_LENGTH // 2
        for center, value in zip(centers, nll.tolist(), strict=True):
            if np.isfinite(value):
                scores[center] = value
    return scores


def reference_metrics(result):
    clip = result["clip"]
    if clip["relative_path"] != "testing/" + clip["name"] or clip["source"] != "frames":
        return None
    path = GROUND_TRUTH / (clip["name"] + ".npy")
    if not path.is_file():
        return None
    labels = np.load(path, allow_pickle=False)
    if len(labels) != clip["frame_count"]:
        return None
    mask = labels[result["first_frame"] : result["stop_frame"]] == 1
    scores = np.asarray(result["frame_scores"], dtype=float)
    valid = mask & np.isfinite(scores)
    return {
        "abnormal": int(mask.sum()),
        "covered": int(valid.sum()),
        "peak": float(scores[valid].max()) if valid.any() else None,
        "hits": sum(int(mask[i:j].sum()) for i, j in result["intervals"]),
        "mask": mask.astype(int).tolist(),
    }


def run_inference(
    clip_id: str,
    checkpoint_path: str | None = None,
    progress: Callable[[int, str], None] | None = None,
    job_id: str | None = None,
    start_ms: int = 0,
    end_ms: int | None = None,
    scores_only: bool = False,
    source_override: Path | None = None,
) -> dict:
    def update(value: int, message: str) -> None:
        if progress:
            progress(value, message)

    clip, source_path = resolve_clip(clip_id)
    checkpoint = (
        Path(checkpoint_path).resolve() if checkpoint_path else TRAINED_CHECKPOINT
    )
    if not checkpoint.is_file():
        raise FileNotFoundError("自训模型不存在，请先完成训练")
    model_id = fingerprint(checkpoint)
    if source_override is None and clip["source"] == "video" and clip["fps"] > FPS_PASSTHROUGH_MAX:
        source_override = ensure_normalized_cache(source_path, OUTPUT_ROOT / "normalized")
    if source_override is not None:
        source_path = source_override
        probe = probe_video_fps(source_path, max_sample_pairs=0)
        info = read_ingest_metadata(source_path) or {}
        fps = probe["source_fps"]
        clip = dict(clip, source="video", fps=fps, width=probe["width"], height=probe["height"],
                    frame_count=probe["frame_count"], duration_seconds=round(probe["frame_count"] / fps, 2))
        for key in ("source_fps", "effective_fps", "fps_action", "fps_warning"):
            if key in info:
                clip[key] = info[key]
    span = frame_range(clip, start_ms, end_ms)
    fps, width, height = clip["fps"], clip["width"], clip["height"]
    count = len(span)
    update(
        1,
        f"{checkpoint.name} · {model_id[:12]} · [{span.start}, {span.stop}) @ {fps:.3f} FPS",
    )
    device = "cuda:0" if torch.cuda.is_available() else "cpu"
    if not YOLO_WEIGHTS.is_file():
        raise FileNotFoundError(f"YOLO pose weights were not found at {YOLO_WEIGHTS}")

    update(2, "载入片段与 STG-NF 权重")
    model = _load_checkpoint(checkpoint, device)
    if fingerprint(checkpoint) != model_id:
        raise RuntimeError("权重已变更，请重试")
    detector = YOLO(str(YOLO_WEIGHTS))

    track_poses: dict[int, list[np.ndarray | None]] = {}
    track_boxes: dict[int, dict[int, np.ndarray]] = {}
    for frame_index, frame in enumerate(iter_frames(source_path, clip["source"], span)):
        result = detector.track(
            frame,
            persist=True,
            imgsz=YOLO_IMGSZ,
            conf=YOLO_CONF,
            tracker=str(BYTETRACK_CONFIG),
            verbose=False,
            device=0 if device.startswith("cuda") else "cpu",
            half=device.startswith("cuda"),
        )[0]
        if (
            result.boxes is not None
            and result.keypoints is not None
            and result.boxes.id is not None
        ):
            box_values = result.boxes.xyxy.detach().cpu().numpy()
            keypoint_values = result.keypoints.data.detach().cpu().numpy()
            raw_ids = result.boxes.id
            track_ids = raw_ids.detach().cpu().numpy().astype(int).tolist()
            for index, track_id in enumerate(track_ids):
                track_poses.setdefault(track_id, [None] * count)
                track_boxes.setdefault(track_id, {})[frame_index] = box_values[index]
                xy = keypoint_values[index, :, :2]
                confidence = (
                    keypoint_values[index, :, 2]
                    if keypoint_values.shape[-1] > 2
                    else np.ones(17)
                )
                track_poses[track_id][frame_index] = coco17_to_openpose18(
                    np.column_stack((xy, confidence))
                )
        if frame_index % 8 == 0 or frame_index + 1 == count:
            update(
                5 + int(55 * (frame_index + 1) / count),
                f"YOLO 姿态提取与 ByteTrack 跟踪 {frame_index + 1}/{count} 帧",
            )

    track_scores: dict[int, list[float | None]] = {}
    anomaly_scores: list[list[float]] = []
    stitched, boxes_by_root, members, merges = _stitch_tracklets(track_poses, track_boxes)
    for index, (track_id, poses) in enumerate(sorted(stitched.items())):
        scores = _score_track(model, poses, width, height, device, boxes=boxes_by_root[track_id])
        for tid in members[track_id]:
            track_scores[tid] = [None] * count
            for frame in track_boxes[tid]:
                track_scores[tid][frame] = scores[frame]
        anomaly_scores.append(
            [float(score) if score is not None else float("nan") for score in scores]
        )
        update(
            62 + int(20 * (index + 1) / len(stitched)),
            f"STG-NF 对 Track {track_id} 逐窗评分",
        )

    score_matrix = np.asarray(anomaly_scores or [[np.nan] * count], dtype=np.float64)
    valid_scores = np.isfinite(score_matrix)
    raw_frame_scores = np.max(np.where(valid_scores, score_matrix, -np.inf), axis=0)
    scored_frames = np.isfinite(raw_frame_scores)
    finite_scores = raw_frame_scores[scored_frames]
    frame_scores = np.where(scored_frames, raw_frame_scores, 0.0)
    edges = np.flatnonzero(np.diff(np.r_[False, scored_frames, False]))
    for i, j in edges.reshape(-1, 2):
        frame_scores[i:j] = smooth_scores([frame_scores[i:j].copy()])[0]
    if scores_only:
        return {"model_id": model_id, "values": frame_scores[scored_frames].tolist()}
    policy = calibration(model_id)
    default_threshold = policy["threshold"] if policy else None
    intervals = alert_intervals(
        frame_scores,
        scored_frames,
        default_threshold,
        policy["minimum"] if policy else 1,
    )
    flagged = np.zeros(count, dtype=bool)
    for i, j in intervals:
        flagged[i:j] = True
    verdict = (
        "证据不足 · 未取得连续 24 帧有效骨架"
        if not finite_scores.size
        else "未校准 · 仅展示分数"
        if policy is None
        else "发现可疑时段"
        if intervals
        else "有效帧未触发告警"
    )
    update(82, verdict)
    job_id = job_id or uuid.uuid4().hex
    JOB_ROOT.mkdir(parents=True, exist_ok=True)
    temporary_path = JOB_ROOT / f"{job_id}.raw.mp4"
    output_path = JOB_ROOT / f"{job_id}.mp4"
    writer = cv2.VideoWriter(
        str(temporary_path), cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height)
    )
    if not writer.isOpened():
        raise RuntimeError("OpenCV could not open its MP4 preview writer.")

    track_poses_by_id = dict(sorted(track_poses.items()))
    try:
        for frame_index, frame in enumerate(
            iter_frames(source_path, clip["source"], span)
        ):
            rendered = frame.copy()
            for track_id, boxes in track_boxes.items():
                keypoints = track_poses_by_id[track_id][frame_index]
                if keypoints is None or frame_index not in boxes:
                    continue
                score = track_scores[track_id][frame_index]
                high_score = (
                    score is not None
                    and score == raw_frame_scores[frame_index]
                    and flagged[frame_index]
                )
                color = (50, 64, 230) if high_score else (55, 196, 143)
                x1, y1, x2, y2 = boxes[frame_index].astype(int).tolist()
                cv2.rectangle(rendered, (x1, y1), (x2, y2), color, 2)
                cv2.putText(
                    rendered,
                    f"ID {track_id} | {score:.2f}"
                    if score is not None
                    else f"ID {track_id} | no score",
                    (x1, max(20, y1 - 8)),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.52,
                    color,
                    2,
                )
                for left, right in SKELETON_EDGES:
                    point_a = keypoints[left, :2].astype(int)
                    point_b = keypoints[right, :2].astype(int)
                    if keypoints[left, 2] >= 0.15 and keypoints[right, 2] >= 0.15:
                        cv2.line(
                            rendered,
                            tuple(point_a),
                            tuple(point_b),
                            color,
                            2,
                            cv2.LINE_AA,
                        )
                for x, y, confidence in keypoints:
                    if confidence >= 0.15:
                        cv2.circle(
                            rendered, (int(x), int(y)), 3, color, -1, cv2.LINE_AA
                        )
            writer.write(rendered)
            if frame_index % 12 == 0:
                update(
                    82 + int(14 * (frame_index + 1) / count),
                    f"绘制骨架、Track ID 和逐帧分数 {frame_index + 1}/{count} 帧",
                )
    except Exception:
        writer.release()
        temporary_path.unlink(missing_ok=True)
        raise
    writer.release()
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    subprocess.run(
        [
            ffmpeg,
            "-y",
            "-loglevel",
            "error",
            "-i",
            str(temporary_path),
            "-vf",
            "pad=ceil(iw/2)*2:ceil(ih/2)*2",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(output_path),
        ],
        check=True,
    )
    temporary_path.unlink(missing_ok=True)

    result = {
        "pipeline": PIPELINE_VERSION,
        "stitched_merges": merges,
        "fps_info": {
            "fps": fps,
            "source_fps": clip.get("source_fps", fps),
            "effective_fps": clip.get("effective_fps"),
            "fps_action": clip.get("fps_action"),
            "fps_warning": clip.get("fps_warning"),
        },
        "clip": clip,
        "video_url": f"/api/jobs/{job_id}/video",
        "frame_scores": [
            round(float(score), 6) if valid else None
            for score, valid in zip(frame_scores, scored_frames)
        ],
        "threshold": default_threshold,
        "threshold_source": policy["source"] if policy else None,
        "model_id": model_id,
        "verdict": verdict,
        "intervals": intervals,
        "first_frame": span.start,
        "stop_frame": span.stop,
        "track_windows": {
            str(k): sum(x is not None for x in v) for k, v in track_scores.items()
        },
        "scored_frame_count": int(scored_frames.sum()),
        "scored_frame_mask": scored_frames.tolist(),
        "fps": fps,
        "frames_processed": count,
        "people_tracked": len(track_poses),
        "device": device,
        "checkpoint": checkpoint.name,
        "source_duration_seconds": round(float(count / fps), 2) if fps else None,
        "video_file": str(output_path),
        "completed_at": time.time(),
    }
    # Read labels only after inference. Imported files never inherit benchmark labels.
    result["reference"] = reference_metrics(result)
    (JOB_ROOT / f"{job_id}.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    try:
        from stgnf_app.history_store import get_history_store

        get_history_store().save_report(
            job_id, result, json_path=JOB_ROOT / f"{job_id}.json", generate_thumb=True
        )
    except Exception:
        logging.getLogger(__name__).warning("Could not index report %s", job_id, exc_info=True)
    update(100, f"片段分析完成，跟踪 {len(track_poses)} 人并生成标注视频")
    return {**result, "job_id": job_id}
