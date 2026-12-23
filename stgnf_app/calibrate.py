"""Calibrate from separately reviewed normal videos only."""

import json

import numpy as np

from stgnf_app.clips import discover_clips, resolve_clip
from stgnf_app.config import (
    FPS_PASSTHROUGH_MAX, OUTPUT_ROOT, PIPELINE_VERSION, TARGET_EVAL_FPS,
    TRAINED_CHECKPOINT, YOLO_WEIGHTS,
)
from stgnf_app.ingest import ensure_normalized_cache
from stgnf_app.inference import fingerprint, run_inference


def main():
    clips = [
        c for c in discover_clips() if c["relative_path"].startswith("validation/")
    ]
    scores = []
    model_id = fingerprint(TRAINED_CHECKPOINT)
    for clip in clips:
        override = None
        if clip["source"] == "video" and clip["fps"] > FPS_PASSTHROUGH_MAX:
            _, path = resolve_clip(clip["id"])
            override = ensure_normalized_cache(path, OUTPUT_ROOT / "normalized")
        result = run_inference(clip["id"], scores_only=True, source_override=override)
        if result["model_id"] != model_id:
            raise RuntimeError("Model changed")
        scores.extend(result["values"])
    if len(scores) < 100:
        raise ValueError(
            "需要在 videos/validation 放置独立正常视频，至少 100 个有效分数"
        )
    threshold = float(np.quantile(scores, 0.99))
    policy = {
        "pipeline": PIPELINE_VERSION,
        "target_fps": TARGET_EVAL_FPS,
        "model_id": model_id,
        "pose_id": fingerprint(YOLO_WEIGHTS),
        "minimum": 3,
        "threshold": threshold,
        "source": "validation_p99",
        "clips": [c["relative_path"] for c in clips],
        "frames": len(scores),
        "exceedance": float(np.mean(np.array(scores) > threshold)),
    }
    text = json.dumps(policy, indent=2)
    TRAINED_CHECKPOINT.with_suffix(".calibration.json").write_text(
        text, encoding="utf8"
    )
    print(text)


if __name__ == "__main__":
    main()
