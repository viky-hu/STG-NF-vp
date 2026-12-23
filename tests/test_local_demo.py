import json
import unittest
from unittest.mock import Mock, patch

import numpy as np
import torch

from stgnf_app.inference import (
    _score_track,
    alert_intervals,
    frame_range,
    reference_metrics,
)


class LocalDemoTests(unittest.TestCase):
    def test_exclusive_stop_beyond_old_limit(self):
        clip = {"frame_count": 2000, "fps": 25}
        self.assertEqual(frame_range(clip, 32000, 33000), range(800, 825))
        self.assertEqual(len(frame_range(clip)), 2000)
        with self.assertRaises(ValueError):
            frame_range(clip, 2000, 1000)

    def test_no_forced_alert_and_missing_frames_split(self):
        mask = np.array([1, 1, 0, 1, 1, 1], bool)
        scores = np.ones(6)
        self.assertEqual(alert_intervals(scores, mask, None, 3), [])
        self.assertEqual(alert_intervals(scores, mask, 1, 3), [])
        self.assertEqual(alert_intervals(scores, mask, 0.5, 3), [[3, 6]])

    def test_normal_prior_like_upstream(self):
        pose = np.arange(54, dtype=np.float32).reshape(18, 3)
        model = Mock(return_value=(None, torch.ones(1)))
        _score_track(model, [pose] * 24, 856, 480, "cpu")
        self.assertEqual(model.call_args.kwargs["label"].tolist(), [1])

    def test_evidence_uses_source_offset_only_for_benchmark(self):
        result = {
            "clip": {
                "relative_path": "testing/sample",
                "source": "frames",
                "name": "sample",
                "frame_count": 6,
            },
            "first_frame": 2,
            "stop_frame": 5,
            "frame_scores": [None, 2, 4],
            "intervals": [[1, 3]],
        }
        with (
            patch("stgnf_app.inference.GROUND_TRUTH"),
            patch("numpy.load", return_value=np.array([0, 0, 1, 1, 0, 0])),
        ):
            info = reference_metrics(result)
            self.assertEqual(
                [info[k] for k in ("abnormal", "covered", "hits", "peak")], [2, 1, 1, 2]
            )
            result["clip"]["relative_path"] = "imports/sample"
            self.assertIsNone(reference_metrics(result))

    def test_missing_weights_never_fall_back_to_author_weights(self):
        from stgnf_app.inference import run_inference

        with (
            patch("stgnf_app.inference.TRAINED_CHECKPOINT") as model,
            patch("stgnf_app.inference.resolve_clip", return_value=({}, None)),
        ):
            model.is_file.return_value = False
            with self.assertRaises(FileNotFoundError):
                run_inference("test")

    def test_incompatible_calibration_is_not_used(self):
        from stgnf_app.inference import calibration

        with patch("stgnf_app.inference.TRAINED_CHECKPOINT") as model:
            model.with_suffix.return_value.read_text.return_value = (
                '{"threshold":12,"minimum":3,"model_id":"old"}'
            )
            self.assertIsNone(calibration("new"))

    def test_calibration_requires_v2_and_target_fps(self):
        from stgnf_app.inference import calibration

        with (
            patch("stgnf_app.inference.TRAINED_CHECKPOINT") as model,
            patch("stgnf_app.inference.fingerprint", return_value="pose"),
        ):
            policy = dict(threshold=1.2, minimum=3, model_id="model", pose_id="pose",
                          pipeline="normal-prior-v2", target_fps=25.0)
            read = model.with_suffix.return_value.read_text
            read.return_value = json.dumps(policy)
            self.assertEqual(calibration("model"), policy)
            for change in ({"pipeline": "normal-prior-v1"}, {"target_fps": 30}, {"target_fps": None}):
                read.return_value = json.dumps(policy | change)
                self.assertIsNone(calibration("model"))
