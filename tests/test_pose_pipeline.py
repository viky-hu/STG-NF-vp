import unittest
from unittest.mock import Mock

import numpy as np
import torch
from ultralytics.utils import YAML

from models.STG_NF.model_pose import STG_NF
from stgnf_app.config import BYTETRACK_CONFIG, OFFICIAL_CHECKPOINT, SEGMENT_LENGTH, YOLO_IMGSZ
from stgnf_app.inference import (
    _interpolate_short_gaps,
    _load_checkpoint,
    _score_track,
    _stitch_tracklets,
    coco17_to_openpose18,
)
from utils.data_utils import normalize_pose


class PosePipelineTests(unittest.TestCase):
    def test_coco_to_openpose_adds_neck_and_reorders_exactly(self) -> None:
        points = np.arange(51, dtype=np.float32).reshape(17, 3)
        converted = coco17_to_openpose18(points)
        self.assertEqual(converted.shape, (18, 3))
        np.testing.assert_allclose(converted[1], (points[5] + points[6]) / 2)
        np.testing.assert_allclose(converted[2], points[6])
        np.testing.assert_allclose(converted[17], points[3])

    def test_official_normalizer_centers_xy_and_preserves_confidence(self) -> None:
        pose = np.zeros((1, 24, 18, 3), dtype=np.float32)
        pose[0, :, :, 0] = np.arange(18, dtype=np.float32)[None, :]
        pose[0, :, :, 1] = np.arange(24, dtype=np.float32)[:, None] * 2
        pose[0, :, :, 2] = 0.75
        normalized = normalize_pose(pose, vid_res=[856, 480])
        np.testing.assert_allclose(normalized[..., :2].mean(axis=(1, 2)), 0, atol=1e-6)
        np.testing.assert_allclose(normalized[..., 2], 0.75)
        self.assertTrue(np.isfinite(normalized).all())

    def test_track_gap_stays_unscored_and_complete_windows_are_batched(self) -> None:
        pose = np.repeat(np.arange(18, dtype=np.float32)[:, None], 3, axis=1)
        track = [pose] * SEGMENT_LENGTH + [None] * 5 + [pose] * SEGMENT_LENGTH
        model = Mock(return_value=(None, torch.tensor([1.0, 2.0])))

        scores = _score_track(model, track, width=856, height=480, device="cpu")

        model.assert_called_once()
        self.assertEqual(tuple(model.call_args.args[0].shape), (2, 2, SEGMENT_LENGTH, 18))
        self.assertEqual(
            [(index, score) for index, score in enumerate(scores) if score is not None],
            [(SEGMENT_LENGTH // 2, 1.0), (SEGMENT_LENGTH + 5 + SEGMENT_LENGTH // 2, 2.0)],
        )

    def test_short_internal_gaps_are_interpolated_and_scored(self) -> None:
        left = np.arange(54, dtype=np.float32).reshape(18, 3)
        right = left + 6
        for missing in ([None], [np.full_like(left, np.nan), None], [None] * 4):
            with self.subTest(gap=len(missing)):
                center = SEGMENT_LENGTH // 2
                track = [left] * center + missing + [right] * (center - len(missing))

                interpolated = _interpolate_short_gaps(track)

                self.assertIsNot(interpolated, track)
                for offset, original in enumerate(missing):
                    np.testing.assert_allclose(
                        interpolated[center + offset],
                        left + (right - left) * ((offset + 1) / (len(missing) + 1)),
                        atol=1e-5,
                    )
                    self.assertIs(track[center + offset], original)
                model = Mock(return_value=(None, torch.tensor([1.0])))
                scores = _score_track(model, track, width=856, height=480, device="cpu")
                model.assert_called_once()
                self.assertEqual(scores, [None] * center + [1.0] + [None] * (center - 1))

    def test_gap_displacement_guard(self):
        pose = np.ones((18, 3))
        track = [pose, None, pose]
        boxes = {0: np.array([0, 0, 10, 20]), 2: np.array([31, 0, 41, 20])}
        self.assertIsNone(_interpolate_short_gaps(track, boxes=boxes)[1])
        boxes[2] = np.array([30, 0, 40, 20])
        np.testing.assert_allclose(_interpolate_short_gaps(track, boxes=boxes)[1], pose)

    def test_stitch_prefers_closest_and_keeps_original_tracks(self):
        box = np.array([0, 0, 10, 20])
        boxes = {1: {0: box}, 2: {2: box + 2}, 3: {2: box}, 4: {9: box}}
        tracks = {tid: [box if i in frames else None for i in range(10)]
                  for tid, frames in boxes.items()}
        poses, joined, members, count = _stitch_tracklets(tracks, boxes)
        self.assertEqual(count, 2)
        self.assertEqual(members, {1: [1, 3, 4], 2: [2]})
        self.assertEqual(set(joined[1]), {0, 2, 9})
        self.assertIs(poses[1][9], box)
        self.assertIsNone(tracks[1][9])
        self.assertEqual(set(boxes[1]), {0})

    def test_stitch_rejects_overlap_long_gap_jump_and_scale_change(self):
        box = np.array([0, 0, 10, 20])
        for start, other in [(0, box), (8, box), (1, box + 100), (1, box * 2)]:
            with self.subTest(start=start, other=other):
                boxes = {1: {0: box}, 2: {start: other}}
                poses = {1: [box] + [None] * 8, 2: [None] * start + [other] + [None] * (8 - start)}
                self.assertEqual(_stitch_tracklets(poses, boxes)[3], 0)

    def test_five_frame_gap_stays_unscored(self) -> None:
        pose = np.arange(54, dtype=np.float32).reshape(18, 3)
        track = [pose] * 12 + [None] * 5 + [pose] * 12
        self.assertEqual(_interpolate_short_gaps(track)[12:17], [None] * 5)
        model = Mock()
        self.assertEqual(
            _score_track(model, track, width=856, height=480, device="cpu"),
            [None] * len(track),
        )
        model.assert_not_called()

    def test_track_ends_are_not_extrapolated(self) -> None:
        pose = np.arange(54, dtype=np.float32).reshape(18, 3)
        invalid = np.full_like(pose, np.inf)
        interpolated = _interpolate_short_gaps([None, pose, invalid, None])
        self.assertIsNone(interpolated[0])
        self.assertIs(interpolated[1], pose)
        self.assertIs(interpolated[2], invalid)
        self.assertIsNone(interpolated[3])

    def test_surveillance_bytetrack_config(self) -> None:
        self.assertEqual(YOLO_IMGSZ, 1280)
        self.assertTrue(BYTETRACK_CONFIG.is_file())
        self.assertEqual(
            YAML.load(BYTETRACK_CONFIG),
            {
                "tracker_type": "bytetrack",
                "track_high_thresh": 0.18,
                "track_low_thresh": 0.1,
                "new_track_thresh": 0.28,
                "track_buffer": 60,
                "match_thresh": 0.88,
                "fuse_score": True,
            },
        )

    @unittest.skipUnless(OFFICIAL_CHECKPOINT.is_file(), "download the official checkpoint with `uv run stgnf prepare`")
    def test_official_checkpoint_loads_strictly_for_local_inference(self) -> None:
        model = _load_checkpoint(OFFICIAL_CHECKPOINT, "cpu")
        self.assertFalse(model.training)
        self.assertGreater(sum(parameter.numel() for parameter in model.parameters()), 0)

    def test_official_flow_round_trip_after_actnorm_initialization(self) -> None:
        device = "cuda:0" if torch.cuda.is_available() else "cpu"
        model = STG_NF(
            pose_shape=(2, 24, 18),
            hidden_channels=0,
            K=8,
            L=1,
            R=3.0,
            actnorm_scale=1.0,
            flow_permutation="permute",
            flow_coupling="affine",
            LU_decomposed=True,
            learn_top=False,
            edge_importance=False,
            temporal_kernel_size=None,
            strategy="uniform",
            max_hops=8,
            device=device,
        ).to(device)
        inputs = torch.randn(2, 2, 24, 18, device=device)
        model.train()
        with torch.no_grad():
            model.flow(inputs)
        model.eval()
        with torch.no_grad():
            latent, _ = model.flow(inputs)
            reconstructed = model.flow(latent, reverse=True)
        self.assertTrue(torch.allclose(inputs, reconstructed, atol=1e-4, rtol=1e-4))


if __name__ == "__main__":
    unittest.main()
