"""
Hand landmark detection and tracking module for SignConnect AI.

Uses MediaPipe HandLandmarker (Tasks API) and OpenCV to detect up to two hands
and extract 21 normalized 3D landmarks per hand from image frames.

Note:
    Hand landmark detection extracts geometric hand key points only.
    It does NOT perform full Indian Sign Language (ISL) translation by itself.
"""

import base64
import binascii
import os
import time
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision as mp_vision


# Standard MediaPipe hand landmark names (indices 0 to 20)
HAND_LANDMARK_NAMES = [
    "WRIST",
    "THUMB_CMC",
    "THUMB_MCP",
    "THUMB_IP",
    "THUMB_TIP",
    "INDEX_FINGER_MCP",
    "INDEX_FINGER_PIP",
    "INDEX_FINGER_DIP",
    "INDEX_FINGER_TIP",
    "MIDDLE_FINGER_MCP",
    "MIDDLE_FINGER_PIP",
    "MIDDLE_FINGER_DIP",
    "MIDDLE_FINGER_TIP",
    "RING_FINGER_MCP",
    "RING_FINGER_PIP",
    "RING_FINGER_DIP",
    "RING_FINGER_TIP",
    "PINKY_MCP",
    "PINKY_PIP",
    "PINKY_DIP",
    "PINKY_TIP",
]

DEFAULT_MODEL_PATH = (
    Path(__file__).resolve().parent / "trained_models" / "hand_landmarker.task"
)


class HandTracker:
    """Detects up to two hands and extracts 21 landmarks per hand."""

    def __init__(
        self,
        model_path=None,
        max_num_hands=2,
        min_detection_confidence=0.5,
        min_presence_confidence=0.5,
        min_tracking_confidence=0.5,
        max_frame_width=640,
    ):
        """Initialize the MediaPipe HandLandmarker detector."""
        self.model_path = Path(model_path) if model_path else DEFAULT_MODEL_PATH
        self.max_num_hands = max_num_hands
        self.max_frame_width = max_frame_width

        if not self.model_path.is_file():
            raise FileNotFoundError(
                f"MediaPipe hand landmarker model not found at: {self.model_path}. "
                "Place 'hand_landmarker.task' inside ai/trained_models/."
            )

        # Configure MediaPipe HandLandmarker for single-frame image processing
        base_options = mp_python.BaseOptions(model_asset_path=str(self.model_path))
        options = mp_vision.HandLandmarkerOptions(
            base_options=base_options,
            running_mode=mp_vision.RunningMode.IMAGE,
            num_hands=self.max_num_hands,
            min_hand_detection_confidence=min_detection_confidence,
            min_hand_presence_confidence=min_presence_confidence,
            min_tracking_confidence=min_tracking_confidence,
        )
        self._landmarker = mp_vision.HandLandmarker.create_from_options(options)

    def decode_base64_image(self, image_data):
        """Decode a base64 image string (with or without data URI prefix) to BGR."""
        if not image_data or not isinstance(image_data, str):
            raise ValueError("Image payload must be a non-empty base64 string.")

        # Strip optional 'data:image/jpeg;base64,' header
        encoded = image_data.split(",", 1)[1] if "," in image_data else image_data

        try:
            image_bytes = base64.b64decode(encoded, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError("Invalid base64 image data.") from exc

        np_buffer = np.frombuffer(image_bytes, dtype=np.uint8)
        frame = cv2.imdecode(np_buffer, cv2.IMREAD_COLOR)
        if frame is None or frame.size == 0:
            raise ValueError("Could not decode image bytes into a valid frame.")

        return frame

    def decode_image_bytes(self, raw_bytes):
        """Decode raw uploaded image bytes (e.g., JPEG/PNG) into an OpenCV BGR frame."""
        if not raw_bytes:
            raise ValueError("Empty image file received.")

        np_buffer = np.frombuffer(raw_bytes, dtype=np.uint8)
        frame = cv2.imdecode(np_buffer, cv2.IMREAD_COLOR)
        if frame is None or frame.size == 0:
            raise ValueError("Uploaded file could not be decoded as an image.")

        return frame

    def _prepare_frame(self, bgr_frame):
        """Resize oversized frames to stay fast on CPU (e.g., Intel i3 laptops)."""
        height, width = bgr_frame.shape[:2]
        if width > self.max_frame_width:
            scale = self.max_frame_width / float(width)
            new_size = (self.max_frame_width, max(1, int(height * scale)))
            bgr_frame = cv2.resize(bgr_frame, new_size, interpolation=cv2.INTER_AREA)
            height, width = bgr_frame.shape[:2]

        rgb_frame = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2RGB)
        return rgb_frame, width, height

    def detect_landmarks(self, bgr_frame):
        """
        Run MediaPipe hand landmark detection on an OpenCV BGR image.

        Returns a dictionary containing hand count, handedness, and 21 normalized
        (x, y, z) landmarks per detected hand.
        """
        if bgr_frame is None or not isinstance(bgr_frame, np.ndarray):
            raise ValueError("Input frame must be a valid numpy image array.")

        start_time = time.perf_counter()
        rgb_frame, width, height = self._prepare_frame(bgr_frame)

        mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)
        result = self._landmarker.detect(mp_image)

        hands_output = []
        hand_landmarks_list = result.hand_landmarks or []
        handedness_list = result.handedness or []

        for idx, landmarks in enumerate(hand_landmarks_list[: self.max_num_hands]):
            handedness_label = "Unknown"
            handedness_score = 0.0

            if idx < len(handedness_list) and handedness_list[idx]:
                category = handedness_list[idx][0]
                handedness_label = (
                    category.category_name
                    or category.display_name
                    or "Unknown"
                )
                handedness_score = round(float(category.score), 4)

            extracted_points = []
            for lm_id, lm in enumerate(landmarks):
                extracted_points.append(
                    {
                        "id": lm_id,
                        "name": (
                            HAND_LANDMARK_NAMES[lm_id]
                            if lm_id < len(HAND_LANDMARK_NAMES)
                            else f"LANDMARK_{lm_id}"
                        ),
                        "x": round(float(lm.x), 5),
                        "y": round(float(lm.y), 5),
                        "z": round(float(lm.z), 5),
                    }
                )

            hands_output.append(
                {
                    "hand_index": idx,
                    "handedness": handedness_label,
                    "confidence": handedness_score,
                    "landmark_count": len(extracted_points),
                    "landmarks": extracted_points,
                }
            )

        elapsed_ms = round((time.perf_counter() - start_time) * 1000.0, 2)

        return {
            "hands_detected": len(hands_output),
            "max_hands": self.max_num_hands,
            "landmarks_per_hand": 21 if hands_output else 0,
            "hands": hands_output,
            "image_width": width,
            "image_height": height,
            "processing_ms": elapsed_ms,
        }

    def close(self):
        """Release MediaPipe HandLandmarker resources."""
        if getattr(self, "_landmarker", None) is not None:
            self._landmarker.close()
            self._landmarker = None
