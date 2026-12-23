import json
import tempfile
import time
import unittest
import zlib
from pathlib import Path
from unittest.mock import patch

import cv2
import numpy as np
from fastapi.testclient import TestClient

from stgnf_app import config, jobs
from stgnf_app.api import app
from stgnf_app.history_store import HistoryStore, build_sparkline, get_history_store


class HistoryTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(dir=Path.cwd())
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / "outputs"
        self.enterContext(patch.object(config, "OUTPUT_ROOT", self.root))
        self.enterContext(patch.dict(jobs._jobs, clear=True))
        self.store = get_history_store()
        self.folder = self.store.job_root
        self.data = dict(clip=dict(name="测试/源", relative_path="demo"), fps=10,
                         frame_scores=[None, 2, 9, 1], intervals=[[1, 3]],
                         pipeline=config.PIPELINE_VERSION, reference={"mask": [0, 1, 0, 0]})

    def save(self, rid="report1", **extra):
        return self.store.save_report(rid, {**self.data, **extra}, generate_thumb=False)

    def video(self):
        path = self.folder / "report1.mp4"
        writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), 10, (400, 200))
        try:
            for i in range(4):
                writer.write(np.full((200, 400, 3), i * 60, np.uint8))
        finally:
            writer.release()
        return path

    def test_peaks_and_gaps(self):
        self.assertEqual(build_sparkline([None, float("nan"), 0, 99, 1, 2], 3), [None, 99, 2])
        self.assertEqual(build_sparkline([1.23456, float("inf")]), [1.2346, None])
        self.assertEqual(len(build_sparkline([0]*1234)), 72)
        self.assertEqual(build_sparkline([]), [])

    def test_hot_and_cold(self):
        item = self.save()
        self.assertEqual((item["peak_frame_index"], item["mean_score"], item["alert_frame_count"]), (2, 4, 2))
        self.assertAlmostEqual(item["p95_score"], 8.3)
        self.assertEqual(item["coverage_ratio"], .75)
        with self.store._db() as db:
            self.assertEqual(db.execute("pragma journal_mode").fetchone()[0], "wal")
            row = db.execute("select * from report_curves").fetchone()
            raw = zlib.decompress(row["payload_blob"])
            self.assertEqual(len(raw), row["uncompressed_bytes"])
            self.assertEqual(json.loads(raw)["reference"], self.data["reference"])
        for key in ("frame_scores", "reference", "scored_frame_mask"):
            self.assertNotIn(key, self.store.list_reports()["items"][0])
        self.store.update_report("report1", pinned=True, note="  hello  ")
        self.assertEqual(self.save()["note"], "hello")
        self.assertTrue(HistoryStore(self.root).get_report("report1")["history"]["pinned"])
        self.assertEqual(len(self.store.update_report("report1", note="a"*210)["note"]), 200)

    def test_sync(self):
        for i in (1, 2):
            source = self.folder / f"report{i}.json"
            source.write_text(json.dumps({**self.data, "pipeline": f"normal-prior-v{i}"}))
        bad = self.folder / "broken.json"
        bad.write_text("{")
        video = self.video()
        with self.assertLogs(level="WARNING"), patch("cv2.VideoCapture") as capture:
            self.assertEqual(self.store.sync_from_disk()["added"], 2)
            capture.assert_not_called()
        bad.unlink()
        self.store.update_report("report1", pinned=True, note="keep")
        self.assertEqual(self.store.sync_from_disk()["updated"], 2)
        self.assertEqual(self.store.storage_stats()["legacy_count"], 1)
        for p in self.folder.iterdir():
            p.unlink()
        self.assertFalse(video.exists())
        self.store.sync_from_disk()
        data = self.store.get_report("report1")
        self.assertEqual(data["video_url"], "")
        self.assertEqual(data["history"]["note"], "keep")
        self.assertTrue(data["history"]["pinned"])
        self.assertEqual(data["frame_scores"], self.data["frame_scores"])

    def test_filters(self):
        self.save(completed_at=1)
        self.save("report2", completed_at=2, intervals=[], frame_scores=[None], pipeline="legacy")
        self.store.update_report("report1", pinned=True, note="FIND")
        query = self.store.list_reports
        self.assertEqual(query()["items"][0]["id"], "report2")
        self.assertEqual(query(sort="peak_desc", limit=1)["items"][0]["id"], "report1")
        self.assertEqual(query(q="find", pinned_only=True, verdict="alert")["total"], 1)
        self.assertEqual(query(verdict="insufficient", pipeline="legacy")["total"], 1)
        self.assertEqual(query(verdict="normal", offset=1)["items"], [])

    def test_paths_retry_and_batch(self):
        self.save()
        self.save("report2")
        jobs._jobs["report1"] = jobs.InferenceJob("report1", "clip")
        jobs._jobs["report2"] = jobs.InferenceJob("report2", "clip", status="completed")
        outside = self.root.parent / "protected"
        outside.write_bytes(b"safe")
        with self.assertRaises(ValueError):
            self.store._safe_unlink(outside)
        self.assertIsNone(self.store.resolve_video_path("../report1"))
        with patch.object(Path, "unlink", side_effect=[PermissionError]*3+[None]), patch("time.sleep") as sleep:
            self.store._safe_unlink(self.folder / "report2.mp4")
            self.assertEqual(sleep.call_count, 3)
        result = self.store.delete_reports(["report1", "report2", "report2", "../bad", "missing"])
        self.assertEqual(result["deleted_ids"], ["report2"])
        self.assertEqual(len(result["skipped_ids"]), 3)
        self.assertIsNone(jobs.get_job("report2"))
        self.assertTrue(outside.exists())
        with self.store._db() as db:
            self.assertEqual(db.execute("select count(*) from report_curves").fetchone()[0], 1)

    def test_policies(self):
        self.save(completed_at=1)
        self.save("report2", completed_at=time.time())
        self.save("report3", completed_at=2, pipeline="normal-prior-v1")
        self.save("report4", completed_at=3, first_frame=2)
        self.store.update_report("report4", pinned=True)
        jobs._jobs["active1"] = jobs.InferenceJob("active1", "clip", status="running")
        self.save("active1", first_frame=4)
        for name in ("orphan.raw.mp4", "orphan.json", "orphan.mp4", "active1.mp4"):
            (self.folder / name).write_bytes(b"123")
        (self.store.thumb_root / "orphan.jpg").write_bytes(b"jpg")
        before = self.store.db_path.read_bytes()
        for mode, ids in [("all", ["report2", "report3", "report1"]),
                          ("keep_latest", ["report3", "report1"]),
                          ("older_than_days", ["report3", "report1"]),
                          ("deduplicate", ["report1"]), ("legacy_pipeline", ["report3"])]:
            preview = self.store.cleanup(mode, dry_run=True, keep_count=1)
            self.assertEqual(preview["matched_ids"], ids)
            self.assertEqual(preview["skipped_ids"], ["active1"])
            self.assertEqual(preview["orphan_file_count"], 4)
            self.assertEqual(preview["estimated_freed_bytes"], 12)
        self.assertEqual(before, self.store.db_path.read_bytes())
        result = self.store.cleanup("all")
        self.assertEqual(result["orphan_files_removed"], 4)
        self.assertEqual(result["storage"]["report_count"], 2)
        self.assertTrue((self.folder / "active1.mp4").exists())
        self.assertEqual(self.store.cleanup("all", include_pinned=True)["deleted_ids"], ["report4"])
        with self.assertRaises(ValueError):
            self.store.cleanup("invalid")

    def test_root_switch_and_size_sort(self):
        (self.folder / "report1.mp4").write_bytes(b"x"*4096)
        self.save(clip_id="source1", completed_at=1)
        self.save("report2", completed_at=2)
        self.assertEqual(self.store.list_reports(sort="size_desc")["items"][0]["id"], "report1")
        self.assertEqual(self.store.list_reports(clip_id="source1")["total"], 1)
        with patch.object(config, "OUTPUT_ROOT", self.root.parent / "other"):
            self.assertEqual(get_history_store().storage_stats()["report_count"], 0)
        self.assertEqual(get_history_store().storage_stats()["report_count"], 2)

    def test_cleanup_executes_preview(self):
        for mode in ("keep_latest", "older_than_days", "legacy_pipeline", "deduplicate"):
            with self.subTest(mode=mode):
                self.save(completed_at=time.time())
                self.save("report2", completed_at=1,
                          pipeline="legacy" if mode == "legacy_pipeline" else config.PIPELINE_VERSION)
                preview = self.store.cleanup(mode, dry_run=True, keep_count=1)
                self.assertEqual(preview["matched_ids"], ["report2"])
                self.assertEqual(self.store.cleanup(mode, keep_count=1)["deleted_ids"], ["report2"])
                self.assertIsNotNone(self.store.get_report("report1"))

    def test_invalid_payload_and_unsafe_paths(self):
        (self.folder / "badrow.json").write_text('{"frame_scores":"oops"}')
        with self.assertLogs(level="WARNING"):
            self.assertEqual(self.store.sync_from_disk()["skipped_corrupt"], 1)
        with self.assertRaises(ValueError):
            self.store.save_report("../unsafe", self.data)
        self.assertIsNone(self.store.ensure_thumbnail("../unsafe"))
        self.save()
        with patch.object(Path, "unlink", side_effect=PermissionError), patch("time.sleep"):
            self.assertEqual(self.store.delete_reports(["report1"])["skipped_ids"], ["report1"])
        self.assertIsNotNone(self.store.get_report("report1"))

    def test_video_only(self):
        video = self.video()
        self.save()
        raw = self.folder / "report1.raw.mp4"
        raw.write_bytes(b"x")
        thumb = self.store.ensure_thumbnail("report1")
        self.assertEqual(cv2.imdecode(np.frombuffer(thumb.read_bytes(), np.uint8), 1).shape[:2], (160, 320))
        self.assertEqual(self.store.cleanup("video_only", dry_run=True)["estimated_freed_bytes"], video.stat().st_size+1)
        self.store.cleanup("video_only")
        self.assertFalse(video.exists() or raw.exists())
        self.assertEqual(self.store.ensure_thumbnail("report1"), thumb)
        self.assertEqual(self.store.get_report("report1")["video_url"], "")
        self.assertTrue(self.store.export_payload("report1"))
        self.store.delete_report("report1")
        self.assertFalse(thumb.exists())

    def test_api(self):
        self.video()
        (self.folder / "report1.json").write_text(json.dumps(self.data))
        client = TestClient(app)
        base = "/api/history"
        path = base + "/report1"
        self.assertEqual(client.get(base).json()["total"], 1)
        self.assertEqual(client.get(path).json()["history"]["peak_score"], 9)
        for url in (path+"/thumbnail", path+"/video", "/api/jobs/report1/video", path+"/export"):
            self.assertEqual(client.get(url).status_code, 200)
        self.assertEqual(client.patch(path, json={"note":"x"*201}).status_code, 422)
        self.assertTrue(client.patch(path, json={"pinned":True}).json()["pinned"])
        self.assertEqual(client.post(base+"/cleanup", json={"mode":"bad"}).status_code, 422)
        self.assertEqual(client.post(base+"/cleanup", json={"mode":"all","dry_run":True}).json()["matched_count"], 0)
        jobs._jobs["report1"] = jobs.InferenceJob("report1", "clip")
        self.assertEqual(client.delete(path).status_code, 409)
        jobs._jobs.clear()
        self.assertEqual(client.delete(path).status_code, 200)
        self.assertEqual(client.delete(path).status_code, 404)
        self.assertEqual(client.get(path).status_code, 404)
        self.assertEqual(client.post(base+"/delete-batch", json={"ids":["report1"]}).json()["skipped_ids"], ["report1"])
