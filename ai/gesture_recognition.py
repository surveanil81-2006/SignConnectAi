"""
Gesture recognition pipeline coordinator for SignConnect AI.

Combines MediaPipe HandTracker (21 landmarks per hand, up to 2 hands) with
ISLSignClassifier while maintaining a reusable singleton instance so the
MediaPipe model is loaded once rather than on every HTTP frame request.
"""

import threading

from ai.hand_tracking import HandTracker
from ai.sign_classifier import ISLSignClassifier


_pipeline_lock = threading.Lock()
_tracker_instance = None
_classifier_instance = None


def get_pipeline():
    """Return lazily initialized HandTracker and ISLSignClassifier singletons."""
    global _tracker_instance, _classifier_instance

    with _pipeline_lock:
        if _tracker_instance is None:
            _tracker_instance = HandTracker()
        if _classifier_instance is None:
            _classifier_instance = ISLSignClassifier()
        return _tracker_instance, _classifier_instance


def _analyze_frame(tracker, classifier, frame):
    """Run landmark tracking and classification check on a decoded BGR frame."""
    tracking_result = tracker.detect_landmarks(frame)
    classification_result = classifier.classify(tracking_result["hands"])

    return {
        "success": True,
        "hands_detected": tracking_result["hands_detected"],
        "max_hands": tracking_result["max_hands"],
        "landmarks_per_hand": tracking_result["landmarks_per_hand"],
        "hands": tracking_result["hands"],
        "image_width": tracking_result["image_width"],
        "image_height": tracking_result["image_height"],
        "processing_ms": tracking_result["processing_ms"],
        "model_trained": classification_result["model_trained"],
        "recognized_gesture": classification_result["recognized_gesture"],
        "confidence": classification_result["confidence"],
        "status_message": classification_result["status_message"],
        "translation_note": (
            "Landmark detection extracts 21 key points per hand and is not "
            "complete ISL translation until a trained gesture model is added."
        ),
    }


def process_base64_frame(image_data):
    """Decode a base64 frame and return detected hand landmarks and classifier status."""
    tracker, classifier = get_pipeline()
    frame = tracker.decode_base64_image(image_data)
    return _analyze_frame(tracker, classifier, frame)


def process_image_bytes(raw_bytes):
    """Decode raw uploaded image bytes and return detected hand landmarks and status."""
    tracker, classifier = get_pipeline()
    frame = tracker.decode_image_bytes(raw_bytes)
    return _analyze_frame(tracker, classifier, frame)


def get_pipeline_status():
    """Return readiness information for health checks."""
    tracker, classifier = get_pipeline()
    return {
        "tracker_ready": tracker is not None,
        "max_hands": tracker.max_num_hands,
        "landmarks_per_hand": 21,
        "hand_landmarker_model": tracker.model_path.name,
        "gesture_model_trained": classifier.is_trained,
    }


def get_model_status_details():
    """Return classifier model availability, metrics, and safety disclaimers."""
    _, classifier = get_pipeline()
    return classifier.get_model_status()
