from __future__ import annotations

import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

import numpy as np

from stgnf_app.config import DATA_ROOT, GROUND_TRUTH, POSE_TEST, POSE_TRAIN

OFFICIAL_DATA_URL = "https://drive.google.com/file/d/1o9h3Kh6zovW4FIHpNBGnYIRSbGCu-qPtV/view?usp=sharing"


def _pose_files(directory: Path) -> list[Path]:
    return sorted(directory.glob("*_tracked_person.json")) if directory.is_dir() else []


def _frames_by_index(person_frames: object) -> dict:
    if isinstance(person_frames, list):
        combined_frames = {}
        for item in person_frames:
            if isinstance(item, dict):
                combined_frames.update(item)
        return combined_frames
    return person_frames if isinstance(person_frames, dict) else {}


def inspect_dataset() -> dict:
    train_files = _pose_files(POSE_TRAIN)
    test_files = _pose_files(POSE_TEST)
    mask_files = sorted(GROUND_TRUTH.glob("*.npy")) if GROUND_TRUTH.is_dir() else []
    report = {
        "train_videos": len(train_files),
        "test_videos": len(test_files),
        "ground_truth_masks": len(mask_files),
        "parsed_pose_files": 0,
        "invalid_pose_frames": 0,
        "invalid_ground_truth_masks": 0,
        "missing_test_masks": [],
        "train_pose_directory": str(POSE_TRAIN),
        "test_pose_directory": str(POSE_TEST),
        "ground_truth_directory": str(GROUND_TRUTH),
        "sample_pose": None,
        "sample_mask": None,
        "ready": False,
    }
    mask_names = {path.name for path in mask_files}
    for path in train_files + test_files:
        try:
            with path.open("r", encoding="utf-8") as stream:
                people = json.load(stream)
        except (OSError, json.JSONDecodeError):
            report["invalid_pose_frames"] += 1
            continue
        report["parsed_pose_files"] += 1
        if path in test_files:
            expected_mask = "_".join(path.stem.split("_")[:2]) + ".npy"
            if expected_mask not in mask_names:
                report["missing_test_masks"].append(expected_mask)
        for person_frames in people.values():
            frames = _frames_by_index(person_frames)
            if not frames:
                report["invalid_pose_frames"] += 1
                continue
            for frame in frames.values():
                values = np.asarray(frame.get("keypoints", []) if isinstance(frame, dict) else [], dtype=np.float32)
                if values.size != 51 or not np.isfinite(values).all():
                    report["invalid_pose_frames"] += 1
    report["invalid_pose_frames"] += len(report["missing_test_masks"])
    for path in mask_files:
        try:
            mask = np.load(path, allow_pickle=False)
            values = np.unique(mask)
            if mask.ndim != 1 or not np.isfinite(mask).all() or not np.isin(values, (0, 1)).all():
                report["invalid_ground_truth_masks"] += 1
        except (OSError, ValueError):
            report["invalid_ground_truth_masks"] += 1
    if train_files:
        with train_files[0].open("r", encoding="utf-8") as stream:
            people = json.load(stream)
        first_person = _frames_by_index(next(iter(people.values()), {}))
        first_frame = next(iter(first_person.values()), {})
        keypoints = np.asarray(first_frame.get("keypoints", []), dtype=np.float32)
        coordinate_range = None
        if keypoints.size == 51:
            keypoint_rows = keypoints.reshape(17, 3)
            coordinate_range = {
                "x": [float(keypoint_rows[:, 0].min()), float(keypoint_rows[:, 0].max())],
                "y": [float(keypoint_rows[:, 1].min()), float(keypoint_rows[:, 1].max())],
                "confidence": [float(keypoint_rows[:, 2].min()), float(keypoint_rows[:, 2].max())],
            }
        report["sample_pose"] = {
            "file": train_files[0].name,
            "person_count": len(people),
            "first_person_frame_count": len(first_person),
            "keypoint_scalar_count": int(keypoints.size),
            "keypoint_shape": list(keypoints.reshape(-1, 3).shape) if keypoints.size % 3 == 0 else None,
            "score_shape": list(np.asarray(first_frame.get("scores", [])).shape),
            "coordinate_range": coordinate_range,
        }
    if mask_files:
        mask = np.load(mask_files[0], allow_pickle=False)
        report["sample_mask"] = {
            "file": mask_files[0].name,
            "shape": list(mask.shape),
            "values": np.unique(mask).astype(int).tolist(),
            "finite": bool(np.isfinite(mask).all()),
        }
    report["ready"] = (
        len(train_files) == 330
        and len(test_files) == 107
        and len(mask_files) == 107
        and report["parsed_pose_files"] == 437
        and report["invalid_pose_frames"] == 0
        and report["invalid_ground_truth_masks"] == 0
    )
    return report


def _merge_directory(source: Path, destination: Path) -> None:
    destination.mkdir(parents=True, exist_ok=True)
    for item in source.iterdir():
        target = destination / item.name
        if item.is_dir():
            _merge_directory(item, target)
        else:
            shutil.copy2(item, target)


def _find_directory(extraction: Path, name: str, suffix: str | None = None) -> Path | None:
    candidates = []
    for path in extraction.rglob(name):
        if not path.is_dir():
            continue
        if suffix and not any(file.name.endswith(suffix) for file in path.iterdir() if file.is_file()):
            continue
        candidates.append(path)
    return max(candidates, key=lambda path: sum(1 for _ in path.iterdir()), default=None)


def download_and_prepare(archive_path: Path | None = None) -> dict:
    report = inspect_dataset()
    if report["ready"]:
        return report

    download_root = DATA_ROOT / "_downloads"
    download_root.mkdir(parents=True, exist_ok=True)
    archive = archive_path.resolve() if archive_path else download_root / "official-stgnf-data.zip"
    if archive_path is None:
        print(f"Downloading official pose and ground-truth archive to {archive}", flush=True)
        try:
            subprocess.run(
                [sys.executable, "-m", "gdown", "--fuzzy", OFFICIAL_DATA_URL, "-O", str(archive)],
                cwd=Path(__file__).resolve().parents[1],
                check=True,
            )
        except subprocess.CalledProcessError as error:
            raise RuntimeError(
                "The upstream Google Drive archive is currently unavailable. "
                "Provide the official ZIP with `uv run stgnf prepare --archive <path>` "
                "or restore the public link before running prepare again."
            ) from error
    if not archive.is_file() or archive.stat().st_size == 0:
        raise FileNotFoundError(f"Official pose archive is missing or empty: {archive}")
    extraction = download_root / "extracted"
    extraction.mkdir(exist_ok=True)
    with zipfile.ZipFile(archive) as zipped:
        zipped.extractall(extraction)

    train_source = _find_directory(extraction, "train", "_tracked_person.json")
    test_source = _find_directory(extraction, "test", "_tracked_person.json")
    truth_source = _find_directory(extraction, "test_frame_mask", ".npy")
    if train_source is None or test_source is None or truth_source is None:
        raise RuntimeError("The official archive did not contain the expected pose/train, pose/test, and gt/test_frame_mask folders.")

    _merge_directory(train_source, POSE_TRAIN)
    _merge_directory(test_source, POSE_TEST)
    _merge_directory(truth_source, GROUND_TRUTH)
    report = inspect_dataset()
    if not report["ready"]:
        raise RuntimeError(f"Official data integrity check failed: {json.dumps(report, ensure_ascii=False)}")
    return report
