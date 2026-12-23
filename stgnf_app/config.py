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
HISTORY_ROOT = OUTPUT_ROOT / "history"
YOLO_WEIGHTS = CHECKPOINT_ROOT / "yolo11l-pose.pt"
YOLO_IMGSZ = 1280
YOLO_CONF = 0.15
PIPELINE_VERSION = "normal-prior-v2"
TARGET_EVAL_FPS = 25.0
FPS_PASSTHROUGH_MIN = 23.5
FPS_PASSTHROUGH_MAX = 26.5
LOW_FPS_WARN_THRESHOLD = 20.0
DUPLICATE_FRAME_MAD_THRESH = 0.2
HIGH_DUP_RATIO_WARN = 0.35
TRACK_MAX_INTERP_GAP = 4
TRACK_INTERP_MAX_DIST_RATIO = 1.5
TRACK_STITCH_MAX_GAP = 6
TRACK_STITCH_MAX_DIST_RATIO = 1.2
TRACK_STITCH_MAX_AREA_RATIO = 2.5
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
