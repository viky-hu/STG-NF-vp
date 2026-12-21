from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path
from urllib.request import urlopen

import torch

from stgnf_app.clips import discover_clips
from stgnf_app.config import (
    CHECKPOINT_ROOT, DATA_ROOT, DEMO_ASSETS, OFFICIAL_CHECKPOINT, ROOT,
    TRAINED_CHECKPOINT, VIDEO_ROOT, YOLO_WEIGHTS,
)
from stgnf_app.data_checks import download_and_prepare, inspect_dataset


def _print_json(value: object) -> None:
    print(json.dumps(value, ensure_ascii=False, indent=2))


def _ensure_yolo_weights() -> Path:
    CHECKPOINT_ROOT.mkdir(parents=True, exist_ok=True)
    if YOLO_WEIGHTS.is_file():
        return YOLO_WEIGHTS
    print(f"Fetching the official Ultralytics {YOLO_WEIGHTS.name} asset.", flush=True)
    from ultralytics.utils.downloads import attempt_download_asset

    downloaded = Path(attempt_download_asset(str(YOLO_WEIGHTS), repo="ultralytics/assets"))
    if downloaded.resolve() != YOLO_WEIGHTS.resolve():
        shutil.copy2(downloaded, YOLO_WEIGHTS)
    return YOLO_WEIGHTS


def _ensure_official_checkpoint() -> Path:
    CHECKPOINT_ROOT.mkdir(parents=True, exist_ok=True)
    if OFFICIAL_CHECKPOINT.is_file():
        return OFFICIAL_CHECKPOINT
    url = "https://raw.githubusercontent.com/orhir/STG-NF/main/checkpoints/ShanghaiTech_85_9.tar"
    temporary = OFFICIAL_CHECKPOINT.with_name(f".{OFFICIAL_CHECKPOINT.name}.download")
    print(f"Caching the official ShanghaiTech checkpoint at {OFFICIAL_CHECKPOINT}", flush=True)
    try:
        with urlopen(url, timeout=60) as response, temporary.open("wb") as destination:
            shutil.copyfileobj(response, destination)
        if temporary.stat().st_size < 100_000:
            raise RuntimeError("The official STG-NF checkpoint download was incomplete.")
        temporary.replace(OFFICIAL_CHECKPOINT)
    finally:
        temporary.unlink(missing_ok=True)
    return OFFICIAL_CHECKPOINT


def _install_demo_clips() -> int:
    bundled = DEMO_ASSETS / "clips"
    if not bundled.is_dir():
        return 0
    existing_names = {clip["name"] for clip in discover_clips(refresh=True)}
    target_dir = VIDEO_ROOT / "demo"
    installed = 0
    for source in sorted(bundled.glob("*.mp4")):
        stem = source.stem
        base_id = stem.split("_", 1)[1] if stem.startswith(("abnormal_", "normal_")) else stem
        if stem in existing_names or base_id in existing_names:
            continue
        target = target_dir / source.name
        if not target.exists():
            target_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)
            installed += 1
    return installed


def _prepare_demo() -> None:
    _ensure_yolo_weights()
    calibration = TRAINED_CHECKPOINT.with_suffix(".calibration.json")
    for path in (TRAINED_CHECKPOINT, calibration):
        if not path.exists():
            shutil.copyfile(DEMO_ASSETS / path.name, path)

    _install_demo_clips()
    if discover_clips(refresh=True):
        return
    sample = VIDEO_ROOT / "samples" / "vtest.avi"
    temporary = sample.with_suffix(".download")
    url = "https://raw.githubusercontent.com/opencv/opencv/4.x/samples/data/vtest.avi"
    try:
        sample.parent.mkdir(parents=True, exist_ok=True)
        with urlopen(url, timeout=15) as response, temporary.open("wb") as destination:
            shutil.copyfileobj(response, destination)
        temporary.replace(sample)
    except OSError as exc:
        print(f"Sample download failed. You can import a local video in the demo. ({exc})")
    finally:
        temporary.unlink(missing_ok=True)


