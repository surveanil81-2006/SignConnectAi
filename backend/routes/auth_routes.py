"""Authentication API routes (register, login, logout)."""

from flask import Blueprint

from backend.controllers.auth_controller import (
    handle_login,
    handle_logout,
    handle_register,
)


auth_bp = Blueprint("auth_routes", __name__, url_prefix="/api/auth")


@auth_bp.route("/register", methods=["POST"])
def register():
    """Create a new SignConnect AI user account."""
    return handle_register()


@auth_bp.route("/login", methods=["POST"])
def login():
    """Authenticate an existing user and return a signed JWT."""
    return handle_login()


@auth_bp.route("/logout", methods=["POST"])
def logout():
    """Revoke the active Bearer JWT session."""
    return handle_logout()
