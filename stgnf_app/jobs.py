from __future__ import annotations

import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from typing import Any

from stgnf_app.inference import run_inference


@dataclass
class InferenceJob:
    id: str
    clip_id: str
    start_ms: int = 0
    end_ms: int | None = None
    cancelled: bool = False
    status: str = "queued"
    progress: int = 0
    message: str = "等待 GPU 推理队列"
    result: dict[str, Any] | None = None
    error: str | None = None
    events: list[dict[str, Any]] = field(default_factory=list)
    created_at: float = field(default_factory=time.time)


_jobs: dict[str, InferenceJob] = {}
_lock = threading.Lock()
_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="stgnf-inference")


def _emit(
    job: InferenceJob, message: str, kind: str = "RUNNER", progress: int | None = None
) -> None:
    with _lock:
        if job.cancelled:
            raise InterruptedError("检测已取消")
        if progress is not None:
            kind = "POSE" if progress <= 60 else "FLOW" if progress < 82 else "VIDEO"
            job.progress = max(job.progress, min(100, progress))
        job.message = message
        if job.status == "queued":
            job.status = "running"
        job.events.append(
            {
                "seq": len(job.events) + 1,
                "time": time.time(),
                "kind": kind,
                "message": message,
                "progress": job.progress,
            }
        )


def _run(job: InferenceJob) -> None:
    try:
        job.result = run_inference(
            job.clip_id,
            start_ms=job.start_ms,
            end_ms=job.end_ms,
            progress=lambda percent, message: _emit(job, message, progress=percent),
            job_id=job.id,
        )
        with _lock:
            job.status = "completed"
            job.progress = 100
            job.message = "推理完成"
            job.events.append(
                {
                    "seq": len(job.events) + 1,
                    "time": time.time(),
                    "kind": "RESULT",
                    "message": job.message,
                    "progress": 100,
                }
            )
    except Exception as exc:  # noqa: BLE001 - isolate third-party decoder and GPU errors at worker boundary
        with _lock:
            job.status = "cancelled" if job.cancelled else "failed"
            job.error = str(exc)
            job.message = str(exc)
            job.events.append(
                {
                    "seq": len(job.events) + 1,
                    "time": time.time(),
                    "kind": "ERROR",
                    "message": str(exc),
                    "progress": job.progress,
                }
            )


def create_job(clip_id: str, start_ms=0, end_ms=None) -> InferenceJob:
    job = InferenceJob(
        id=uuid.uuid4().hex, clip_id=clip_id, start_ms=start_ms, end_ms=end_ms
    )
    job.events.append(
        {
            "seq": 1,
            "time": job.created_at,
            "kind": "RUNNER",
            "message": "任务进入单 GPU 推理队列",
            "progress": 0,
        }
    )
    with _lock:
        _jobs[job.id] = job
    _executor.submit(_run, job)
    return job


def is_job_active(job_id: str) -> bool:
    with _lock:
        return job_id in _jobs and _jobs[job_id].status in {"queued", "running"}


def forget_job(job_id: str) -> None:
    with _lock:
        if job_id in _jobs and _jobs[job_id].status not in {"queued", "running"}:
            del _jobs[job_id]


def get_job(job_id: str) -> InferenceJob | None:
    with _lock:
        return _jobs.get(job_id)


def job_payload(job: InferenceJob) -> dict[str, Any]:
    with _lock:
        return {
            "id": job.id,
            "clip_id": job.clip_id,
            "status": job.status,
            "progress": job.progress,
            "message": job.message,
            "result": job.result,
            "error": job.error,
            "events": list(job.events),
        }
