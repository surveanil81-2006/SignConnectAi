"""User profile, preferences, learning progress, and emergency contact API routes."""

from flask import Blueprint

from backend.controllers.auth_controller import handle_get_profile
from backend.controllers.user_controller import (
    handle_add_emergency_contact,
    handle_change_password,
    handle_clear_translation_history,
    handle_create_translation_history,
    handle_delete_account,
    handle_delete_emergency_contact,
    handle_delete_emergency_contact_item,
    handle_delete_translation_history_record,
    handle_get_emergency_contact,
    handle_get_learning_progress,
    handle_get_translation_history,
    handle_list_emergency_contacts,
    handle_reset_learning_progress,
    handle_sync_learning_progress,
    handle_update_emergency_contact_item,
    handle_update_preferences,
    handle_update_profile,
    handle_upsert_emergency_contact,
)


user_bp = Blueprint("user_routes", __name__, url_prefix="/api/user")


@user_bp.route("/profile", methods=["GET"])
def profile():
    """Return the signed-in user's profile and preferences."""
    return handle_get_profile()


@user_bp.route("/profile", methods=["PUT"])
def update_profile():
    """Update the signed-in user's full name and optional avatar preview."""
    return handle_update_profile()


@user_bp.route("/preferences", methods=["PUT"])
def update_preferences():
    """Update the signed-in user's sign-language and accessibility preferences."""
    return handle_update_preferences()


@user_bp.route("/password", methods=["PUT"])
def change_password():
    """Verify current password and persist a new password hash."""
    return handle_change_password()


@user_bp.route("/account", methods=["DELETE"])
def delete_account_route():
    """Verify password and permanently delete the signed-in user's account."""
    return handle_delete_account()


@user_bp.route("/learning-progress", methods=["GET"])
def get_learning_progress_route():
    """Load the signed-in user's learned ISL sign IDs from MySQL."""
    return handle_get_learning_progress()


@user_bp.route("/learning-progress", methods=["PUT"])
def sync_learning_progress_route():
    """Save the signed-in user's learned ISL sign IDs to MySQL."""
    return handle_sync_learning_progress()


@user_bp.route("/learning-progress", methods=["DELETE"])
def reset_learning_progress_route():
    """Reset the signed-in user's saved learning progress in MySQL."""
    return handle_reset_learning_progress()


@user_bp.route("/emergency-contact", methods=["GET"])
def get_emergency_contact_route():
    """Load the signed-in user's saved emergency contact from MySQL."""
    return handle_get_emergency_contact()


@user_bp.route("/emergency-contact", methods=["PUT"])
def upsert_emergency_contact_route():
    """Save or update the signed-in user's emergency contact in MySQL."""
    return handle_upsert_emergency_contact()


@user_bp.route("/emergency-contact", methods=["DELETE"])
def delete_emergency_contact_route():
    """Delete the signed-in user's saved emergency contact from MySQL."""
    return handle_delete_emergency_contact()


@user_bp.route("/emergency-contacts", methods=["GET"])
def list_emergency_contacts_route():
    """List all saved emergency contacts for the signed-in user."""
    return handle_list_emergency_contacts()


@user_bp.route("/emergency-contacts", methods=["POST"])
def add_emergency_contact_route():
    """Add a new emergency contact for the signed-in user."""
    return handle_add_emergency_contact()


@user_bp.route("/emergency-contacts/<string:contact_id>", methods=["PUT"])
def update_emergency_contact_item_route(contact_id):
    """Update a specific emergency contact owned by the signed-in user."""
    return handle_update_emergency_contact_item(contact_id)


@user_bp.route("/emergency-contacts/<string:contact_id>", methods=["DELETE"])
def delete_emergency_contact_item_route(contact_id):
    """Delete a specific emergency contact owned by the signed-in user."""
    return handle_delete_emergency_contact_item(contact_id)


@user_bp.route("/translation-history", methods=["GET"])
def get_translation_history_route():
    """Load the signed-in user's translation history from MySQL."""
    return handle_get_translation_history()


@user_bp.route("/translation-history", methods=["POST"])
def create_translation_history_route():
    """Save a new translation record for the signed-in user."""
    return handle_create_translation_history()


@user_bp.route("/translation-history/<int:record_id>", methods=["DELETE"])
def delete_translation_history_record_route(record_id):
    """Delete a single translation record owned by the signed-in user."""
    return handle_delete_translation_history_record(record_id)


@user_bp.route("/translation-history", methods=["DELETE"])
def clear_translation_history_route():
    """Delete all translation history records for the signed-in user."""
    return handle_clear_translation_history()
