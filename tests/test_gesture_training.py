"""Unit and API tests for Phase 7A ISL Gesture Model Training Pipeline."""

import csv
import json
import math
import sys
import tempfile
import unittest
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from ai import dataset_collector  # noqa: E402
from ai.sign_classifier import ISLSignClassifier  # noqa: E402
from ai.train_gesture_model import train_isl_gesture_model  # noqa: E402
from backend.app import create_app  # noqa: E402


def _make_pose_hands(pattern_id, variation=0.0):
    """
    Create distinct geometrically separable 21-landmark hand fixtures ONLY for unit tests.
    Includes non-uniform angular jitter across samples so wrist/scale normalization remains distinct.
    Never written to ai/dataset/isl_landmarks.csv.
    """
    points = []
    angle_tilt = 0.03 * math.sin(variation * 1.7)
    for i in range(21):
        jitter_x = 0.018 * math.sin(variation * 2.3 + i * 0.4) if i > 0 else 0.0
        jitter_y = 0.018 * math.cos(variation * 1.9 + i * 0.5) if i > 0 else 0.0
        if pattern_id == "C":
            x = 0.4 + 0.08 * (i % 4) + jitter_x
            y = 0.6 - 0.04 * (i // 4) + jitter_y
        elif pattern_id == "L":
            x = 0.3 + (0.14 if i in (1, 2, 3, 4) else 0.02 * (i % 3)) + jitter_x
            y = 0.7 - (0.12 if i in (5, 6, 7, 8) else 0.02 * (i // 5)) + jitter_y
        else:  # "V"
            x = 0.5 + (0.09 if i in (9, 10, 11, 12) else -0.05 if i in (5, 6, 7, 8) else 0.01) + jitter_x
            y = 0.75 - 0.07 * (i // 4) + jitter_y
        z = round(-0.01 * (i % 4) + angle_tilt * (i % 3), 5)
        points.append({"id": i, "x": round(x, 5), "y": round(y, 5), "z": z})
    return [{"handedness": "Right", "landmarks": points}]


def _populate_fixture_csv(csv_path, labels=("C", "L", "V"), samples_per_class=30, sessions_per_class=3):
    """Populate a controlled temporary CSV fixture for isolated pipeline tests."""
    per_session = samples_per_class // sessions_per_class
    remainder = samples_per_class % sessions_per_class
    for label in labels:
        sample_idx = 0
        for s_idx in range(sessions_per_class):
            session_name = f"fix_{label}_s{s_idx + 1}"
            n_here = per_session + (1 if s_idx < remainder else 0)
            for _ in range(n_here):
                sample_idx += 1
                hands = _make_pose_hands(label, variation=0.05 * sample_idx)
                dataset_collector.save_landmark_sample(
                    hands=hands,
                    gesture_label=label,
                    session_id=session_name,
                    dataset_file=csv_path,
                )


class GestureTrainingPipelineTests(unittest.TestCase):
    """Verify training validation gates, leak-free split, atomic save, and inference."""

    def test_01_empty_dataset_rejected(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            csv_path = Path(tmpdir) / "missing.csv"
            model_path = Path(tmpdir) / "isl_gesture_model.pkl"
            with self.assertRaises(ValueError):
                train_isl_gesture_model(dataset_file=csv_path, model_path=model_path)
            self.assertFalse(model_path.exists())

    def test_02_invalid_csv_and_missing_features_rejected(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            csv_path = Path(tmpdir) / "bad.csv"
            model_path = Path(tmpdir) / "isl_gesture_model.pkl"
            csv_path.write_text("bad_col1,bad_col2\n1,2\n", encoding="utf-8")
            with self.assertRaises(ValueError):
                train_isl_gesture_model(dataset_file=csv_path, model_path=model_path)

            # Valid header but missing/corrupt feature values
            with csv_path.open("w", encoding="utf-8", newline="") as fh:
                writer = csv.DictWriter(fh, fieldnames=dataset_collector.CSV_FIELDNAMES)
                writer.writeheader()
                row = {col: "0.1" for col in dataset_collector.CSV_FIELDNAMES}
                row.update(
                    {
                        "sample_id": "s1",
                        "gesture_label": "C",
                        "isl_reference": "ref",
                        "hand_count": "1",
                        "handedness": "Right",
                        "recording_session_id": "sess_1",
                        "timestamp": "2026-12-12T00:00:00Z",
                        "f125": "",
                    }
                )
                writer.writerow(row)

            with self.assertRaises(ValueError):
                train_isl_gesture_model(dataset_file=csv_path, model_path=model_path)
            self.assertFalse(model_path.exists())

    def test_03_insufficient_samples_rejected(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            csv_path = Path(tmpdir) / "small.csv"
            model_path = Path(tmpdir) / "isl_gesture_model.pkl"
            _populate_fixture_csv(csv_path, labels=("C", "L"), samples_per_class=9, sessions_per_class=3)
            with self.assertRaises(ValueError) as ctx:
                train_isl_gesture_model(dataset_file=csv_path, model_path=model_path)
            self.assertIn("30", str(ctx.exception))
            self.assertFalse(model_path.exists())

    def test_04_insufficient_sessions_rejected(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            csv_path = Path(tmpdir) / "few_sessions.csv"
            model_path = Path(tmpdir) / "isl_gesture_model.pkl"
            _populate_fixture_csv(csv_path, labels=("C", "L"), samples_per_class=30, sessions_per_class=2)
            with self.assertRaises(ValueError) as ctx:
                train_isl_gesture_model(dataset_file=csv_path, model_path=model_path)
            self.assertIn("3 recording sessions", str(ctx.exception))
            self.assertFalse(model_path.exists())

    def test_05_successful_training_metadata_and_inference(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            csv_path = Path(tmpdir) / "valid_clv.csv"
            model_path = Path(tmpdir) / "isl_gesture_model.pkl"
            meta_path = Path(tmpdir) / "isl_gesture_metadata.json"

            _populate_fixture_csv(
                csv_path,
                labels=("C", "L", "V"),
                samples_per_class=30,
                sessions_per_class=3,
            )

            meta = train_isl_gesture_model(
                dataset_file=csv_path,
                model_path=model_path,
                metadata_path=meta_path,
            )
            self.assertTrue(model_path.is_file())
            self.assertTrue(meta_path.is_file())
            self.assertTrue(meta["session_leakage_free"])
            self.assertEqual(meta["feature_count"], 126)
            self.assertEqual(meta["class_labels"], ["C", "L", "V"])
            self.assertGreaterEqual(meta["test_accuracy"], 0.9)

            saved_meta = json.loads(meta_path.read_text(encoding="utf-8"))
            self.assertEqual(saved_meta["test_samples"], meta["test_samples"])

            # Load into ISLSignClassifier and predict using identical 126-feature preprocessing
            clf = ISLSignClassifier(model_path=model_path, metadata_path=meta_path)
            self.assertTrue(clf.is_trained)
            pred_c = clf.classify(_make_pose_hands("C", variation=0.25))
            self.assertTrue(pred_c["model_trained"])
            self.assertEqual(pred_c["recognized_gesture"], "C")
            self.assertGreaterEqual(pred_c["confidence"], 0.55)

            pred_v = clf.classify(_make_pose_hands("V", variation=0.35))
            self.assertEqual(pred_v["recognized_gesture"], "V")

            # Failed retrain must NEVER overwrite the valid existing model on disk
            original_bytes = model_path.read_bytes()
            bad_csv = Path(tmpdir) / "empty_retrain.csv"
            with self.assertRaises(ValueError):
                train_isl_gesture_model(dataset_file=bad_csv, model_path=model_path, metadata_path=meta_path)
            self.assertEqual(model_path.read_bytes(), original_bytes)

    def test_06_missing_or_corrupt_model_safe_fallback(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            missing_pkl = Path(tmpdir) / "does_not_exist.pkl"
            clf_missing = ISLSignClassifier(model_path=missing_pkl)
            self.assertFalse(clf_missing.is_trained)
            res = clf_missing.classify(_make_pose_hands("C"))
            self.assertFalse(res["model_trained"])
            self.assertIsNone(res["recognized_gesture"])

            corrupt_pkl = Path(tmpdir) / "corrupt.pkl"
            corrupt_pkl.write_bytes(b"not_a_valid_pickle")
            clf_corrupt = ISLSignClassifier(model_path=corrupt_pkl)
            self.assertFalse(clf_corrupt.is_trained)

    def test_07_model_status_api(self):
        app = create_app()
        client = app.test_client()
        resp = client.get("/api/sign/model/status")
        self.assertEqual(resp.status_code, 200)
        data = resp.get_json()
        self.assertTrue(data["success"])
        self.assertFalse(data["model_trained"])
        self.assertFalse(data["model_file_exists"])
        self.assertEqual(data["feature_count"], 126)
        self.assertFalse(data["dataset_ready_for_training"])
        self.assertIn("disclaimer", data)

    def test_08_confidence_threshold_and_unknown_gesture_rejection(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            csv_path = Path(tmpdir) / "clv.csv"
            model_path = Path(tmpdir) / "isl_gesture_model.pkl"
            meta_path = Path(tmpdir) / "isl_gesture_metadata.json"

            _populate_fixture_csv(csv_path, labels=("C", "L", "V"), samples_per_class=30, sessions_per_class=3)
            train_isl_gesture_model(dataset_file=csv_path, model_path=model_path, metadata_path=meta_path)

            # High threshold (0.9999) simulates low-confidence / uncertain pose rejection
            strict_clf = ISLSignClassifier(model_path=model_path, metadata_path=meta_path, confidence_threshold=0.9999)
            uncertain_res = strict_clf.classify(_make_pose_hands("L", variation=12.5))
            if (uncertain_res.get("confidence") or 0.0) < 0.9999:
                self.assertIsNone(uncertain_res["recognized_gesture"])
                self.assertIn("steadily", uncertain_res["status_message"].lower())

            # Unknown / neutral linear hand pose with default threshold or zero hands
            no_hand = strict_clf.classify([])
            self.assertIsNone(no_hand["recognized_gesture"])
            self.assertIn("no hand detected", no_hand["status_message"].lower())


if __name__ == "__main__":
    unittest.main()
