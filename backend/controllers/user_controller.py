"""
Authenticated user account, preferences, learning progress, and emergency contact
API controllers backed by MySQL.
"""

import re

from flask import g, jsonify, request
from werkzeug.security import check_password_hash, generate_password_hash

from backend.controllers.auth_controller import token_required, verify_resource_ownership
from backend.database.db import DatabaseConnectionError
from backend.models.user_data_model import (
    clear_learning_progress,
    delete_emergency_contact,
    get_emergency_contact,
    get_learning_progress,
    sync_learning_progress,
    upsert_emergency_contact,
)
from backend.models.user_model import (
    find_user_with_password_by_id,
    get_user_preferences,
    update_user_full_name,
    update_user_password_hash,
    upsert_user_preferences,
)


ALLOWED_SIGN_LANGUAGES = {
    "Indian Sign Language (ISL)",
    "Fingerspelling A-Z",
    "English Fingerspelling (ISL)",
}
ALLOWED_AVATAR_PREFIXES = (
    "data:image/png;base64,",
    "data:image/jpeg;base64,",
    "data:image/webp;base64,",
)
MAX_AVATAR_DATA_URL_LEN = 3_000_000
SIGN_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
PHONE_PATTERN = re.compile(r"^[0-9+\-\s()]{7,32}$")


def _count_digits(phone):
    return len(re.sub(r"\D", "", phone or ""))


def _parse_optional_bool(payload, field_name):
    """Strictly validate optional JSON boolean fields (rejects strings like 'false')."""
    if field_name not in payload:
        return None
    val = payload[field_name]
    if not isinstance(val, bool):
        raise ValueError(f"Field '{field_name}' must be a boolean true or false.")
    return val


@token_required
def handle_update_profile():
    """Update the authenticated user's full_name and optional avatar preview in MySQL."""
    try:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"success": False, "error": "JSON payload is required."}), 400

        ownership_error = verify_resource_ownership(payload)
        if ownership_error is not None:
            return ownership_error

        if "email" in payload and payload["email"] is not None:
            if str(payload["email"]).strip().lower() != str(g.current_user["email"]).lower():
                return (
                    jsonify(
                        {
                            "success": False,
                            "error": "Forbidden: email cannot be changed via profile update.",
                        }
                    ),
                    403,
                )

        raw_name = payload.get("full_name")
        if not isinstance(raw_name, str) or not raw_name.strip():
            return jsonify({"success": False, "error": "Full name is required."}), 400
        full_name = raw_name.strip()
        if len(full_name) < 2 or len(full_name) > 120:
            return (
                jsonify(
                    {"success": False, "error": "Full name must be between 2 and 120 characters."}
                ),
                400,
            )

        avatar_supplied = "avatar_data_url" in payload
        avatar_value = None
        if avatar_supplied:
            raw_avatar_obj = payload.get("avatar_data_url")
            if raw_avatar_obj is not None and not isinstance(raw_avatar_obj, str):
                return jsonify({"success": False, "error": "Invalid avatar image format."}), 400
            raw_avatar = (raw_avatar_obj or "").strip()
            if raw_avatar:
                if len(raw_avatar) > MAX_AVATAR_DATA_URL_LEN or not raw_avatar.startswith(
                    ALLOWED_AVATAR_PREFIXES
                ):
                    return (
                        jsonify(
                            {
                                "success": False,
                                "error": "Avatar image must be a valid PNG, JPG, or WebP data URL under 2 MB.",
                            }
                        ),
                        400,
                    )
            avatar_value = raw_avatar

        user_id = g.current_user["id"]
        updated_user = update_user_full_name(user_id, full_name)
        if avatar_supplied:
            preferences = upsert_user_preferences(user_id, avatar_data_url=avatar_value)
        else:
            preferences = get_user_preferences(user_id)

        return (
            jsonify(
                {
                    "success": True,
                    "message": "Profile updated in MySQL.",
                    "user": updated_user,
                    "preferences": preferences,
                }
            ),
            200,
        )
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


