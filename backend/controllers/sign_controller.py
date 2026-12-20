"""
Controller logic for sign language hand-landmark detection endpoints.

Handles JSON base64 frames and multipart file uploads, validates input,
and catches image decoding or MediaPipe processing errors cleanly.
"""

from flask import Response, jsonify, request
from werkzeug.exceptions import HTTPException

from ai.dataset_collector import (
    CSV_FIELDNAMES,
    DEFAULT_DATASET_FILE,
    get_dataset_summary,
    save_landmark_sample,
    validate_dataset_quality,
)
from ai.gesture_recognition import (
    get_model_status_details,
    get_pipeline_status,
    process_base64_frame,
    process_image_bytes,
)
from ai.text_to_sign import (
    convert_text_to_sign_sequence,
    list_available_sign_assets,
)


def handle_sign_health():
    """Return readiness status of the MediaPipe hand landmarker and ISL classifier."""
    try:
        status = get_pipeline_status()
        return jsonify({"success": True, **status}), 200
    except FileNotFoundError as exc:
        return (
            jsonify(
                {
                    "success": False,
                    "tracker_ready": False,
                    "error": str(exc),
                }
            ),
            500,
        )
    except Exception as exc:
        return (
            jsonify(
                {
                    "success": False,
                    "tracker_ready": False,
                    "error": f"Failed to initialize hand tracker: {exc}",
                }
            ),
            500,
        )


def handle_detect_landmarks():
    """
    Process a webcam image frame and return up to 2 hands with 21 landmarks each.

    Accepts either:
      - JSON body: { "image": "data:image/jpeg;base64,..." }
      - Multipart form-data with a 'frame' or 'image' file field
    """
    try:
        if "frame" in request.files or "image" in request.files:
            uploaded_file = request.files.get("frame") or request.files.get("image")
            raw_bytes = uploaded_file.read()
            result = process_image_bytes(raw_bytes)
            return jsonify(result), 200

        payload = request.get_json(silent=True)
        if not payload or "image" not in payload:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": (
                            "Missing image frame. Send JSON {'image': '<base64>'} "
                            "or multipart form-data with a 'frame' file."
                        ),
                    }
                ),
                400,
            )

        result = process_base64_frame(payload["image"])
        return jsonify(result), 200

    except ValueError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400
    except HTTPException:
        raise
    except FileNotFoundError as exc:
        return jsonify({"success": False, "error": str(exc)}), 500
    except Exception as exc:
        return (
            jsonify(
                {
                    "success": False,
                    "error": f"Hand landmark processing failed: {exc}",
                }
            ),
            500,
        )


def handle_list_sign_assets():
    """Return the real sign demonstration files found in frontend/assets/sign-animations/."""
    try:
        assets = list_available_sign_assets()
        return (
            jsonify(
                {
                    "success": True,
                    "count": len(assets),
                    "assets": assets,
                }
            ),
            200,
        )
    except Exception as exc:
        return (
            jsonify(
                {
                    "success": False,
                    "error": f"Failed to scan sign animation assets: {exc}",
                }
            ),
            500,
        )


def handle_text_to_sign():
    """Convert English text into sign demonstration steps using real assets only."""
    try:
        payload = request.get_json(silent=True)
        text = payload.get("text", "") if isinstance(payload, dict) else ""
        result = convert_text_to_sign_sequence(text)
        return jsonify(result), 200
    except ValueError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400
    except HTTPException:
        raise
    except Exception as exc:
        return (
            jsonify(
                {
                    "success": False,
                    "error": f"Text-to-sign conversion failed: {exc}",
                }
            ),
            500,
        )


def handle_dataset_summary():
    """Return sample counts per verified ISL gesture and verified label list."""
    try:
        summary = get_dataset_summary()
        resp = jsonify({"success": True, **summary})
        resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        return resp, 200
    except Exception as exc:
        return (
            jsonify(
                {
                    "success": False,
                    "error": f"Failed to read ISL dataset summary: {exc}",
                }
            ),
            500,
        )


def handle_collect_landmark_sample():
    """Extract, validate, and save a genuine 126-feature ISL landmark sample (no raw images saved)."""
    try:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"success": False, "error": "JSON request body is required."}), 400

        gesture_label = payload.get("gesture_label", "")
        session_id = payload.get("session_id")

        if "image" in payload and payload.get("image"):
            tracking = process_base64_frame(payload["image"])
            hands = tracking.get("hands", [])
            processing_ms = tracking.get("processing_ms", 0)
            landmarks_per_hand = tracking.get("landmarks_per_hand", 0)
        elif "hands" in payload:
            hands = payload.get("hands")
            processing_ms = 0
            landmarks_per_hand = 21 if hands else 0
        else:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "Provide a base64 webcam 'image' frame or detected 'hands' landmarks.",
                    }
                ),
                400,
            )

        saved = save_landmark_sample(
            hands=hands,
            gesture_label=gesture_label,
            session_id=session_id,
        )
        return (
            jsonify(
                {
                    "success": True,
                    **saved,
                    "hands": hands,
                    "hands_detected": saved["hand_count"],
                    "landmarks_per_hand": landmarks_per_hand,
                    "processing_ms": processing_ms,
                }
            ),
            201,
        )
    except ValueError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400
    except HTTPException:
        raise
    except FileNotFoundError as exc:
        return jsonify({"success": False, "error": str(exc)}), 500
    except Exception as exc:
        return (
            jsonify(
                {
                    "success": False,
                    "error": f"Failed to save ISL landmark sample: {exc}",
                }
            ),
            500,
        )


def handle_export_dataset():
    """Download the collected ISL landmark CSV dataset (or header template if empty)."""
    try:
        if DEFAULT_DATASET_FILE.is_file():
            csv_bytes = DEFAULT_DATASET_FILE.read_bytes()
        else:
            csv_bytes = (",".join(CSV_FIELDNAMES) + "\n").encode("utf-8")

        return Response(
            csv_bytes,
            status=200,
            mimetype="text/csv",
            headers={"Content-Disposition": 'attachment; filename="isl_landmarks.csv"'},
        )
    except Exception as exc:
        return (
            jsonify(
                {
                    "success": False,
                    "error": f"Failed to export ISL dataset: {exc}",
                }
            ),
            500,
        )


def handle_validate_dataset():
    """Run read-only dataset quality checks (balance, missing landmarks, duplicates, sessions)."""
    try:
        report = validate_dataset_quality()
        resp = jsonify({"success": True, **report})
        resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        return resp, 200
    except Exception as exc:
        return (
            jsonify(
                {
                    "success": False,
                    "error": f"Failed to validate ISL dataset: {exc}",
                }
            ),
            500,
        )


def handle_model_status():
    """Return ISL gesture model status, loaded metrics, and dataset training eligibility."""
    try:
        model_info = get_model_status_details()
        dataset_report = validate_dataset_quality()
        return (
            jsonify(
                {
                    "success": True,
                    **model_info,
                    "dataset_ready_for_training": dataset_report["ready_for_training"],
                    "dataset_valid_samples": dataset_report["valid_samples"],
                    "dataset_issues": dataset_report["issues"],
                }
            ),
            200,
        )
    except Exception as exc:
        return (
            jsonify(
                {
                    "success": False,
                    "error": f"Failed to fetch ISL model status: {exc}",
                }
            ),
            500,
        )
