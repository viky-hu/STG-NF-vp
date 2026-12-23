"""Indexed report summaries and independently compressed inference results."""
from __future__ import annotations

import json
import logging
import math
import re
import sqlite3
import threading
import time
import zlib
from contextlib import closing, contextmanager
from pathlib import Path

import cv2
import numpy as np

from stgnf_app import config
from stgnf_app.jobs import forget_job, is_job_active

logger = logging.getLogger(__name__)
_VALID_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{6,64}$")
_SCHEMA = """
CREATE TABLE IF NOT EXISTS reports (
 id TEXT PRIMARY KEY,
 clip_id TEXT NOT NULL, clip_name TEXT NOT NULL, clip_relative_path TEXT NOT NULL,
 clip_source TEXT NOT NULL, clip_width INTEGER NOT NULL DEFAULT 0, clip_height INTEGER NOT NULL DEFAULT 0,
 fps REAL NOT NULL, source_fps REAL, effective_fps REAL, fps_action TEXT, fps_warning TEXT,
 first_frame INTEGER NOT NULL, stop_frame INTEGER NOT NULL,
 start_sec REAL NOT NULL, end_sec REAL NOT NULL, duration_sec REAL NOT NULL,
 frames_processed INTEGER NOT NULL, scored_frame_count INTEGER NOT NULL, coverage_ratio REAL NOT NULL,
 people_tracked INTEGER NOT NULL DEFAULT 0, stitched_merges INTEGER NOT NULL DEFAULT 0,
 pipeline TEXT NOT NULL DEFAULT 'legacy', model_id TEXT, checkpoint TEXT, device TEXT,
 verdict TEXT NOT NULL, has_alert INTEGER NOT NULL DEFAULT 0, alert_count INTEGER NOT NULL DEFAULT 0,
 alert_frame_count INTEGER NOT NULL DEFAULT 0, threshold REAL, threshold_source TEXT,
 peak_score REAL, peak_frame_index INTEGER, mean_score REAL, p95_score REAL, min_score REAL,
 intervals_json TEXT NOT NULL, sparkline_json TEXT NOT NULL,
 video_rel_path TEXT, json_rel_path TEXT, thumb_rel_path TEXT,
 video_exists INTEGER NOT NULL DEFAULT 0, video_size_bytes INTEGER NOT NULL DEFAULT 0,
 thumb_size_bytes INTEGER NOT NULL DEFAULT 0, curve_size_bytes INTEGER NOT NULL DEFAULT 0,
 created_at REAL NOT NULL, pinned INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS report_curves (
 report_id TEXT PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,
 codec TEXT NOT NULL DEFAULT 'zlib+json', payload_blob BLOB NOT NULL, uncompressed_bytes INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reports_time ON reports(created_at DESC);
CREATE INDEX IF NOT EXISTS reports_name ON reports(clip_name);
CREATE INDEX IF NOT EXISTS reports_alert ON reports(has_alert, created_at DESC);
CREATE INDEX IF NOT EXISTS reports_pipeline ON reports(pipeline, created_at DESC);
CREATE INDEX IF NOT EXISTS reports_pin ON reports(pinned, created_at DESC);
"""


def _finite(x):
    return isinstance(x, (int, float)) and math.isfinite(x)