@token_required
def handle_update_preferences():
    """Persist user sign-language and accessibility preferences in MySQL."""
    try:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"success": False, "error": "JSON payload is required."}), 400

        ownership_error = verify_resource_ownership(payload)
        if ownership_error is not None:
            return ownership_error

        raw_lang = payload.get("preferred_sign_language", "Indian Sign Language (ISL)")
        if not isinstance(raw_lang, str):
            return jsonify({"success": False, "error": "Preferred sign language must be text."}), 400
        sign_language = raw_lang.strip()
        if sign_language not in ALLOWED_SIGN_LANGUAGES:
            return (
                jsonify({"success": False, "error": "Unsupported preferred sign language option."}),
                400,
            )

        try:
            visual_alerts = _parse_optional_bool(payload, "visual_alerts")
            high_contrast = _parse_optional_bool(payload, "high_contrast")
            large_text = _parse_optional_bool(payload, "large_text")
        except ValueError as exc:
            return jsonify({"success": False, "error": str(exc)}), 400

        preferences = upsert_user_preferences(
            g.current_user["id"],
            preferred_sign_language=sign_language,
            visual_alerts=visual_alerts,
            high_contrast=high_contrast,
            large_text=large_text,
        )
        return (
            jsonify(
                {
                    "success": True,
                    "message": "Accessibility preferences saved to MySQL.",
                    "preferences": preferences,
                }
            ),
            200,
        )
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


@token_required
def handle_change_password():
    """Verify current password and persist a newly hashed password in MySQL."""
    try:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"success": False, "error": "JSON payload is required."}), 400

        ownership_error = verify_resource_ownership(payload)
        if ownership_error is not None:
            return ownership_error

        current_password = payload.get("current_password")
        new_password = payload.get("new_password")
        confirm_password = payload.get("confirm_password", new_password)

        if not isinstance(current_password, str) or not current_password:
            return jsonify({"success": False, "error": "Current password is required."}), 400
        if not isinstance(new_password, str) or len(new_password) < 8 or len(new_password) > 128:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "New password must be between 8 and 128 characters.",
                    }
                ),
                400,
            )
        if new_password != confirm_password:
            return jsonify({"success": False, "error": "New passwords do not match."}), 400
        if new_password == current_password:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "New password must differ from current password.",
                    }
                ),
                400,
            )

        user_row = find_user_with_password_by_id(g.current_user["id"])
        if not user_row or not check_password_hash(user_row["password_hash"], current_password):
            return (
                jsonify({"success": False, "error": "Current password is incorrect."}),
                401,
            )

        update_user_password_hash(g.current_user["id"], generate_password_hash(new_password))
        return (
            jsonify(
                {
                    "success": True,
                    "message": "Password updated successfully in MySQL.",
                }
            ),
            200,
        )
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


@token_required
def handle_get_learning_progress():
    """Return learned ISL sign IDs stored in MySQL for the authenticated user."""
    ownership_error = verify_resource_ownership()
    if ownership_error is not None:
        return ownership_error

    try:
        learned_ids = get_learning_progress(g.current_user["id"])
        return jsonify({"success": True, "learned_ids": learned_ids}), 200
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


@token_required
def handle_sync_learning_progress():
    """Persist the authenticated user's learned ISL sign IDs in MySQL."""
    try:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict) or not isinstance(payload.get("learned_ids"), list):
            return (
                jsonify({"success": False, "error": "Provide a valid 'learned_ids' list."}),
                400,
            )

        ownership_error = verify_resource_ownership(payload)
        if ownership_error is not None:
            return ownership_error

        raw_ids = payload["learned_ids"]
        if len(raw_ids) > 200:
            return jsonify({"success": False, "error": "Too many learning items submitted."}), 400

        cleaned_ids = []
        for item in raw_ids:
            if not isinstance(item, str):
                return jsonify({"success": False, "error": "Each sign ID must be a string."}), 400
            text_id = item.strip()
            if not SIGN_ID_PATTERN.match(text_id):
                return (
                    jsonify({"success": False, "error": f"Invalid sign identifier '{text_id}'."}),
                    400,
                )
            cleaned_ids.append(text_id)

        saved_ids = sync_learning_progress(g.current_user["id"], cleaned_ids)
        return (
            jsonify(
                {
                    "success": True,
                    "message": "Learning progress saved to MySQL.",
                    "learned_ids": saved_ids,
                }
            ),
            200,
        )
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


