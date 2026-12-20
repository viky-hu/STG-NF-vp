from __future__ import annotations

import json
from pathlib import Path

import torch
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

from stgnf_app.clips import discover_clips
from stgnf_app.config import OFFICIAL_CHECKPOINT, OUTPUT_ROOT, TRAINED_CHECKPOINT
from stgnf_app.jobs import create_job, get_job, job_payload

app = FastAPI(title="STG-NF Local Demo API", version="1.0.0")


class CreateJobRequest(BaseModel):
    clip_id: str


@app.get("/api/status")
def status() -> dict:
    report = None
    summaries = sorted(OUTPUT_ROOT.rglob("eval_summary.json"), key=lambda path: path.stat().st_mtime, reverse=True) if OUTPUT_ROOT.exists() else []
    if summaries:
        try:
            report = json.loads(summaries[0].read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            report = None
    checkpoint = TRAINED_CHECKPOINT if TRAINED_CHECKPOINT.is_file() else OFFICIAL_CHECKPOINT
    return {
        "cuda_available": torch.cuda.is_available(),
        "device": torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU",
        "checkpoint_ready": checkpoint.is_file(),
        "checkpoint_name": checkpoint.name if checkpoint.is_file() else None,
        "checkpoint_source": "trained" if checkpoint == TRAINED_CHECKPOINT else "official" if checkpoint.is_file() else None,
        "pose_clip_count": len(discover_clips()),
        "evaluation": report,
    }


@app.get("/api/clips")
def clips() -> dict:
    return {"clips": discover_clips()}


@app.post("/api/jobs")
def start_job(request: CreateJobRequest) -> dict:
    if not any(clip["id"] == request.clip_id for clip in discover_clips()):
        raise HTTPException(status_code=404, detail="片段不存在或素材目录尚未配置")
    job = create_job(request.clip_id)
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
    return FileResponse(path, media_type="video/mp4", filename="stgnf-annotated.mp4")
