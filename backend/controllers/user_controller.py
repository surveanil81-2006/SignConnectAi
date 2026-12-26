"""
Authenticated user account, preferences, learning progress, and emergency contact
API controllers backed by MySQL.
"""

from datetime import date
import re

from flask import g, jsonify, request
from werkzeug.security import check_password_hash, generate_password_hash

from backend.controllers.auth_controller import (
    generate_auth_token,
    revoke_token,
    token_required,
    verify_resource_ownership,
)
from backend.database.db import DatabaseConnectionError
from backend.models.user_data_model import (
    add_emergency_contact,
    clear_learning_progress,
    clear_translation_history,
    create_translation_history_record,
    delete_emergency_contact,
    delete_emergency_contact_item,
    delete_translation_history_record,
    get_emergency_contact,
    get_learning_progress,
    list_emergency_contacts,
    list_translation_history,
    sync_learning_progress,
    update_emergency_contact_item,
    upsert_emergency_contact,
)
from backend.models.user_model import (
    delete_user_account,
    find_user_with_password_by_id,
    get_user_preferences,
    update_user_password_hash,
    update_user_profile,
    upsert_user_preferences,
)


ALLOWED_SIGN_LANGUAGES = {
    "Indian Sign Language (ISL)",
    "Fingerspelling A-Z",
    "English Fingerspelling (ISL)",
}
ALLOWED_LANGUAGES = {"English", "Hindi", "Marathi"}
ALLOWED_TEXT_SIZES = {"Small", "Medium", "Large"}
ALLOWED_GENDERS = {"Male", "Female", "Non-binary", "Prefer not to say", ""}
ALLOWED_AVATAR_PREFIXES = (
    "data:image/png;base64,",
    "data:image/jpeg;base64,",
    "data:image/webp;base64,",
)
ALLOWED_TRANSLATION_TYPES = {
    "Sign-to-Text",
    "Text-to-Sign",
    "Speech-to-Text",
    "Text-to-Speech",
    "Two-Way",
}
ALLOWED_HISTORY_STATUSES = {"Completed", "Partial Match", "Unavailable"}
ALLOWED_DATE_RANGES = {"all", "today", "7d", "30d"}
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
    """Update the authenticated user's profile fields and optional avatar preview in MySQL."""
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

        phone_number = None
        if "phone_number" in payload:
            raw_phone = payload.get("phone_number")
            if raw_phone is not None and not isinstance(raw_phone, str):
                return jsonify({"success": False, "error": "Phone number must be text."}), 400
            cleaned_phone = (raw_phone or "").strip()
            if cleaned_phone:
                digits = _count_digits(cleaned_phone)
                if not PHONE_PATTERN.match(cleaned_phone) or digits < 7 or digits > 15:
                    return (
                        jsonify(
                            {
                                "success": False,
                                "error": "Enter a valid phone number containing 7 to 15 digits.",
                            }
                        ),
                        400,
                    )
            phone_number = cleaned_phone

        date_of_birth = None
        if "date_of_birth" in payload:
            raw_dob = payload.get("date_of_birth")
            if raw_dob is not None and not isinstance(raw_dob, str):
                return jsonify({"success": False, "error": "Date of birth must be YYYY-MM-DD text."}), 400
            cleaned_dob = (raw_dob or "").strip()
            if cleaned_dob:
                try:
                    parsed_dob = date.fromisoformat(cleaned_dob)
                except ValueError:
                    return jsonify({"success": False, "error": "Enter a valid date of birth (YYYY-MM-DD)."}), 400
                if parsed_dob < date(1900, 1, 1) or parsed_dob > date.today():
                    return jsonify({"success": False, "error": "Date of birth must be between 1900 and today."}), 400
            date_of_birth = cleaned_dob

        gender = None
        if "gender" in payload:
            raw_gender = payload.get("gender")
            if raw_gender is not None and not isinstance(raw_gender, str):
                return jsonify({"success": False, "error": "Gender must be text."}), 400
            cleaned_gender = (raw_gender or "").strip()
            if cleaned_gender not in ALLOWED_GENDERS:
                return jsonify({"success": False, "error": "Unsupported gender selection."}), 400
            gender = cleaned_gender

        location = None
        if "location" in payload:
            raw_loc = payload.get("location")
            if raw_loc is not None and not isinstance(raw_loc, str):
                return jsonify({"success": False, "error": "Location must be text."}), 400
            cleaned_loc = (raw_loc or "").strip()
            if len(cleaned_loc) > 120:
                return jsonify({"success": False, "error": "Location must be 120 characters or less."}), 400
            location = cleaned_loc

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
        updated_user = update_user_profile(
            user_id,
            full_name=full_name,
            phone_number=phone_number,
            date_of_birth=date_of_birth,
            gender=gender,
            location=location,
        )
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
    """Persist user language, text size, notification, and accessibility preferences in MySQL."""
    try:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"success": False, "error": "JSON payload is required."}), 400

        ownership_error = verify_resource_ownership(payload)
        if ownership_error is not None:
            return ownership_error

        sign_language = None
        if "preferred_sign_language" in payload:
            raw_lang = payload.get("preferred_sign_language")
            if not isinstance(raw_lang, str):
                return jsonify({"success": False, "error": "Preferred sign language must be text."}), 400
            sign_language = raw_lang.strip()
            if sign_language not in ALLOWED_SIGN_LANGUAGES:
                return (
                    jsonify({"success": False, "error": "Unsupported preferred sign language option."}),
                    400,
                )

        preferred_language = None
        if "preferred_language" in payload:
            raw_pref_lang = payload.get("preferred_language")
            if not isinstance(raw_pref_lang, str):
                return jsonify({"success": False, "error": "Preferred language must be text."}), 400
            preferred_language = raw_pref_lang.strip()
            if preferred_language not in ALLOWED_LANGUAGES:
                return jsonify({"success": False, "error": "Preferred language must be English, Hindi, or Marathi."}), 400

        text_size = None
        if "text_size" in payload:
            raw_size = payload.get("text_size")
            if not isinstance(raw_size, str):
                return jsonify({"success": False, "error": "Text size must be text."}), 400
            text_size = raw_size.strip()
            if text_size not in ALLOWED_TEXT_SIZES:
                return jsonify({"success": False, "error": "Text size must be Small, Medium, or Large."}), 400

        try:
            visual_alerts = _parse_optional_bool(payload, "visual_alerts")
            high_contrast = _parse_optional_bool(payload, "high_contrast")
            large_text = _parse_optional_bool(payload, "large_text")
            notify_translation_alerts = _parse_optional_bool(payload, "notify_translation_alerts")
            notify_learning_reminders = _parse_optional_bool(payload, "notify_learning_reminders")
            notify_security_updates = _parse_optional_bool(payload, "notify_security_updates")
        except ValueError as exc:
            return jsonify({"success": False, "error": str(exc)}), 400

        if text_size is not None and large_text is None:
            large_text = text_size == "Large"
        elif large_text is not None and text_size is None:
            text_size = "Large" if large_text else "Medium"

        preferences = upsert_user_preferences(
            g.current_user["id"],
            preferred_sign_language=sign_language,
            preferred_language=preferred_language,
            text_size=text_size,
            notify_translation_alerts=notify_translation_alerts,
            notify_learning_reminders=notify_learning_reminders,
            notify_security_updates=notify_security_updates,
            visual_alerts=visual_alerts,
            high_contrast=high_contrast,
            large_text=large_text,
        )
        return (
            jsonify(
                {
                    "success": True,
                    "message": "Preferences saved to MySQL.",
                    "preferences": preferences,
                }
            ),
            200,
        )
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


