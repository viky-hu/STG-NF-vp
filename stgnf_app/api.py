from __future__ import annotations

import json
import logging
import subprocess
import uuid
from contextlib import asynccontextmanager
from functools import lru_cache
from pathlib import Path
from threading import Lock, Thread
from urllib.parse import quote
from time import monotonic

import cv2
import torch
from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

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
from stgnf_app.ingest import normalize_video_fps
from stgnf_app.jobs import create_job, get_job, job_payload
from stgnf_app.history_store import get_history_store
from stgnf_app.playback import playback_file

logger = logging.getLogger(__name__)


def _warm_first_clip() -> None:
    try:
        clips = discover_clips()
        if clips:
            clip, path = resolve_clip(clips[0]["id"])
            playback_file(clip, path)
    except (KeyError, OSError, ValueError, subprocess.SubprocessError):
        logger.warning("Could not prewarm the first clip preview", exc_info=True)


_sync_lock = Lock()
_synced_store = None


def _ensure_history_synced():
    global _synced_store
    with _sync_lock:
        store = get_history_store()
        if store is not _synced_store:
            store.sync_from_disk()
            _synced_store = store
        return store


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        await run_in_threadpool(_ensure_history_synced)
    except Exception:
        logger.warning("History sync failed", exc_info=True)
    Thread(target=_warm_first_clip, name="clip-preview-warmup", daemon=True).start()
    yield


app = FastAPI(title="STG-NF Local Demo API", version="1.0.0", lifespan=lifespan)


class CreateJobRequest(BaseModel):
    clip_id: str
    start_ms: int = Field(default=0, ge=0)
    end_ms: int | None = Field(default=None, gt=0)


def benchmark_reports(model_id: str | None):
    if not model_id:
        return None, None
    return _read_benchmark_reports(model_id, int(monotonic() // 10))


@lru_cache(maxsize=4)
def _read_benchmark_reports(model_id: str, _time_bucket: int):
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
def status(refresh: bool = False) -> dict:
    if refresh:
        _read_benchmark_reports.cache_clear()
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
def clips(refresh: bool = False) -> dict:
    return {"clips": discover_clips(refresh=refresh)}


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
        fallback = get_history_store().resolve_video_path(job_id)
        if fallback:
            return FileResponse(fallback, media_type="video/mp4")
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
        try:
            dest, _ = await run_in_threadpool(
                normalize_video_fps, temp, folder, dest.stem, suffix
            )
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
    finally:
        temp.unlink(missing_ok=True)
    clips = await run_in_threadpool(discover_clips, refresh=True)
    return next(clip for clip in clips if clip["relative_path"] == "imports/" + dest.name)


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


class UpdateHistoryRequest(BaseModel):
    pinned: bool | None = None
    note: str | None = Field(default=None, max_length=200)


class BatchDeleteHistoryRequest(BaseModel):
    ids: list[str]


class CleanupHistoryRequest(BaseModel):
    mode: str
    keep_count: int = Field(default=20, ge=0)
    days: int = Field(default=7, ge=0)
    include_pinned: bool = False
    dry_run: bool = False


def _found(value):
    if value is None:
        raise HTTPException(404, "报告或文件不存在")
    return value


@app.get("/api/history")
def history(q: str | None = None, verdict: str | None = None, pipeline: str | None = None,
            pinned_only: bool = False, clip_id: str | None = None, sort: str = "newest",
            limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0)):
    return _ensure_history_synced().list_reports(
        q=q, verdict=verdict, pipeline=pipeline, pinned_only=pinned_only,
        clip_id=clip_id, sort=sort, limit=limit, offset=offset)


@app.post("/api/history/delete-batch")
def delete_batch(body: BatchDeleteHistoryRequest):
    return _ensure_history_synced().delete_reports(body.ids)


@app.post("/api/history/cleanup")
def cleanup_history(body: CleanupHistoryRequest):
    try:
        return _ensure_history_synced().cleanup(**body.model_dump())
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.get("/api/history/{report_id}")
def history_detail(report_id: str):
    return _found(_ensure_history_synced().get_report(report_id))


@app.get("/api/history/{report_id}/video")
def history_video(report_id: str):
    return FileResponse(_found(_ensure_history_synced().resolve_video_path(report_id)), media_type="video/mp4")


@app.get("/api/history/{report_id}/thumbnail")
def history_thumbnail(report_id: str):
    return FileResponse(_found(_ensure_history_synced().ensure_thumbnail(report_id)), media_type="image/jpeg")


@app.get("/api/history/{report_id}/export")
def history_export(report_id: str):
    name, data = _found(_ensure_history_synced().export_payload(report_id))
    return Response(data, media_type="application/json",
                    headers={"Content-Disposition": "attachment; filename*=UTF-8''" + quote(name)})


@app.patch("/api/history/{report_id}")
def update_history(report_id: str, body: UpdateHistoryRequest):
    return _found(_ensure_history_synced().update_report(report_id, **body.model_dump()))


@app.delete("/api/history/{report_id}")
def delete_history(report_id: str):
    try:
        return _ensure_history_synced().delete_report(report_id)
    except (ValueError, KeyError) as exc:
        raise HTTPException(404, "报告不存在") from exc
    except (RuntimeError, PermissionError) as exc:
        raise HTTPException(409, "任务运行中或文件被占用") from exc