def _run_official(checkpoint: str | None = None, seed: int = 42) -> int:
    command = [
        sys.executable,
        str(ROOT / "train_eval.py"),
        "--dataset", "ShanghaiTech",
        "--data_dir", str(DATA_ROOT),
        "--exp_dir", str(DATA_ROOT / "exp_dir"),
        "--device", "cuda:0" if torch.cuda.is_available() else "cpu",
        "--seed", str(seed),
        "--num_workers", "0",
        "--seg_len", "24",
        "--seg_stride", "6",
        "--batch_size", "256",
        "--epochs", "8",
        "--K", "8",
        "--L", "1",
        "--R", "3.0",
        "--model_optimizer", "adamx",
        "--model_sched", "exp_decay",
        "--model_lr", "5e-4",
        "--model_lr_decay", "0.99",
        "--model_weight_decay", "5e-5",
    ]
    if checkpoint:
        command.extend(("--checkpoint", str(Path(checkpoint).resolve())))
    print("Using the upstream STG-NF trainer and frame-level scoring path.", flush=True)
    return subprocess.call(command, cwd=ROOT)


def main() -> None:
    parser = argparse.ArgumentParser(prog="stgnf")
    subparsers = parser.add_subparsers(dest="command", required=True)
    prepare = subparsers.add_parser("prepare", help="download and check official ShanghaiTech poses and cache YOLO pose weights")
    prepare.add_argument("--archive", type=Path, help="use an already downloaded official STG-NF data ZIP")
    subparsers.add_parser("prepare-demo", help="install the bundled model and cache public demo assets")
    subparsers.add_parser("check-data", help="inspect official pose JSON and frame-mask counts")
    subparsers.add_parser("index-clips", help="list available local RGB video and frame-sequence clips")
    train = subparsers.add_parser("train", help="train and evaluate the official eight-epoch STG-NF configuration")
    train.add_argument("--seed", type=int, default=42, help="training seed (default: 42)")
    evaluate = subparsers.add_parser("evaluate", help="run official frame-level scoring with an existing checkpoint")
    evaluate.add_argument("--checkpoint", required=True)
    serve = subparsers.add_parser("serve", help="start the loopback-only inference API")
    serve.add_argument("--host", default="127.0.0.1", choices=["127.0.0.1", "localhost"])
    serve.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()

    if args.command == "prepare":
        _ensure_official_checkpoint()
        print(f"Caching YOLO weights at {YOLO_WEIGHTS}", flush=True)
        _ensure_yolo_weights()
        print("Environment CUDA available:", torch.cuda.is_available())
        if torch.cuda.is_available():
            print("GPU:", torch.cuda.get_device_name(0))
        _print_json(download_and_prepare(args.archive))
    elif args.command == "prepare-demo":
        _prepare_demo()
    elif args.command == "check-data":
        report = inspect_dataset()
        _print_json(report)
        if not report["ready"]:
            raise SystemExit("Official pose and ground-truth counts do not match the 330 / 107 / 107 protocol.")
    elif args.command == "index-clips":
        clips = discover_clips()
        _print_json({"directory": str(VIDEO_ROOT), "clips": clips})
        if not clips:
            raise SystemExit("No RGB source video or extracted frame sequences were found. RGB clips are distributed separately from STG-NF pose/GT.")
    elif args.command == "train":
        report = inspect_dataset()
        if not report["ready"]:
            raise SystemExit("Official data failed its 330-train / 107-test / 107-mask integrity check. Run `uv run stgnf prepare` first.")
        if not torch.cuda.is_available():
            raise SystemExit("CUDA is unavailable. The intended RTX 5060 training environment is not active.")
        raise SystemExit(_run_official(seed=args.seed))
    elif args.command == "evaluate":
        report = inspect_dataset()
        if not report["ready"]:
            raise SystemExit("Official data failed its 330-train / 107-test / 107-mask integrity check. Run `uv run stgnf prepare` first.")
        raise SystemExit(_run_official(args.checkpoint))
    elif args.command == "serve":
        import uvicorn

        uvicorn.run("stgnf_app.api:app", host=args.host, port=args.port, reload=False)


if __name__ == "__main__":
    main()
