from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEMO_ASSETS = ROOT / "demo_assets"
DATA_ROOT = Path(os.environ.get("STGNF_DATA_ROOT", ROOT / "data")).resolve()
SHANGHAITECH_ROOT = DATA_ROOT / "ShanghaiTech"
POSE_TRAIN = SHANGHAITECH_ROOT / "pose" / "train"
POSE_TEST = SHANGHAITECH_ROOT / "pose" / "test"
GROUND_TRUTH = SHANGHAITECH_ROOT / "gt" / "test_frame_mask"
VIDEO_ROOT = Path(os.environ.get("STGNF_VIDEO_ROOT", SHANGHAITECH_ROOT / "videos")).resolve()
CHECKPOINT_ROOT = Path(os.environ.get("STGNF_CHECKPOINT_ROOT", ROOT / "checkpoints")).resolve()
OUTPUT_ROOT = Path(os.environ.get("STGNF_OUTPUT_ROOT", ROOT / "outputs")).resolve()
JOB_ROOT = OUTPUT_ROOT / "jobs"
YOLO_WEIGHTS = CHECKPOINT_ROOT / "yolo11l-pose.pt"
YOLO_IMGSZ = 1280
YOLO_CONF = 0.15
TRACK_MAX_INTERP_GAP = 2
BYTETRACK_CONFIG = Path(__file__).resolve().parent / "bytetrack_surveillance.yaml"
TRAINED_CHECKPOINT = CHECKPOINT_ROOT / "stgnf-shanghaitech-best.pth.tar"
OFFICIAL_CHECKPOINT = CHECKPOINT_ROOT / "ShanghaiTech_85_9.tar"
FLOW_STEPS = 8
FLOW_LEVELS = 1
PRIOR_MEAN = 3.0
SEGMENT_LENGTH = 24
TRAIN_STRIDE = 6
BATCH_SIZE = 256
EPOCHS = 8
LEARNING_RATE = 5e-4
LEARNING_RATE_DECAY = 0.99
WEIGHT_DECAY = 5e-5