@token_required
def handle_reset_learning_progress():
    """Clear all saved learning progress rows for the authenticated user."""
    ownership_error = verify_resource_ownership()
    if ownership_error is not None:
        return ownership_error

    try:
        clear_learning_progress(g.current_user["id"])
        return (
            jsonify(
                {
                    "success": True,
                    "message": "Learning progress cleared from MySQL.",
                    "learned_ids": [],
                }
            ),
            200,
        )
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


@token_required
def handle_get_emergency_contact():
    """Return the authenticated user's saved emergency contact from MySQL."""
    ownership_error = verify_resource_ownership()
    if ownership_error is not None:
        return ownership_error

    try:
        contact = get_emergency_contact(g.current_user["id"])
        return jsonify({"success": True, "emergency_contact": contact}), 200
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


@token_required
def handle_upsert_emergency_contact():
    """Validate and save the authenticated user's emergency contact in MySQL."""
    try:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"success": False, "error": "JSON payload is required."}), 400

        ownership_error = verify_resource_ownership(payload)
        if ownership_error is not None:
            return ownership_error

        for field in ("user_name", "contact_name", "contact_phone"):
            if not isinstance(payload.get(field), str):
                return jsonify({"success": False, "error": f"Field '{field}' must be text."}), 400
        if "medical_info" in payload and payload["medical_info"] is not None and not isinstance(payload["medical_info"], str):
            return jsonify({"success": False, "error": "Field 'medical_info' must be text."}), 400

        user_name = payload["user_name"].strip()
        contact_name = payload["contact_name"].strip()
        contact_phone = payload["contact_phone"].strip()
        medical_info = (payload.get("medical_info") or "").strip()

        if len(user_name) < 2 or len(user_name) > 120:
            return (
                jsonify({"success": False, "error": "Your name must be between 2 and 120 characters."}),
                400,
            )
        if len(contact_name) < 2 or len(contact_name) > 120:
            return (
                jsonify(
                    {"success": False, "error": "Emergency contact name must be 2 to 120 characters."}
                ),
                400,
            )
        digits = _count_digits(contact_phone)
        if not PHONE_PATTERN.match(contact_phone) or digits < 7 or digits > 15:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "Enter a valid phone number containing 7 to 15 digits.",
                    }
                ),
                400,
            )
        if len(medical_info) > 255:
            return (
                jsonify({"success": False, "error": "Medical note must be 255 characters or less."}),
                400,
            )

        saved = upsert_emergency_contact(
            g.current_user["id"],
            user_name=user_name,
            contact_name=contact_name,
            contact_phone=contact_phone,
            medical_info=medical_info,
        )
        return (
            jsonify(
                {
                    "success": True,
                    "message": "Emergency contact saved to your SignConnect AI MySQL account.",
                    "emergency_contact": saved,
                }
            ),
            200,
        )
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


@token_required
def handle_delete_emergency_contact():
    """Remove the authenticated user's saved emergency contact from MySQL."""
    ownership_error = verify_resource_ownership()
    if ownership_error is not None:
        return ownership_error

    try:
        delete_emergency_contact(g.current_user["id"])
        return (
            jsonify(
                {
                    "success": True,
                    "message": "Emergency contact removed from your MySQL account.",
                    "emergency_contact": None,
                }
            ),
            200,
        )
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503