def build_sparkline(
    frame_scores: list[float | None], max_points: int = 72
) -> list[float | None]:
    n = len(frame_scores)
    count = min(max_points, n)
    points = []
    for i in range(count):
        bucket = frame_scores[i*n//count:(i+1)*n//count]
        peak = max((x for x in bucket if _finite(x)), default=None)
        points.append(round(peak, 4) if peak is not None else None)
    return points


def _compute_stats(frame_scores, intervals):
    values = [x for x in frame_scores if _finite(x)]
    peak = max(values, default=None)
    return dict(
        peak_score=peak, peak_frame_index=frame_scores.index(peak) if values else None,
        mean_score=float(np.mean(values)) if values else None,
        p95_score=float(np.percentile(values, 95)) if values else None,
        min_score=min(values, default=None), alert_count=len(intervals),
        alert_frame_count=sum(j-i for i, j in intervals), has_alert=bool(intervals),
    )


def _normalize(rid, result):
    if not isinstance(result, dict) or not isinstance(result.get("frame_scores"), list):
        raise ValueError("Expected a frame_scores array")
    scores = [x if _finite(x) else None for x in result["frame_scores"]]
    first = int(result.get("first_frame", 0))
    stop = int(result.get("stop_frame", first + len(scores)))
    clip = dict(result.get("clip") or {})
    info = result.get("fps_info") or {}
    fps = float(result.get("fps") or info.get("fps") or clip.get("fps") or 25)
    if fps <= 0 or not math.isfinite(fps):
        raise ValueError("Invalid fps")
    name = clip.get("name") or result.get("clip_name") or clip.get("id") or rid
    clip = {"id": result.get("clip_id", rid), "source": "unknown", "width": 0, "height": 0,
            "relative_path": name, "frame_count": stop, "duration_seconds": stop/fps, **clip, "name": name}
    clip["fps"] = fps
    intervals = result.get("intervals") or []
    mask = result.get("scored_frame_mask") or [x is not None for x in scores]
    data = {**result, "job_id": rid, "clip": clip, "fps": fps,
            "first_frame": first, "stop_frame": stop, "frame_scores": scores,
            "frames_processed": len(scores), "scored_frame_mask": mask,
            "scored_frame_count": int(result.get("scored_frame_count", sum(mask))),
            "intervals": intervals, "pipeline": result.get("pipeline") or "legacy"}
    verdict = "出现告警" if intervals else "未触发告警" if data["scored_frame_count"] else "证据不足"
    for key, default in dict(model_id="", threshold=None, people_tracked=0, stitched_merges=0,
                             track_windows={}, verdict=verdict).items():
        data.setdefault(key, default)
    data.pop("video_file", None)
    return data


def _summary(row):
    item = dict(row)
    for key in ("has_alert", "video_exists", "pinned"):
        item[key] = bool(item[key])
    for key in ("intervals", "sparkline"):
        item[key] = json.loads(item.pop(key + "_json"))
    base = "/api/history/" + item["id"]
    item.update(video_url=base+"/video" if item["video_exists"] else None,
                thumb_url=base+"/thumbnail" if item["video_exists"] or item["thumb_size_bytes"] else None,
                export_url=base+"/export",
                total_size_bytes=sum(item[k+"_size_bytes"] for k in ("video", "thumb", "curve")))
    return item


def _size(path):
    try:
        return path.stat().st_size if path.is_file() else 0
    except FileNotFoundError:
        return 0


class HistoryStore:
    def __init__(self, output_root):
        self.output_root = Path(output_root).resolve()
        self.job_root = self.output_root / "jobs"
        self.history_root = self.output_root / "history"
        self.thumb_root = self.history_root / "thumbs"
        self.db_path = self.history_root / "reports.sqlite3"
        self._lock = threading.RLock()
        for path in (self.job_root, self.thumb_root, self.db_path):
            self._check(path)
        self.thumb_root.mkdir(parents=True, exist_ok=True)
        self.job_root.mkdir(exist_ok=True)
        with self._db() as db:
            db.executescript(_SCHEMA)

    @contextmanager
    def _db(self):
        with self._lock, closing(sqlite3.connect(self.db_path, timeout=5.0, check_same_thread=False)) as db:
            db.row_factory = sqlite3.Row
            db.executescript("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;")
            with db:
                yield db

    def _check(self, path):
        if path.resolve() != path or self.output_root not in path.parents:
            raise ValueError("Unsafe history path")
        return path

    def _paths(self, rid):
        if not _VALID_ID_RE.fullmatch(rid):
            raise ValueError("Invalid report ID")
        return tuple(self._check(p) for p in (
            self.job_root / f"{rid}.raw.mp4", self.job_root / f"{rid}.mp4",
            self.thumb_root / f"{rid}.jpg", self.job_root / f"{rid}.json"))

    def resolve_video_path(self, report_id: str) -> Path | None:
        try:
            video = self._paths(report_id)[1]
            return video if video.is_file() else None
        except (ValueError, OSError):
            return None

    def save_report(
        self, report_id: str, result: dict, *, json_path: Path | None = None,
        generate_thumb: bool = True,
    ) -> dict:
        _, video, thumb, source = self._paths(report_id)
        if json_path is not None:
            source = self._check(Path(json_path).absolute())
        data = _normalize(report_id, result)
        clip, fps = data["clip"], data["fps"]
        scores, intervals = data["frame_scores"], data["intervals"]
        raw = json.dumps(data, ensure_ascii=False, allow_nan=False).encode()
        blob = zlib.compress(raw)
        fields = {k: data.get(k) for k in (
            "fps", "first_frame", "stop_frame", "frames_processed", "scored_frame_count",
            "people_tracked", "stitched_merges", "pipeline", "model_id", "checkpoint",
            "device", "verdict", "threshold", "threshold_source")}
        for key in ("source_fps", "effective_fps", "fps_action", "fps_warning"):
            fields[key] = (data.get("fps_info") or {}).get(key, clip.get(key))
        for key in ("id", "name", "relative_path", "source", "width", "height"):
            fields["clip_"+key] = clip[key]
        with self._lock:
            created = data.get("completed_at", data.get("created_at"))
            fields.update(
                id=report_id, created_at=created if _finite(created) else
                (source.stat().st_mtime if source.is_file() else time.time()),
                start_sec=data["first_frame"]/fps, end_sec=data["stop_frame"]/fps,
                duration_sec=len(scores)/fps, coverage_ratio=data["scored_frame_count"]/max(len(scores), 1),
                sparkline_json=json.dumps(build_sparkline(scores)), intervals_json=json.dumps(intervals),
                video_rel_path=video.relative_to(self.output_root).as_posix(),
                json_rel_path=source.relative_to(self.output_root).as_posix() if source.exists() else None,
                thumb_rel_path=thumb.relative_to(self.output_root).as_posix(),
                video_exists=video.is_file(), video_size_bytes=_size(video),
                thumb_size_bytes=_size(thumb), curve_size_bytes=len(blob),
                **_compute_stats(scores, intervals))
            updates = ",".join(f"{k}=excluded.{k}" for k in fields if k != "id")
            with self._db() as db:
                db.execute(f"INSERT INTO reports ({','.join(fields)}) VALUES ({','.join(':'+k for k in fields)}) "
                           f"ON CONFLICT(id) DO UPDATE SET {updates}", fields)
                db.execute("INSERT OR REPLACE INTO report_curves(report_id,payload_blob,uncompressed_bytes) "
                           "VALUES(?,?,?)", (report_id, blob, len(raw)))
            if generate_thumb:
                try:
                    self.ensure_thumbnail(report_id)
                except (OSError, cv2.error):
                    logger.warning("Thumbnail unavailable for %s", report_id, exc_info=True)
            return self._read_summary(report_id)

    def sync_from_disk(self) -> dict:
        with self._lock:
            with self._db() as db:
                known = {row[0] for row in db.execute("SELECT id FROM reports")}
                for rid in known:
                    try:
                        _, video, thumb, source = self._paths(rid)
                        db.execute("UPDATE reports SET video_exists=?, video_size_bytes=?, "
                                   "thumb_size_bytes=?, json_rel_path=? WHERE id=?",
                                   (video.is_file(), _size(video), _size(thumb),
                                    f"jobs/{rid}.json" if source.is_file() else None, rid))
                    except (ValueError, OSError):
                        logger.warning("Unsafe report %s", rid)
            added = corrupt = 0
            for source in self.job_root.glob("*.json"):
                if source.stem in known:
                    continue
                try:
                    data = json.loads(self._check(source).read_text(encoding="utf-8-sig"))
                    self.save_report(source.stem, data, json_path=source, generate_thumb=False)
                    added += 1
                except (ValueError, TypeError, KeyError, AttributeError, OverflowError, OSError,
                        sqlite3.IntegrityError, sqlite3.ProgrammingError):
                    logger.warning("Skipping corrupt report %s", source.name, exc_info=True)
                    corrupt += 1
            return dict(synced=len(known)+added, added=added, updated=len(known), skipped_corrupt=corrupt)

    def storage_stats(self) -> dict:
        with self._db() as db:
            stats = dict(db.execute("""
                SELECT count(*) report_count, sum(video_exists) video_count, sum(pinned) pinned_count,
                sum(has_alert) alert_count, sum(pipeline != ?) legacy_count,
                sum(video_size_bytes) video_bytes, sum(thumb_size_bytes) thumb_bytes,
                sum(curve_size_bytes) curve_bytes FROM reports""", (config.PIPELINE_VERSION,)).fetchone())
            stats = {k: v or 0 for k, v in stats.items()}
            stats["json_bytes"] = sum(_size(p) for p in self.job_root.glob("*.json") if not p.is_symlink())
            stats["db_bytes"] = _size(self.db_path)
            stats["total_bytes"] = sum(stats[k+"_bytes"] for k in ("db", "video", "thumb", "json"))
            return stats

    def list_reports(self, *, q=None, verdict=None, pipeline=None, pinned_only=False,
                     clip_id=None, sort="newest", limit=100, offset=0):
        where, args = ["1"], []
        if q:
            where.append("instr(lower(clip_name || ' ' || clip_relative_path || ' ' || note || ' ' || id), lower(?))")
            args.append(q.strip())
        for key, value in (("clip_id", clip_id), ("pipeline", pipeline)):
            if value and value != "all":
                where.append(key+"=?")
                args.append(value)
        if pinned_only:
            where.append("pinned=1")
        where.append({"alert":"has_alert=1", "normal":"has_alert=0",
                      "insufficient":"scored_frame_count=0"}.get(verdict, "1"))
        order = {"peak_desc":"peak_score DESC NULLS LAST, ",
                 "size_desc":"(video_size_bytes+thumb_size_bytes+curve_size_bytes) DESC, "}.get(sort, "")
        sql = " FROM reports WHERE " + " AND ".join(where)
        with self._lock:
            with self._db() as db:
                total = db.execute("SELECT count(*)"+sql, args).fetchone()[0]
                rows = db.execute("SELECT *"+sql+" ORDER BY "+order+"created_at DESC,id DESC LIMIT ? OFFSET ?",
                                  [*args, limit, offset]).fetchall()
            return dict(items=list(map(_summary, rows)), total=total, limit=limit, offset=offset,
                        storage=self.storage_stats())

    def get_report(self, report_id: str) -> dict | None:
        with self._db() as db:
            row = db.execute("SELECT * FROM reports WHERE id=?", (report_id,)).fetchone()
            if not row:
                return None
            summary = _summary(row)
            blob = db.execute("SELECT payload_blob FROM report_curves WHERE report_id=?", (report_id,)).fetchone()[0]
            data = json.loads(zlib.decompress(blob))
            data.update(history=summary, video_url=summary["video_url"] or "")
            return data

    def _read_summary(self, report_id):
        with self._db() as db:
            row = db.execute("SELECT * FROM reports WHERE id=?", (report_id,)).fetchone()
            return _summary(row) if row else None

    def update_report(self, report_id: str, *, pinned: bool | None = None,
                      note: str | None = None) -> dict | None:
        with self._db() as db:
            if pinned is not None or note is not None:
                db.execute("UPDATE reports SET pinned=coalesce(?,pinned), note=coalesce(?,note) WHERE id=?",
                           (pinned, note.strip()[:200] if note is not None else None, report_id))
            row = db.execute("SELECT * FROM reports WHERE id=?", (report_id,)).fetchone()
            return _summary(row) if row else None

    def ensure_thumbnail(self, report_id: str) -> Path | None:
        with self._lock:
            item = self._read_summary(report_id)
            if not item:
                return None
            try:
                _, video, thumb, _ = self._paths(report_id)
            except (ValueError, OSError):
                return None
            if thumb.is_file():
                return thumb
            if not video.is_file():
                return None
            cap = cv2.VideoCapture(str(video))
            try:
                first_alert = item["intervals"][0][0] if item["intervals"] else None
                for i in (item["peak_frame_index"], first_alert, 0):
                    if i is None:
                        continue
                    cap.set(cv2.CAP_PROP_POS_FRAMES, i)
                    ok, frame = cap.read()
                    if ok:
                        break
                else:
                    return None
            finally:
                cap.release()
            h, w = frame.shape[:2]
            if w > 320:
                frame = cv2.resize(frame, (320, max(1, round(h*320/w))), interpolation=cv2.INTER_AREA)
            tmp = self._check(thumb.with_suffix(".tmp.jpg"))
            tmp.write_bytes(cv2.imencode(".jpg", frame)[1].tobytes())
            tmp.replace(thumb)
            with self._db() as db:
                db.execute("UPDATE reports SET thumb_size_bytes=? WHERE id=?", (_size(thumb), report_id))
            return thumb

    def export_payload(self, report_id: str) -> tuple[str, bytes] | None:
        data = self.get_report(report_id)
        if data:
            name = re.sub(r"[^\w-]", "_", data["clip"]["name"])[:64]
            return f"{name}-{report_id[:8]}.json", json.dumps(data, ensure_ascii=False).encode()


    def _safe_unlink(self, path: Path) -> int:
        size = _size(self._check(path))
        for attempt in range(4):
            try:
                self._check(path).unlink()
                return size
            except FileNotFoundError:
                return 0
            except PermissionError:
                if attempt == 3:
                    raise
                time.sleep(0.06)

    def _remove(self, rid, video_only=False):
        paths = self._paths(rid)
        if is_job_active(rid):
            raise RuntimeError("任务仍在运行")
        with self._db() as db:
            if not db.execute("SELECT 1 FROM reports WHERE id=?", (rid,)).fetchone():
                raise KeyError(rid)
            freed = sum(self._safe_unlink(p) for p in (paths[:2] if video_only else paths))
            if video_only:
                db.execute("UPDATE reports SET video_exists=0, video_size_bytes=0 WHERE id=?", (rid,))
            else:
                db.execute("DELETE FROM reports WHERE id=?", (rid,))
        if not video_only:
            forget_job(rid)
        return freed

    def delete_report(self, report_id: str) -> dict:
        with self._lock:
            return dict(deleted_id=report_id, freed_bytes=self._remove(report_id), storage=self.storage_stats())

    def _batch(self, ids, video_only=False):
        deleted, skipped, freed = [], [], 0
        for rid in dict.fromkeys(ids):
            try:
                freed += self._remove(rid, video_only)
                deleted.append(rid)
            except (KeyError, ValueError, RuntimeError, OSError) as exc:
                skipped.append(dict(id=rid, reason=str(exc)))
        return dict(deleted_ids=deleted, skipped_ids=[s["id"] for s in skipped],
                    skipped=skipped, freed_bytes=freed)

    def delete_reports(self, ids: list[str]) -> dict:
        with self._lock:
            return dict(**self._batch(ids), storage=self.storage_stats())

    def _orphans(self, known, skipped):
        for folder, suffixes in ((self.job_root, (".raw.mp4", ".mp4", ".json")), (self.thumb_root, (".jpg",))):
            for path in folder.iterdir():
                suffix = next((s for s in suffixes if path.name.endswith(s)), None)
                if not suffix or not path.is_file():
                    continue
                rid = path.name[:-len(suffix)]
                if not _VALID_ID_RE.fullmatch(rid) or rid.casefold() in known:
                    continue
                if is_job_active(rid) or path.resolve() != path:
                    skipped.add(rid)
                    continue
                yield rid, path

    def cleanup(self, mode: str, *, keep_count: int = 20, days: int = 7,
                include_pinned: bool = False, dry_run: bool = False) -> dict:
        if mode not in {"all", "keep_latest", "older_than_days", "deduplicate", "legacy_pipeline", "video_only"}:
            raise ValueError("未知清理方式")
        if keep_count < 0 or days < 0:
            raise ValueError("清理参数不能为负")
        video_only = mode == "video_only"
        with self._lock:
            with self._db() as db:
                rows = db.execute("SELECT * FROM reports ORDER BY created_at DESC,id DESC").fetchall()
            known = {row["id"].casefold() for row in rows}
            skipped, seen, matched = set(), set(), []
            protected = eligible = estimated = 0
            cutoff = time.time() - days*86400
            for row in rows:
                rid = row["id"]
                if is_job_active(rid):
                    skipped.add(rid)
                    continue
                group = tuple(row[k] for k in ("clip_relative_path", "first_frame", "stop_frame", "pipeline"))
                duplicate = group in seen
                seen.add(group)
                if row["pinned"] and not include_pinned:
                    protected += 1
                    continue
                eligible += 1
                if not {
                    "all": True, "keep_latest": eligible > keep_count,
                    "older_than_days": row["created_at"] < cutoff, "deduplicate": duplicate,
                    "legacy_pipeline": row["pipeline"] != config.PIPELINE_VERSION,
                    "video_only": row["video_exists"],
                }[mode]:
                    continue
                try:
                    paths = self._paths(rid)
                    estimated += sum(_size(p) for p in (paths[:2] if video_only else paths))
                except (ValueError, OSError):
                    skipped.add(rid)
                    continue
                matched.append(rid)
            orphans = [] if video_only else list(self._orphans(known, skipped))
            result = dict(mode=mode, dry_run=dry_run, matched_count=len(matched), pinned_protected_count=protected)
            if dry_run:
                result.update(matched_ids=matched, estimated_freed_bytes=estimated+sum(_size(p) for _, p in orphans),
                              orphan_file_count=len(orphans))
            else:
                result.update(self._batch(matched, video_only), orphan_files_removed=0)
                skipped.update(result["skipped_ids"])
                for rid, path in orphans:
                    if is_job_active(rid):
                        skipped.add(rid)
                        continue
                    try:
                        result["freed_bytes"] += self._safe_unlink(path)
                        result["orphan_files_removed"] += 1
                    except (ValueError, OSError):
                        skipped.add(rid)
                before = _size(self.db_path)
                with self._db() as db:
                    db.execute("VACUUM")
                result["freed_bytes"] += max(0, before-_size(self.db_path))
            return dict(result, skipped_ids=sorted(skipped), storage=self.storage_stats())


_store = None
_store_lock = threading.Lock()


def get_history_store() -> HistoryStore:
    global _store
    with _store_lock:
        if _store is None or _store.output_root != config.OUTPUT_ROOT.resolve():
            _store = HistoryStore(config.OUTPUT_ROOT)
        return _store
