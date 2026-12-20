"""Unit and Flask API integration tests for Phase 6B ISL Landmark Dataset Collector."""

import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from ai import dataset_collector  # noqa: E402
from backend.app import create_app  # noqa: E402


def _make_sample_landmarks(offset=0.0, scale=0.25):
    """Build 21 valid non-degenerate normalized MediaPipe-shaped landmarks."""
    points = []
    for i in range(21):
        points.append(
            {
                "id": i,
                "name": f"LM_{i}",
                "x": round(0.3 + offset + (i % 5) * 0.04 * scale, 5),
                "y": round(0.7 - (i // 5) * 0.06 * scale, 5),
                "z": round(-0.02 * (i % 3), 5),
            }
        )
    return points


class DatasetCollectorUnitTests(unittest.TestCase):
    """Validate 126-feature extraction, ISL label checks, deduplication, and CSV persistence."""

    def test_01_verified_vocabulary_loaded_from_attribution(self):
        vocab = dataset_collector.load_verified_isl_vocabulary()
        self.assertGreaterEqual(len(vocab), 50)
        label, source = dataset_collector.validate_gesture_label("thank you")
        self.assertEqual(label, "Thank You")
        self.assertTrue(bool(source))

    def test_02_reject_unverified_and_empty_labels(self):
        with self.assertRaises(ValueError):
            dataset_collector.validate_gesture_label("")
        with self.assertRaises(ValueError):
            dataset_collector.validate_gesture_label("RandomUnverifiedSign123")

    def test_03_extract_126_features_one_and_two_hands(self):
        one_hand = [{"handedness": "Right", "landmarks": _make_sample_landmarks(offset=0.0)}]
        feats1, count1, handed1 = dataset_collector.extract_two_hand_features(one_hand)
        self.assertEqual(len(feats1), 126)
        self.assertEqual(count1, 1)
        self.assertEqual(handed1, "Right")
        self.assertTrue(all(val == 0.0 for val in feats1[63:]))

        two_hands = [
            {"handedness": "Left", "landmarks": _make_sample_landmarks(offset=0.0)},
            {"handedness": "Right", "landmarks": _make_sample_landmarks(offset=0.2, scale=0.4)},
        ]
        feats2, count2, handed2 = dataset_collector.extract_two_hand_features(two_hands)
        self.assertEqual(len(feats2), 126)
        self.assertEqual(count2, 2)
        self.assertEqual(handed2, "Left+Right")
        self.assertTrue(any(abs(val) > 0.01 for val in feats2[63:]))

    def test_04_reject_invalid_and_empty_hands(self):
        with self.assertRaises(ValueError):
            dataset_collector.extract_two_hand_features([])
        with self.assertRaises(ValueError):
            dataset_collector.extract_two_hand_features(
                [{"handedness": "Left", "landmarks": _make_sample_landmarks()[:10]}]
            )
        zero_landmarks = [{"x": 0.5, "y": 0.5, "z": 0.0} for _ in range(21)]
        with self.assertRaises(ValueError):
            dataset_collector.extract_two_hand_features(
                [{"handedness": "Left", "landmarks": zero_landmarks}]
            )

    def test_05_save_deduplicate_load_and_summary(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            csv_path = Path(tmpdir) / "isl_landmarks.csv"
            hands_pose1 = [{"handedness": "Right", "landmarks": _make_sample_landmarks(scale=0.25)}]
            hands_pose2 = [
                {
                    "handedness": "Right",
                    "landmarks": [
                        {
                            "id": i,
                            "name": f"LM_{i}",
                            "x": 0.3 + ((i * 2) % 7) * 0.03,
                            "y": 0.7 - (i % 4) * 0.08,
                            "z": -0.01 * i,
                        }
                        for i in range(21)
                    ],
                }
            ]

            res1 = dataset_collector.save_landmark_sample(
                hands_pose1, "hello", session_id="sess_a", dataset_file=csv_path
            )
            self.assertEqual(res1["gesture_label"], "Hello")
            self.assertEqual(res1["label_count"], 1)

            # Duplicate pose in same gesture + session must be rejected
            with self.assertRaises(ValueError):
                dataset_collector.save_landmark_sample(
                    hands_pose1, "hello", session_id="sess_a", dataset_file=csv_path
                )

            # Distinct pose in same session succeeds
            res2 = dataset_collector.save_landmark_sample(
                hands_pose2, "hello", session_id="sess_a", dataset_file=csv_path
            )
            self.assertEqual(res2["label_count"], 2)

            # Same pose in a different recording session succeeds
            res3 = dataset_collector.save_landmark_sample(
                hands_pose1, "hello", session_id="sess_b", dataset_file=csv_path
            )
            self.assertEqual(res3["total_samples"], 3)

            loaded = dataset_collector.load_dataset_samples(dataset_file=csv_path)
            self.assertEqual(len(loaded), 3)
            summary = dataset_collector.get_dataset_summary(dataset_file=csv_path)
            self.assertEqual(summary["total_samples"], 3)
            self.assertEqual(summary["sessions_count"], 2)
            self.assertEqual(summary["counts_by_label"], {"Hello": 3})


class DatasetCollectorApiTests(unittest.TestCase):
    """Test Flask /api/sign/dataset/* routes using isolated temp storage."""

    def setUp(self):
        self.app = create_app()
        self.client = self.app.test_client()

    def test_06_api_summary_collect_export_and_regressions(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            temp_csv = Path(tmpdir) / "isl_landmarks.csv"

            with patch.object(dataset_collector, "DEFAULT_DATASET_FILE", temp_csv), patch(
                "backend.controllers.sign_controller.DEFAULT_DATASET_FILE", temp_csv
            ):
                # Summary endpoint works even when CSV does not exist yet
                resp = self.client.get("/api/sign/dataset/summary")
                self.assertEqual(resp.status_code, 200)
                data = resp.get_json()
                self.assertTrue(data["success"])
                self.assertEqual(data["feature_count"], 126)
                self.assertGreaterEqual(len(data["verified_labels"]), 50)

                # Reject missing payload
                bad_empty = self.client.post("/api/sign/dataset/collect", json={})
                self.assertEqual(bad_empty.status_code, 400)

                # Reject unverified label
                bad_label = self.client.post(
                    "/api/sign/dataset/collect",
                    json={
                        "gesture_label": "InvalidFakeLabel",
                        "hands": [{"handedness": "Right", "landmarks": _make_sample_landmarks()}],
                    },
                )
                self.assertEqual(bad_label.status_code, 400)

                # Valid collection via API (writes strictly to temp_csv)
                ok_resp = self.client.post(
                    "/api/sign/dataset/collect",
                    json={
                        "gesture_label": "water",
                        "session_id": "test_sess",
                        "hands": [{"handedness": "Right", "landmarks": _make_sample_landmarks()}],
                    },
                )
                self.assertEqual(ok_resp.status_code, 201)
                ok_data = ok_resp.get_json()
                self.assertTrue(ok_data["success"])
                self.assertEqual(ok_data["gesture_label"], "Water")
                self.assertEqual(ok_data["total_samples"], 1)

                # Export CSV returns 200 text/csv containing saved Water row
                exp_resp = self.client.get("/api/sign/dataset/export")
                self.assertEqual(exp_resp.status_code, 200)
                csv_text = exp_resp.get_data(as_text=True)
                self.assertIn("sample_id,gesture_label,isl_reference", csv_text)
                self.assertIn("Water", csv_text)

    def test_07_existing_sign_endpoints_unaffected(self):
        health = self.client.get("/api/sign/health")
        self.assertEqual(health.status_code, 200)
        health_json = health.get_json()
        self.assertTrue(health_json["success"])
        self.assertFalse(health_json["gesture_model_trained"])

        missing_img = self.client.post("/api/sign/detect-landmarks", json={})
        self.assertEqual(missing_img.status_code, 400)

    def test_08_dataset_quality_validation_and_api(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            temp_csv = Path(tmpdir) / "isl_landmarks.csv"

            # Empty/non-existent CSV -> not ready
            empty_report = dataset_collector.validate_dataset_quality(dataset_file=temp_csv)
            self.assertFalse(empty_report["dataset_exists"])
            self.assertFalse(empty_report["ready_for_training"])

            # Create balanced multi-session valid rows for C and L (min_samples=2, min_sessions=2 for test)
            for idx in range(2):
                hands_c = [{"handedness": "Right", "landmarks": _make_sample_landmarks(scale=0.2 + idx * 0.1)}]
                hands_l = [{"handedness": "Left", "landmarks": _make_sample_landmarks(offset=0.1, scale=0.35 + idx * 0.1)}]
                dataset_collector.save_landmark_sample(hands_c, "C", session_id=f"s{idx}", dataset_file=temp_csv)
                dataset_collector.save_landmark_sample(hands_l, "L", session_id=f"s{idx}", dataset_file=temp_csv)

            ready_report = dataset_collector.validate_dataset_quality(
                dataset_file=temp_csv, min_samples_per_class=2, min_sessions_per_class=2
            )
            self.assertTrue(ready_report["ready_for_training"])
            self.assertTrue(ready_report["class_balance"]["balanced"])
            self.assertEqual(ready_report["missing_landmarks"]["corrupt_row_count"], 0)
            self.assertEqual(ready_report["recording_sessions"]["sessions_per_label"], {"C": 2, "L": 2})

            # Append a corrupt row with missing landmarks and verify detection
            with temp_csv.open("a", encoding="utf-8") as fh:
                fh.write("bad_id,C,ref,1,Right,s9,2026-01-01T00:00:00Z,bad_float\n")

            corrupt_report = dataset_collector.validate_dataset_quality(
                dataset_file=temp_csv, min_samples_per_class=2, min_sessions_per_class=2
            )
            self.assertFalse(corrupt_report["ready_for_training"])
            self.assertEqual(corrupt_report["missing_landmarks"]["corrupt_row_count"], 1)

            with patch.object(dataset_collector, "DEFAULT_DATASET_FILE", temp_csv):
                api_val = self.client.get("/api/sign/dataset/validate")
                self.assertEqual(api_val.status_code, 200)
                self.assertIn("missing_landmarks", api_val.get_json())
                self.assertIn("class_balance", api_val.get_json())

    def test_09_persisted_flag_126_features_and_cache_headers(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            temp_csv = Path(tmpdir) / "isl_landmarks.csv"
            with patch.object(dataset_collector, "DEFAULT_DATASET_FILE", temp_csv), patch(
                "backend.controllers.sign_controller.DEFAULT_DATASET_FILE", temp_csv
            ):
                collect_resp = self.client.post(
                    "/api/sign/dataset/collect",
                    json={
                        "gesture_label": "C",
                        "session_id": "persist_sess",
                        "hands": [{"handedness": "Right", "landmarks": _make_sample_landmarks()}],
                    },
                )
                self.assertEqual(collect_resp.status_code, 201)
                cdata = collect_resp.get_json()
                self.assertTrue(cdata["persisted"])
                self.assertEqual(cdata["feature_count"], 126)
                self.assertTrue(temp_csv.is_file())

                lines = temp_csv.read_text(encoding="utf-8").splitlines()
                self.assertEqual(len(lines), 2)
                self.assertEqual(len(lines[1].split(",")), 133)

                summary_resp = self.client.get("/api/sign/dataset/summary")
                self.assertEqual(summary_resp.status_code, 200)
                self.assertIn("no-store", summary_resp.headers.get("Cache-Control", ""))
                self.assertEqual(summary_resp.get_json()["total_samples"], 1)

                val_resp = self.client.get("/api/sign/dataset/validate")
                self.assertEqual(val_resp.status_code, 200)
                self.assertIn("no-store", val_resp.headers.get("Cache-Control", ""))


if __name__ == "__main__":
    unittest.main()