@token_required
def handle_change_password():
    """Verify current password, persist new hash, and invalidate old session tokens."""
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

        new_version = update_user_password_hash(
            g.current_user["id"], generate_password_hash(new_password)
        )
        token_payload = getattr(g, "token_payload", {})
        revoke_token(
            token_payload.get("jti"),
            token_payload.get("exp"),
            user_id=g.current_user["id"],
        )
        refreshed_token = generate_auth_token(g.current_user, token_version=new_version)
        return (
            jsonify(
                {
                    "success": True,
                    "message": "Password updated securely and prior sessions invalidated.",
                    "token": refreshed_token,
                }
            ),
            200,
        )
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


@token_required
def handle_delete_account():
    """Verify current password + explicit confirmation and permanently delete own MySQL account."""
    try:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"success": False, "error": "JSON payload is required."}), 400

        ownership_error = verify_resource_ownership(payload)
        if ownership_error is not None:
            return ownership_error

        password = payload.get("password", payload.get("current_password"))
        confirm_text = str(payload.get("confirm_text") or "").strip().upper()

        if confirm_text != "DELETE":
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "Type DELETE to confirm permanent account deletion.",
                    }
                ),
                400,
            )
        if not isinstance(password, str) or not password:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "Your current password is required to delete your account.",
                    }
                ),
                400,
            )

        user_row = find_user_with_password_by_id(g.current_user["id"])
        if not user_row or not check_password_hash(user_row["password_hash"], password):
            return (
                jsonify({"success": False, "error": "Password verification failed."}),
                401,
            )

        deleted = delete_user_account(g.current_user["id"])
        if not deleted:
            return jsonify({"success": False, "error": "Account not found."}), 404

        return (
            jsonify(
                {
                    "success": True,
                    "message": "Your account and all associated records have been permanently deleted.",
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


@token_required
def handle_get_translation_history():
    """Return filtered translation history records and real counts for the signed-in user."""
    ownership_error = verify_resource_ownership()
    if ownership_error is not None:
        return ownership_error

    raw_type = (request.args.get("type") or "all").strip()
    raw_language = (request.args.get("language") or "all").strip()
    raw_query = (request.args.get("q") or "").strip()
    raw_range = (request.args.get("date_range") or "all").strip().lower()

    if raw_type != "all" and raw_type not in ALLOWED_TRANSLATION_TYPES:
        return jsonify({"success": False, "error": "Invalid translation type filter."}), 400
    if raw_range not in ALLOWED_DATE_RANGES:
        return jsonify({"success": False, "error": "Invalid date range filter."}), 400
    if len(raw_language) > 64 or len(raw_query) > 200:
        return jsonify({"success": False, "error": "Filter query is too long."}), 400

    try:
        records, stats = list_translation_history(
            g.current_user["id"],
            translation_type=raw_type,
            language=raw_language,
            search_query=raw_query,
            date_range=raw_range,
        )
        return (
            jsonify(
                {
                    "success": True,
                    "records": records,
                    "stats": stats,
                }
            ),
            200,
        )
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


@token_required
def handle_create_translation_history():
    """Persist a new translation history record scoped strictly to the signed-in user."""
    try:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"success": False, "error": "JSON payload is required."}), 400

        ownership_error = verify_resource_ownership(payload)
        if ownership_error is not None:
            return ownership_error

        translation_type = str(payload.get("translation_type") or "").strip()
        original_input = str(payload.get("original_input") or "").strip()
        translated_output = str(payload.get("translated_output") or "").strip()
        language = str(payload.get("language") or "English (India) (en-IN)").strip()
        status = str(payload.get("status") or "Completed").strip()

        if translation_type not in ALLOWED_TRANSLATION_TYPES:
            return jsonify({"success": False, "error": "Unsupported translation_type."}), 400
        if not original_input or len(original_input) > 2000:
            return (
                jsonify({"success": False, "error": "original_input must be 1 to 2000 characters."}),
                400,
            )
        if not translated_output or len(translated_output) > 2000:
            return (
                jsonify({"success": False, "error": "translated_output must be 1 to 2000 characters."}),
                400,
            )
        if not language or len(language) > 64:
            return jsonify({"success": False, "error": "language must be 1 to 64 characters."}), 400
        if status not in ALLOWED_HISTORY_STATUSES:
            return jsonify({"success": False, "error": "Invalid translation status value."}), 400

        record = create_translation_history_record(
            g.current_user["id"],
            translation_type=translation_type,
            original_input=original_input,
            translated_output=translated_output,
            language=language,
            status=status,
        )
        return (
            jsonify(
                {
                    "success": True,
                    "message": "Translation record saved.",
                    "record": record,
                }
            ),
            201,
        )
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


@token_required
def handle_delete_translation_history_record(record_id):
    """Delete a single translation history record owned by the signed-in user."""
    ownership_error = verify_resource_ownership()
    if ownership_error is not None:
        return ownership_error

    try:
        deleted = delete_translation_history_record(g.current_user["id"], record_id)
        if not deleted:
            return (
                jsonify({"success": False, "error": "Translation record not found."}),
                404,
            )
        return (
            jsonify(
                {
                    "success": True,
                    "message": "Translation record deleted from MySQL.",
                    "deleted_id": int(record_id),
                }
            ),
            200,
        )
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


@token_required
def handle_clear_translation_history():
    """Delete all translation history records for the signed-in user."""
    ownership_error = verify_resource_ownership()
    if ownership_error is not None:
        return ownership_error

    try:
        deleted_count = clear_translation_history(g.current_user["id"])
        return (
            jsonify(
                {
                    "success": True,
                    "message": f"Cleared {deleted_count} translation record(s).",
                    "deleted_count": deleted_count,
                }
            ),
            200,
        )
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


def _validate_contact_item_payload(payload):
    """Validate contact_name, relationship, and contact_phone fields consistently."""
    if not isinstance(payload, dict):
        return None, jsonify({"success": False, "error": "JSON payload is required."}), 400

    for field in ("contact_name", "relationship", "contact_phone"):
        if not isinstance(payload.get(field), str):
            return None, jsonify({"success": False, "error": f"Field '{field}' must be text."}), 400

    contact_name = payload["contact_name"].strip()
    relationship = payload["relationship"].strip()
    contact_phone = payload["contact_phone"].strip()

    if len(contact_name) < 2 or len(contact_name) > 120:
        return None, jsonify({"success": False, "error": "Contact name must be 2 to 120 characters."}), 400
    if len(relationship) < 2 or len(relationship) > 60:
        return None, jsonify({"success": False, "error": "Relationship must be 2 to 60 characters."}), 400

    digits = _count_digits(contact_phone)
    if not PHONE_PATTERN.match(contact_phone) or digits < 7 or digits > 15:
        return (
            None,
            jsonify(
                {
                    "success": False,
                    "error": "Enter a valid phone number containing 7 to 15 digits.",
                }
            ),
            400,
        )

    return {
        "contact_name": contact_name,
        "relationship": relationship,
        "contact_phone": contact_phone,
    }, None, None


@token_required
def handle_list_emergency_contacts():
    """Return all saved emergency contacts belonging strictly to the authenticated user."""
    ownership_error = verify_resource_ownership()
    if ownership_error is not None:
        return ownership_error

    try:
        contacts = list_emergency_contacts(g.current_user["id"])
        return jsonify({"success": True, "contacts": contacts}), 200
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


@token_required
def handle_add_emergency_contact():
    """Add a validated emergency contact strictly to the authenticated user's MySQL record."""
    try:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"success": False, "error": "JSON payload is required."}), 400

        ownership_error = verify_resource_ownership(payload)
        if ownership_error is not None:
            return ownership_error

        cleaned, err_resp, err_code = _validate_contact_item_payload(payload)
        if err_resp is not None:
            return err_resp, err_code

        user_name = (g.current_user.get("full_name") or "SignConnect User").strip() or "SignConnect User"
        result = add_emergency_contact(
            g.current_user["id"],
            user_name=user_name,
            contact_name=cleaned["contact_name"],
            relationship=cleaned["relationship"],
            contact_phone=cleaned["contact_phone"],
        )
        return (
            jsonify(
                {
                    "success": True,
                    "message": "Emergency contact added.",
                    "contact": result["contact"],
                    "contacts": result["contacts"],
                }
            ),
            201,
        )
    except ValueError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


