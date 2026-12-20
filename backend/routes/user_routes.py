"""User profile, preferences, learning progress, and emergency contact API routes."""

from flask import Blueprint

from backend.controllers.auth_controller import handle_get_profile
from backend.controllers.user_controller import (
    handle_change_password,
    handle_delete_emergency_contact,
    handle_get_emergency_contact,
    handle_get_learning_progress,
    handle_reset_learning_progress,
    handle_sync_learning_progress,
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
