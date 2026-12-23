import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import cv2
import numpy as np

from stgnf_app.clips import _scan_clips
from stgnf_app.ingest import (
    build_fps_warning,
    ensure_normalized_cache,
    normalize_video_fps,
    probe_video_fps,
    read_ingest_metadata,
)


class IngestTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.dest = self.root / "imports"

    def video(self, fps, repeat=False):
        path = self.root / "source.avi"
        writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"MJPG"), fps, (64, 48))
        self.assertTrue(writer.isOpened())
        try:
            for i in range(fps):
                writer.write(np.full((48, 64, 3), 80 if repeat else (i * 9) % 240, np.uint8))
        finally:
            writer.release()
        return path

    def test_downsample_avi_upload_and_discover_mp4(self):
        source = self.video(60).rename(self.root / "upload.part")
        path, info = normalize_video_fps(source, self.dest, "clip", ".avi")
        self.assertEqual(path.name, "clip.mp4")
        self.assertEqual(info["fps_action"], "downsampled")
        self.assertEqual(info["output_frame_count"], 25)
        self.assertAlmostEqual(probe_video_fps(path)["source_fps"], 25)
        self.assertEqual(read_ingest_metadata(path), info)
        with patch("stgnf_app.clips.VIDEO_ROOT", self.root):
            clip, = _scan_clips()
        self.assertEqual(clip["source_fps"], 60)
        self.assertEqual(clip["fps"], 25)
        self.assertEqual(clip["fps_action"], "downsampled")

    def test_passthrough_and_low_fps_keep_bytes(self):
        for fps, action in [(25, "passthrough"), (10, "kept_low_fps")]:
            with self.subTest(fps=fps):
                source = self.video(fps)
                data = source.read_bytes()
                path, info = normalize_video_fps(source, self.dest, str(fps), ".avi")
                self.assertEqual(path.read_bytes(), data)
                self.assertEqual(info["fps_action"], action)
                self.assertEqual(info["output_fps"], fps)
                self.assertEqual(bool(info["fps_warning"]), fps == 10)

    def test_duplicates_and_broken_sidecar(self):
        source = self.video(25, repeat=True)
        self.assertIsNone(read_ingest_metadata(source))
        self.assertEqual(probe_video_fps(source, 3)["duplicate_ratio"], 1)
        path, info = normalize_video_fps(source, self.dest, "dup", ".avi")
        self.assertEqual(info["effective_fps"], 0)
        self.assertIn("重复", info["fps_warning"])
        path.with_name(path.name + ".ingest.json").write_text("{", encoding="utf8")
        self.assertIsNone(read_ingest_metadata(path))

    def test_warning_boundaries(self):
        self.assertIsNone(build_fps_warning(40, 26, 0.35))
        self.assertTrue(build_fps_warning(40, 24, 0.4))
        self.assertTrue(build_fps_warning(25, 19, 0.24))

    def test_cache_preserves_validation_source(self):
        source = self.video(30)
        data = source.read_bytes()
        cached = ensure_normalized_cache(source, self.dest)
        self.assertEqual(source.read_bytes(), data)
        self.assertEqual(probe_video_fps(cached)["source_fps"], 25)
        with patch("stgnf_app.ingest.normalize_video_fps") as normalize:
            self.assertEqual(ensure_normalized_cache(source, self.dest), cached)
            normalize.assert_not_called()

    def test_invalid_upload(self):
        path = self.root / "bad.part"
        path.write_bytes(b"invalid")
        with self.assertRaises(ValueError):
            normalize_video_fps(path, self.dest, "bad", ".mp4")