@token_required
def handle_update_emergency_contact_item(contact_id):
    """Update an emergency contact owned by the authenticated user."""
    try:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"success": False, "error": "JSON payload is required."}), 400

        ownership_error = verify_resource_ownership(payload)
        if ownership_error is not None:
            return ownership_error

        cleaned, err_resp, err_code = _validate_contact_item_payload(payload)
        if err_resp is not None:
            return err_resp, err_code

        result = update_emergency_contact_item(
            g.current_user["id"],
            contact_id=contact_id,
            contact_name=cleaned["contact_name"],
            relationship=cleaned["relationship"],
            contact_phone=cleaned["contact_phone"],
        )
        if result is None:
            return jsonify({"success": False, "error": "Emergency contact not found."}), 404

        return (
            jsonify(
                {
                    "success": True,
                    "message": "Emergency contact updated.",
                    "contact": result["contact"],
                    "contacts": result["contacts"],
                }
            ),
            200,
        )
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


@token_required
def handle_delete_emergency_contact_item(contact_id):
    """Delete an emergency contact owned by the authenticated user."""
    ownership_error = verify_resource_ownership()
    if ownership_error is not None:
        return ownership_error

    try:
        remaining = delete_emergency_contact_item(g.current_user["id"], contact_id)
        if remaining is None:
            return jsonify({"success": False, "error": "Emergency contact not found."}), 404

        return (
            jsonify(
                {
                    "success": True,
                    "message": "Emergency contact removed.",
                    "contacts": remaining,
                }
            ),
            200,
        )
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503
