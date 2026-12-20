"""
Indian Sign Language (ISL) gesture classifier structure and inference module.

Supports loading a verified trained artifact (`isl_gesture_model.pkl`) and its
companion metadata (`isl_gesture_metadata.json`), running real 126-feature
inference when present, and safely falling back to `is_trained = False` without
fabricating predictions when no trained model exists.
"""

import json
import math
import pickle
from pathlib import Path

import numpy as np


# Initial target vocabulary planned for ISL dataset training.
# Not used for fake predictions; serves only as planned label documentation.
PLANNED_ISL_VOCABULARY = [
    "Hello",
    "Thank You",
    "Please",
    "Yes",
    "No",
    "Help",
    "Sorry",
    "Water",
]

FEATURES_PER_HAND = 63
MAX_HANDS = 2
TOTAL_FEATURE_COUNT = MAX_HANDS * FEATURES_PER_HAND  # 126

DEFAULT_ISL_MODEL_PATH = (
    Path(__file__).resolve().parent / "trained_models" / "isl_gesture_model.pkl"
)
DEFAULT_ISL_METADATA_PATH = (
    Path(__file__).resolve().parent / "trained_models" / "isl_gesture_metadata.json"
)


class ISLSignClassifier:
    """
    Classifier wrapper for Indian Sign Language (ISL) landmark-based recognition.

    When a valid trained model artifact exists at `model_path`, this class loads it
    and runs 126-feature static pose inference. Otherwise, `is_trained` stays False
    and no gesture labels are fabricated.
    """

    def __init__(self, model_path=None, metadata_path=None, confidence_threshold=0.55):
        """Initialize the classifier and safely inspect any trained ISL model on disk."""
        self.model_path = Path(model_path) if model_path else DEFAULT_ISL_MODEL_PATH
        if metadata_path:
            self.metadata_path = Path(metadata_path)
        elif model_path:
            self.metadata_path = self.model_path.with_name("isl_gesture_metadata.json")
        else:
            self.metadata_path = DEFAULT_ISL_METADATA_PATH

        self.confidence_threshold = float(confidence_threshold)
        self.model = None
        self.metadata = None
        self.labels = []
        self.is_trained = False
        self._load_trained_model()

    def _load_trained_model(self):
        """Load a validated trained ISL model and companion metadata if present."""
        self.is_trained = False
        self.model = None
        self.metadata = None
        self.labels = []

        if not self.model_path.is_file():
            return

        required_keys = {
            "format_version",
            "feature_count",
            "labels",
            "scaler_mean",
            "scaler_std",
            "w1",
            "b1",
            "w2",
            "b2",
        }

        try:
            with self.model_path.open("rb") as fh:
                payload = pickle.load(fh)

            if not isinstance(payload, dict) or not required_keys.issubset(payload.keys()):
                return
            if payload.get("format_version") != 1:
                return
            if payload.get("feature_count") != TOTAL_FEATURE_COUNT:
                return

            labels = payload.get("labels")
            if not isinstance(labels, list) or len(labels) < 2:
                return

            mean = np.asarray(payload["scaler_mean"], dtype=np.float64)
            std = np.asarray(payload["scaler_std"], dtype=np.float64)
            w1 = np.asarray(payload["w1"], dtype=np.float64)
            b1 = np.asarray(payload["b1"], dtype=np.float64)
            w2 = np.asarray(payload["w2"], dtype=np.float64)
            b2 = np.asarray(payload["b2"], dtype=np.float64)

            if mean.shape != (TOTAL_FEATURE_COUNT,) or std.shape != (TOTAL_FEATURE_COUNT,):
                return
            if w1.shape[0] != TOTAL_FEATURE_COUNT or w2.shape[1] != len(labels):
                return
            if b1.shape[1] != w1.shape[1] or b2.shape[1] != len(labels):
                return

            self.model = payload
            self.labels = list(labels)
            self.is_trained = True

            if self.metadata_path.is_file():
                meta = json.loads(self.metadata_path.read_text(encoding="utf-8"))
                if isinstance(meta, dict):
                    self.metadata = meta
        except (OSError, ValueError, TypeError, KeyError, pickle.PickleError, EOFError):
            self.is_trained = False
            self.model = None
            self.metadata = None
            self.labels = []

    def reload(self):
        """Reload model artifacts from disk."""
        self._load_trained_model()
        return self.is_trained

    @staticmethod
    def extract_landmark_features(landmarks):
        """
        Convert 21 hand landmarks into a wrist-normalized 63-value feature vector.

        Translating coordinates relative to landmark 0 (WRIST) and scaling by the
        maximum hand span makes features invariant to camera distance and position.
        """
        if not landmarks or len(landmarks) != 21:
            return []

        wrist_x = float(landmarks[0]["x"])
        wrist_y = float(landmarks[0]["y"])
        wrist_z = float(landmarks[0]["z"])

        relative_coords = []
        max_abs = 0.0

        for point in landmarks:
            rx = float(point["x"]) - wrist_x
            ry = float(point["y"]) - wrist_y
            rz = float(point["z"]) - wrist_z
            if not (math.isfinite(rx) and math.isfinite(ry) and math.isfinite(rz)):
                raise ValueError("Non-finite landmark coordinate detected.")
            relative_coords.extend([rx, ry, rz])
            max_abs = max(max_abs, abs(rx), abs(ry), abs(rz))

        scale = max_abs if max_abs > 1e-6 else 1.0
        return [round(value / scale, 6) for value in relative_coords]

    @classmethod
    def extract_two_hand_landmark_vector(cls, hands):
        """
        Extract a standardized 126-value feature vector from 1 or 2 detected hands.

        Matches the exact preprocessing pipeline used during dataset collection and
        model training: Hand 1 occupies indices 0..62; Hand 2 occupies 63..125
        (zero-padded when 1 hand is present).
        Returns (features_126, hand_count, handedness_str).
        """
        if not hands or not isinstance(hands, list):
            raise ValueError("No hand detected in frame. Keep at least one hand clearly visible.")

        selected_hands = hands[:MAX_HANDS]
        feature_vector = []
        handedness_parts = []

        for hand in selected_hands:
            if not isinstance(hand, dict):
                raise ValueError("Invalid hand structure received.")
            landmarks = hand.get("landmarks")
            if not isinstance(landmarks, list) or len(landmarks) != 21:
                raise ValueError("Each detected hand must contain exactly 21 landmarks.")
            for lm in landmarks:
                if not isinstance(lm, dict):
                    raise ValueError("Each landmark must be an object with x, y, z coordinates.")
                for axis in ("x", "y", "z"):
                    if not math.isfinite(float(lm[axis])):
                        raise ValueError(
                            f"Non-finite landmark coordinate detected for axis '{axis}'."
                        )

            normalized_63 = cls.extract_landmark_features(landmarks)
            if len(normalized_63) != FEATURES_PER_HAND:
                raise ValueError("Failed to normalize 63 landmark features for detected hand.")
            if all(abs(val) < 1e-6 for val in normalized_63):
                raise ValueError("Degenerate zero-span hand landmarks rejected.")

            feature_vector.extend(normalized_63)
            handedness_parts.append(str(hand.get("handedness") or "Unknown").strip() or "Unknown")

        if len(selected_hands) == 1:
            feature_vector.extend([0.0] * FEATURES_PER_HAND)

        if len(feature_vector) != TOTAL_FEATURE_COUNT:
            raise ValueError("Feature vector size mismatch; expected 126 coordinates.")

        return feature_vector, len(selected_hands), "+".join(handedness_parts)

    def _predict_probabilities(self, features_126):
        """Run forward pass through loaded pure-NumPy MLP weights."""
        x = np.asarray(features_126, dtype=np.float64).reshape(1, -1)
        mean = np.asarray(self.model["scaler_mean"], dtype=np.float64)
        std = np.asarray(self.model["scaler_std"], dtype=np.float64)
        x_norm = (x - mean) / std

        w1 = np.asarray(self.model["w1"], dtype=np.float64)
        b1 = np.asarray(self.model["b1"], dtype=np.float64)
        w2 = np.asarray(self.model["w2"], dtype=np.float64)
        b2 = np.asarray(self.model["b2"], dtype=np.float64)

        hidden = np.maximum(0.0, x_norm @ w1 + b1)
        logits = hidden @ w2 + b2
        shifted = logits - np.max(logits, axis=1, keepdims=True)
        exp_scores = np.exp(shifted)
        probs = exp_scores / np.sum(exp_scores, axis=1, keepdims=True)
        return probs[0]

    def get_model_status(self):
        """Return safe status metadata describing trained model availability and metrics."""
        metrics = None
        if isinstance(self.metadata, dict):
            metrics = {
                "trained_at": self.metadata.get("trained_at"),
                "total_samples": self.metadata.get("total_samples"),
                "train_samples": self.metadata.get("train_samples"),
                "test_samples": self.metadata.get("test_samples"),
                "train_accuracy": self.metadata.get("train_accuracy"),
                "test_accuracy": self.metadata.get("test_accuracy"),
                "per_class_test_accuracy": self.metadata.get("per_class_test_accuracy"),
                "session_leakage_free": self.metadata.get("session_leakage_free"),
            }

        return {
            "model_trained": self.is_trained,
            "model_file_exists": self.model_path.is_file(),
            "metadata_file_exists": self.metadata_path.is_file(),
            "model_file": self.model_path.name,
            "class_labels": list(self.labels),
            "feature_count": TOTAL_FEATURE_COUNT,
            "confidence_threshold": self.confidence_threshold,
            "metrics": metrics,
            "disclaimer": (
                "Static 126-landmark gesture classifier only; does not perform full "
                "Indian Sign Language sentence translation."
            ),
        }

    def classify(self, hands):
        """
        Classify detected hand landmarks into a trained static ISL gesture if a valid
        model exists on disk. Never fabricates labels when untrained or invalid.
        """
        hands_count = len(hands) if hands else 0

        if hands_count == 0:
            return {
                "model_trained": self.is_trained,
                "recognized_gesture": None,
                "confidence": None,
                "status_message": "No hand detected. Show your hand clearly in front of the camera.",
                "planned_vocabulary": self.labels if self.is_trained else PLANNED_ISL_VOCABULARY,
            }

        if not self.is_trained or self.model is None:
            return {
                "model_trained": False,
                "recognized_gesture": None,
                "confidence": None,
                "status_message": "Hand detected – gesture recognition model not trained yet.",
                "planned_vocabulary": PLANNED_ISL_VOCABULARY,
            }

        try:
            features_126, _, _ = self.extract_two_hand_landmark_vector(hands)
        except ValueError as exc:
            return {
                "model_trained": True,
                "recognized_gesture": None,
                "confidence": None,
                "status_message": str(exc),
                "planned_vocabulary": self.labels,
            }

        probs = self._predict_probabilities(features_126)
        best_idx = int(np.argmax(probs))
        confidence = round(float(probs[best_idx]), 4)
        predicted_label = self.labels[best_idx]

        if confidence < self.confidence_threshold:
            return {
                "model_trained": True,
                "recognized_gesture": None,
                "confidence": confidence,
                "status_message": "Hand detected – hold a trained static ISL gesture steadily.",
                "planned_vocabulary": self.labels,
            }

        return {
            "model_trained": True,
            "recognized_gesture": predicted_label,
            "confidence": confidence,
            "status_message": (
                f"Static ISL gesture recognized: {predicted_label} "
                f"(confidence {confidence * 100:.1f}%)"
            ),
            "planned_vocabulary": self.labels,
        }
