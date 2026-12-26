"""
Controller logic for user authentication and protected profile workflows.

Handles input validation, secure password hashing (Werkzeug salted scrypt),
JWT generation/validation with logout revocation tracking, and clean JSON
error responses.
"""

import re
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from functools import wraps

import jwt
from flask import g, jsonify, request
from werkzeug.exceptions import HTTPException
from werkzeug.security import check_password_hash, generate_password_hash

from backend.config import Config
from backend.database.db import DatabaseConnectionError
from backend.models.user_model import (
    DuplicateEmailError,
    create_user,
    find_user_auth_state_by_id,
    find_user_by_email,
    find_user_by_id,
    get_user_preferences,
    is_token_revoked_in_db,
    persist_revoked_token,
    to_public_user,
)


EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

_revocation_lock = threading.Lock()
_revoked_tokens = {}  # Process L1 cache backed persistently by MySQL `revoked_tokens`


def revoke_token(jti, exp_ts, user_id=None):
    """Persist a logged-out JWT token identifier in MySQL until expiration."""
    if not jti:
        return
    now_ts = int(time.time())
    with _revocation_lock:
        _revoked_tokens[jti] = int(exp_ts or (now_ts + 3600))
    persist_revoked_token(jti, exp_ts, user_id=user_id)


def is_token_revoked(jti):
    """Return True if a token identifier has been revoked in memory or MySQL."""
    if not jti:
        return False
    now_ts = int(time.time())
    with _revocation_lock:
        exp_ts = _revoked_tokens.get(jti)
        if exp_ts and exp_ts > now_ts:
            return True
    return is_token_revoked_in_db(jti)


def generate_auth_token(user, token_version=None):
    """Create a signed HS256 JWT token for an authenticated user."""
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=Config.JWT_EXPIRATION_MINUTES)
    tv = int(token_version if token_version is not None else user.get("token_version", 1))
    payload = {
        "sub": str(user["id"]),
        "email": user["email"],
        "tv": tv,
        "jti": uuid.uuid4().hex,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    return jwt.encode(payload, Config.JWT_SECRET_KEY, algorithm=Config.JWT_ALGORITHM)


def extract_bearer_token():
    """Extract the JWT string from an Authorization: Bearer <token> header."""
    auth_header = request.headers.get("Authorization", "")
    parts = auth_header.strip().split(None, 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    token = parts[1].strip()
    return token or None


def decode_and_validate_token(token):
    """Decode a JWT and verify its signature, expiration, and logout state."""
    payload = jwt.decode(
        token,
        Config.JWT_SECRET_KEY,
        algorithms=[Config.JWT_ALGORITHM],
    )
    if is_token_revoked(payload.get("jti")):
        raise jwt.InvalidTokenError("Session has been logged out. Please sign in again.")
    return payload


def token_required(route_fn):
    """Decorator protecting endpoints with Bearer JWT authentication."""

    @wraps(route_fn)
    def wrapper(*args, **kwargs):
        token = extract_bearer_token()
        if not token:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "Authentication required. Missing Bearer token.",
                    }
                ),
                401,
            )

        try:
            payload = decode_and_validate_token(token)
            user_id = int(payload["sub"])
            user, current_tv = find_user_auth_state_by_id(user_id)
        except jwt.ExpiredSignatureError:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "Session expired. Please sign in again.",
                    }
                ),
                401,
            )
        except (jwt.InvalidTokenError, ValueError, KeyError) as exc:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": str(exc) if "logged out" in str(exc).lower() else "Invalid authentication token.",
                    }
                ),
                401,
            )
        except DatabaseConnectionError as exc:
            return jsonify({"success": False, "error": str(exc)}), 503

        if not user:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "Authenticated user account no longer exists.",
                    }
                ),
                401,
            )

        if "tv" in payload and int(payload["tv"]) != int(current_tv):
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "Session invalidated after password change. Please sign in again.",
                    }
                ),
                401,
            )

        g.current_user = user
        g.token_payload = payload
        return route_fn(*args, **kwargs)

    return wrapper


def _normalize_email(raw_email):
    """Trim and normalize email input to lowercase."""
    return str(raw_email or "").strip().lower()


