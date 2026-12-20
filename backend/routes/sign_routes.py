"""Sign recognition and hand landmark detection API routes."""

from flask import Blueprint

from backend.controllers.sign_controller import (
    handle_collect_landmark_sample,
    handle_dataset_summary,
    handle_detect_landmarks,
    handle_export_dataset,
    handle_list_sign_assets,
    handle_model_status,
    handle_sign_health,
    handle_text_to_sign,
    handle_validate_dataset,
)


sign_bp = Blueprint("sign_routes", __name__, url_prefix="/api/sign")


@sign_bp.route("/health", methods=["GET"])
def sign_health():
    """Check MediaPipe hand tracking readiness."""
    return handle_sign_health()


@sign_bp.route("/detect-landmarks", methods=["POST"])
def detect_landmarks():
    """Detect up to two hands and return 21 landmarks per hand."""
    return handle_detect_landmarks()


@sign_bp.route("/text-to-sign-assets", methods=["GET"])
def text_to_sign_assets():
    """List available sign animation assets from frontend/assets/sign-animations/."""
    return handle_list_sign_assets()


@sign_bp.route("/text-to-sign", methods=["POST"])
def text_to_sign():
    """Map English text to available sign demonstration assets."""
    return handle_text_to_sign()


@sign_bp.route("/dataset/summary", methods=["GET"])
def dataset_summary():
    """Return ISL landmark dataset sample counts and verified gesture labels."""
    return handle_dataset_summary()


@sign_bp.route("/dataset/collect", methods=["POST"])
def dataset_collect():
    """Validate and store a normalized 126-feature ISL hand-landmark sample."""
    return handle_collect_landmark_sample()


@sign_bp.route("/dataset/export", methods=["GET"])
def dataset_export():
    """Export the collected ISL landmark dataset as a CSV file."""
    return handle_export_dataset()


@sign_bp.route("/dataset/validate", methods=["GET"])
def dataset_validate():
    """Validate ISL landmark dataset quality across balance, missing landmarks, duplicates, and sessions."""
    return handle_validate_dataset()


@sign_bp.route("/model/status", methods=["GET"])
def model_status():
    """Return trained ISL gesture model availability, metrics, and training eligibility."""
    return handle_model_status()
