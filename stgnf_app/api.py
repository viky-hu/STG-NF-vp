from __future__ import annotations

import json
import subprocess
import uuid
from pathlib import Path

import cv2
import torch
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from stgnf_app.clips import VIDEO_EXTENSIONS, discover_clips, resolve_clip
from stgnf_app.config import (
    DATA_ROOT,
    DEMO_ASSETS,
    OFFICIAL_CHECKPOINT,
    OUTPUT_ROOT,
    TRAINED_CHECKPOINT,
    VIDEO_ROOT,
    YOLO_WEIGHTS,
)
from stgnf_app.inference import calibration, fingerprint, frame_range, iter_frames
from stgnf_app.jobs import create_job, get_job, job_payload
from stgnf_app.playback import playback_file

app = FastAPI(title="STG-NF Local Demo API", version="1.0.0")


class CreateJobRequest(BaseModel):
    clip_id: str
    start_ms: int = Field(default=0, ge=0)
    end_ms: int | None = Field(default=None, gt=0)


def benchmark_reports(model_id):
    if not model_id:
        return None, None
    local = official = None
    root = DATA_ROOT / "exp_dir" / "ShanghaiTech"
    reports = sorted(
        root.glob("*/eval_summary.json"), key=lambda p: p.stat().st_mtime, reverse=True
    )
    bundled = DEMO_ASSETS / "eval_summary.json"
    for path in [OUTPUT_ROOT / "eval_summary.json", *reports, bundled]:
        try:
            value = json.loads(path.read_text(encoding="utf8"))
            source = Path(value["checkpoint"])
            if source.name == OFFICIAL_CHECKPOINT.name and official is None:
                official = value["frame_level_micro_auc"]
            elif (
                local is None
                and value.get("training_seed") is not None
                and (value.get("model_id") if path == bundled else fingerprint(source)) == model_id
            ):
                local = value
            if local and official is not None:
                break
        except (OSError, KeyError, ValueError):
            continue
    return local, official


@app.get("/api/status")
def status() -> dict:
    checkpoint = TRAINED_CHECKPOINT
    model_id = fingerprint(checkpoint) if checkpoint.is_file() else None
    report, official = benchmark_reports(model_id)
    return {
        "cuda_available": torch.cuda.is_available(),
        "device": torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU",
        "checkpoint_ready": bool(model_id and YOLO_WEIGHTS.is_file()),
        "model_id": model_id,
        "calibration": calibration(model_id)
        if model_id and YOLO_WEIGHTS.is_file()
        else None,
        "checkpoint_name": checkpoint.name if checkpoint.is_file() else None,
        "checkpoint_source": "trained" if model_id else None,
        "pose_clip_count": len(discover_clips()),
        "evaluation": report,
        "official_auc": official,
    }


@app.get("/api/clips")
def clips() -> dict:
    return {"clips": discover_clips()}


@app.post("/api/jobs")
def start_job(request: CreateJobRequest) -> dict:
    if not any(clip["id"] == request.clip_id for clip in discover_clips()):
        raise HTTPException(status_code=404, detail="片段不存在或素材目录尚未配置")
    if not TRAINED_CHECKPOINT.is_file() or not YOLO_WEIGHTS.is_file():
        raise HTTPException(409, "请检查自训模型和姿态权重")
    try:
        frame_range(resolve_clip(request.clip_id)[0], request.start_ms, request.end_ms)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    job = create_job(request.clip_id, request.start_ms, request.end_ms)
    return job_payload(job)


@app.get("/api/jobs/{job_id}")
def read_job(job_id: str) -> dict:
    job = get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="任务不存在")
    return job_payload(job)


@app.get("/api/jobs/{job_id}/video")
def read_video(job_id: str) -> FileResponse:
    job = get_job(job_id)
    if job is None or not job.result or not job.result.get("video_file"):
        raise HTTPException(status_code=404, detail="标注视频尚未生成")
    path = Path(job.result["video_file"]).resolve()
    if path.parent != (OUTPUT_ROOT / "jobs").resolve() or not path.is_file():
        raise HTTPException(status_code=404, detail="标注视频文件不存在")
    return FileResponse(path, media_type="video/mp4")


@app.post("/api/jobs/{job_id}/cancel")
def cancel(job_id: str):
    job = get_job(job_id)
    if not job:
        raise HTTPException(404, "任务不存在")
    job.cancelled = True
    return job_payload(job)


@app.post("/api/clips")
async def upload(request: Request, name: str):
    suffix = Path(name).suffix.lower()
    if suffix not in VIDEO_EXTENSIONS:
        raise HTTPException(415, "请导入 MP4、MOV、AVI、MKV 或 M4V")
    folder = VIDEO_ROOT / "imports"
    folder.mkdir(parents=True, exist_ok=True)
    stem = "".join(ch for ch in Path(name).stem if ch.isalnum() or ch in "-_")[:48]
    dest = folder / f"{stem}-{uuid.uuid4().hex[:10]}{suffix}"
    temp = dest.with_suffix(".part")
    try:
        with temp.open("xb") as stream:
            async for chunk in request.stream():
                if stream.tell() + len(chunk) > 2**31:
                    raise HTTPException(413, "导入上限为 2 GiB")
                stream.write(chunk)
        cap = cv2.VideoCapture(str(temp))
        try:
            if (
                not cap.read()[0]
                or cap.get(cv2.CAP_PROP_FRAME_COUNT) < 1
                or cap.get(cv2.CAP_PROP_FPS) <= 0
            ):
                raise HTTPException(422, "无法解码此视频")
        finally:
            cap.release()
        temp.rename(dest)
    finally:
        temp.unlink(missing_ok=True)
    return next(
        x for x in discover_clips() if x["relative_path"] == "imports/" + dest.name
    )


@app.get("/api/clips/{clip_id}/preview")
def preview(clip_id: str, frame: int = 0):
    try:
        clip, path = resolve_clip(clip_id)
    except KeyError:
        raise HTTPException(404, "素材不存在")
    index = max(0, min(frame, clip["frame_count"] - 1))
    img = next(iter_frames(path, clip["source"], range(index, index + 1)))
    return Response(cv2.imencode(".jpg", img)[1].tobytes(), media_type="image/jpeg")


@app.get("/api/clips/{clip_id}/video")
def play_clip(clip_id: str, convert: bool = False) -> FileResponse:
    try:
        clip, path = resolve_clip(clip_id)
        media = playback_file(clip, path, convert)
    except KeyError:
        raise HTTPException(404, "素材不存在") from None
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        raise HTTPException(422, "无法生成可播放的预览") from exc
    return FileResponse(media, media_type="video/mp4")