def handle_register():
    """Validate input, hash password, persist user in MySQL, and return JWT."""
    try:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "Invalid request payload. Send JSON user registration details.",
                    }
                ),
                400,
            )

        full_name = str(payload.get("full_name") or "").strip()
        email = _normalize_email(payload.get("email"))
        password = str(payload.get("password") or "")
        confirm_present = "confirm_password" in payload or "confirmPassword" in payload
        confirm_password = str(
            payload.get("confirm_password", payload.get("confirmPassword", ""))
        )

        if not full_name:
            return jsonify({"success": False, "error": "Full name is required."}), 400
        if len(full_name) < 2 or len(full_name) > 120:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "Full name must be between 2 and 120 characters.",
                    }
                ),
                400,
            )
        if not email or not EMAIL_PATTERN.match(email) or len(email) > 255:
            return (
                jsonify(
                    {"success": False, "error": "Please enter a valid email address."}
                ),
                400,
            )
        if not password:
            return jsonify({"success": False, "error": "Password is required."}), 400
        if len(password) < 8 or len(password) > 128:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "Password must be between 8 and 128 characters.",
                    }
                ),
                400,
            )
        if confirm_present and password != confirm_password:
            return (
                jsonify({"success": False, "error": "Passwords do not match."}),
                400,
            )

        existing = find_user_by_email(email)
        if existing:
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "An account with this email already exists.",
                    }
                ),
                409,
            )

        password_hash = generate_password_hash(password)
        user = create_user(full_name=full_name, email=email, password_hash=password_hash)
        token = generate_auth_token(user)

        return (
            jsonify(
                {
                    "success": True,
                    "message": "Account created successfully.",
                    "token": token,
                    "user": user,
                }
            ),
            201,
        )

    except DuplicateEmailError as exc:
        return jsonify({"success": False, "error": str(exc)}), 409
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503
    except HTTPException:
        raise
    except Exception:
        return (
            jsonify(
                {
                    "success": False,
                    "error": "Registration could not be completed due to a server error.",
                }
            ),
            500,
        )


def handle_login():
    """Verify email and password against MySQL and issue a signed JWT."""
    try:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return (
                jsonify(
                    {
                        "success": False,
                        "error": "Invalid request payload. Send JSON email and password.",
                    }
                ),
                400,
            )

        email = _normalize_email(payload.get("email"))
        password = str(payload.get("password") or "")

        if not email:
            return jsonify({"success": False, "error": "Email address is required."}), 400
        if not EMAIL_PATTERN.match(email):
            return (
                jsonify(
                    {"success": False, "error": "Please enter a valid email address."}
                ),
                400,
            )
        if not password:
            return jsonify({"success": False, "error": "Password is required."}), 400

        user_row = find_user_by_email(email)
        if not user_row or not check_password_hash(user_row["password_hash"], password):
            return (
                jsonify({"success": False, "error": "Invalid email or password."}),
                401,
            )

        public_user = to_public_user(user_row)
        token = generate_auth_token(public_user, token_version=user_row.get("token_version", 1))
        return (
            jsonify(
                {
                    "success": True,
                    "message": "Login successful.",
                    "token": token,
                    "user": public_user,
                }
            ),
            200,
        )

    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503
    except HTTPException:
        raise
    except Exception:
        return (
            jsonify(
                {
                    "success": False,
                    "error": "Login failed due to a server error.",
                }
            ),
            500,
        )


@token_required
def handle_logout():
    """Revoke the current Bearer JWT persistently in MySQL."""
    try:
        token_payload = getattr(g, "token_payload", {})
        revoke_token(
            token_payload.get("jti"),
            token_payload.get("exp"),
            user_id=token_payload.get("sub"),
        )
        return (
            jsonify(
                {
                    "success": True,
                    "message": "Logged out successfully.",
                }
            ),
            200,
        )
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


@token_required
def handle_get_profile():
    """Return the authenticated user's safe profile details and MySQL preferences."""
    ownership_error = verify_resource_ownership()
    if ownership_error is not None:
        return ownership_error

    try:
        preferences = get_user_preferences(g.current_user["id"])
        return (
            jsonify(
                {
                    "success": True,
                    "user": g.current_user,
                    "preferences": preferences,
                }
            ),
            200,
        )
    except DatabaseConnectionError as exc:
        return jsonify({"success": False, "error": str(exc)}), 503


def verify_resource_ownership(payload=None):
    """
    Reject requests attempting to target another user's account via query or body IDs.
    Returns a Flask (response, 403) tuple when unauthorized, or None if valid.
    """
    current_uid = str(g.current_user["id"])
    query_uid = request.args.get("user_id")
    if query_uid is not None and str(query_uid).strip() != current_uid:
        return (
            jsonify(
                {
                    "success": False,
                    "error": "Forbidden: you may only access your own account resources.",
                }
            ),
            403,
        )

    if isinstance(payload, dict):
        for key in ("user_id", "id"):
            if key in payload and payload[key] is not None and str(payload[key]).strip() != current_uid:
                return (
                    jsonify(
                        {
                            "success": False,
                            "error": "Forbidden: you may only modify your own account resources.",
                        }
                    ),
                    403,
                )
    return None
