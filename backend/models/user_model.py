"""
User data model and persistence mapping for SignConnect AI.

All SQL statements use parameterized placeholders (%s) to prevent SQL injection,
and public serialization helpers strictly omit password hashes.
"""

from datetime import datetime
import time

import pymysql

from backend.database.db import (
    DatabaseConnectionError,
    ensure_schema_initialized,
    get_db_connection,
)

DEFAULT_PREFERENCES = {
    "preferred_sign_language": "Indian Sign Language (ISL)",
    "visual_alerts": True,
    "high_contrast": False,
    "large_text": False,
    "avatar_data_url": "",
}


class DuplicateEmailError(Exception):
    """Raised when attempting to register an email address that already exists."""


def _serialize_timestamp(value):
    """Format SQL datetime/timestamp values cleanly as ISO-8601 strings."""
    if isinstance(value, datetime):
        return value.isoformat()
    return str(value) if value is not None else None


def to_public_user(user_row):
    """Return a safe dictionary representation of a user without password_hash."""
    if not user_row:
        return None
    return {
        "id": int(user_row["id"]),
        "full_name": user_row["full_name"],
        "email": user_row["email"],
        "created_at": _serialize_timestamp(user_row.get("created_at")),
    }


def create_user(full_name, email, password_hash):
    """Insert a new user record into MySQL and return the safe public user dict."""
    ensure_schema_initialized()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO `users` (`full_name`, `email`, `password_hash`)
                VALUES (%s, %s, %s)
                """,
                (full_name, email, password_hash),
            )
            new_user_id = cursor.lastrowid
        conn.commit()
    except pymysql.err.IntegrityError as exc:
        conn.rollback()
        # MySQL error code 1062 indicates duplicate unique key (uq_users_email)
        if exc.args and exc.args[0] == 1062:
            raise DuplicateEmailError("An account with this email already exists.") from exc
        raise DatabaseConnectionError("Database constraint error while creating user.") from exc
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while creating user.") from exc
    finally:
        conn.close()

    return find_user_by_id(new_user_id)


def find_user_by_email(email):
    """Fetch a user row (including password_hash for internal login check) by email."""
    ensure_schema_initialized()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT `id`, `full_name`, `email`, `password_hash`, `created_at`
                FROM `users`
                WHERE `email` = %s
                LIMIT 1
                """,
                (email,),
            )
            return cursor.fetchone()
    except pymysql.Error as exc:
        raise DatabaseConnectionError("Database error while looking up user.") from exc
    finally:
        conn.close()


def find_user_by_id(user_id):
    """Fetch a safe public user dictionary by primary key ID."""
    ensure_schema_initialized()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT `id`, `full_name`, `email`, `created_at`
                FROM `users`
                WHERE `id` = %s
                LIMIT 1
                """,
                (int(user_id),),
            )
            row = cursor.fetchone()
            return to_public_user(row)
    except pymysql.Error as exc:
        raise DatabaseConnectionError("Database error while loading user profile.") from exc
    finally:
        conn.close()


def find_user_with_password_by_id(user_id):
    """Fetch a user row including password_hash for internal password verification."""
    ensure_schema_initialized()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT `id`, `full_name`, `email`, `password_hash`, `created_at`
                FROM `users`
                WHERE `id` = %s
                LIMIT 1
                """,
                (int(user_id),),
            )
            return cursor.fetchone()
    except pymysql.Error as exc:
        raise DatabaseConnectionError("Database error while verifying user credentials.") from exc
    finally:
        conn.close()


def update_user_full_name(user_id, full_name):
    """Update a user's full_name in MySQL and return the updated safe public user dict."""
    ensure_schema_initialized()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                "UPDATE `users` SET `full_name` = %s WHERE `id` = %s",
                (full_name, int(user_id)),
            )
        conn.commit()
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while updating profile.") from exc
    finally:
        conn.close()
    return find_user_by_id(user_id)


def update_user_password_hash(user_id, password_hash):
    """Persist a newly hashed password for an existing user ID."""
    ensure_schema_initialized()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                "UPDATE `users` SET `password_hash` = %s WHERE `id` = %s",
                (password_hash, int(user_id)),
            )
        conn.commit()
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while updating password.") from exc
    finally:
        conn.close()


def get_user_preferences(user_id):
    """Return user accessibility/avatar preferences from MySQL (or defaults if unset)."""
    ensure_schema_initialized()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT `preferred_sign_language`, `visual_alerts`, `high_contrast`,
                       `large_text`, `avatar_data_url`, `updated_at`
                FROM `user_preferences`
                WHERE `user_id` = %s
                LIMIT 1
                """,
                (int(user_id),),
            )
            row = cursor.fetchone()
            if not row:
                return dict(DEFAULT_PREFERENCES)
            return {
                "preferred_sign_language": row["preferred_sign_language"]
                or DEFAULT_PREFERENCES["preferred_sign_language"],
                "visual_alerts": bool(row["visual_alerts"]),
                "high_contrast": bool(row["high_contrast"]),
                "large_text": bool(row["large_text"]),
                "avatar_data_url": row.get("avatar_data_url") or "",
                "updated_at": _serialize_timestamp(row.get("updated_at")),
            }
    except pymysql.Error as exc:
        raise DatabaseConnectionError("Database error while loading preferences.") from exc
    finally:
        conn.close()


def upsert_user_preferences(
    user_id,
    preferred_sign_language=None,
    visual_alerts=None,
    high_contrast=None,
    large_text=None,
    avatar_data_url=None,
):
    """Insert or update a user's MySQL preferences row, preserving omitted fields."""
    current = get_user_preferences(user_id)
    next_prefs = {
        "preferred_sign_language": (
            preferred_sign_language
            if preferred_sign_language is not None
            else current["preferred_sign_language"]
        ),
        "visual_alerts": (
            bool(visual_alerts) if visual_alerts is not None else current["visual_alerts"]
        ),
        "high_contrast": (
            bool(high_contrast) if high_contrast is not None else current["high_contrast"]
        ),
        "large_text": (
            bool(large_text) if large_text is not None else current["large_text"]
        ),
        "avatar_data_url": (
            avatar_data_url if avatar_data_url is not None else current["avatar_data_url"]
        ),
    }

    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO `user_preferences`
                  (`user_id`, `preferred_sign_language`, `visual_alerts`,
                   `high_contrast`, `large_text`, `avatar_data_url`)
                VALUES (%s, %s, %s, %s, %s, %s)
                ON DUPLICATE KEY UPDATE
                  `preferred_sign_language` = VALUES(`preferred_sign_language`),
                  `visual_alerts` = VALUES(`visual_alerts`),
                  `high_contrast` = VALUES(`high_contrast`),
                  `large_text` = VALUES(`large_text`),
                  `avatar_data_url` = VALUES(`avatar_data_url`)
                """,
                (
                    int(user_id),
                    next_prefs["preferred_sign_language"],
                    int(next_prefs["visual_alerts"]),
                    int(next_prefs["high_contrast"]),
                    int(next_prefs["large_text"]),
                    next_prefs["avatar_data_url"],
                ),
            )
        conn.commit()
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while saving user preferences.") from exc
    finally:
        conn.close()

    return get_user_preferences(user_id)


def persist_revoked_token(jti, expires_at, user_id=None):
    """Store a logged-out JWT JTI persistently in MySQL and prune expired rows."""
    if not jti:
        return
    ensure_schema_initialized()
    now_ts = int(time.time())
    exp_ts = int(expires_at or (now_ts + 3600))
    uid = int(user_id) if user_id is not None and str(user_id).isdigit() else None

    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute("DELETE FROM `revoked_tokens` WHERE `expires_at` <= %s", (now_ts,))
            cursor.execute(
                """
                INSERT IGNORE INTO `revoked_tokens` (`jti`, `user_id`, `expires_at`)
                VALUES (%s, %s, %s)
                """,
                (str(jti)[:64], uid, exp_ts),
            )
        conn.commit()
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while revoking session token.") from exc
    finally:
        conn.close()


def is_token_revoked_in_db(jti):
    """Check whether a JWT JTI has been persistently revoked in MySQL."""
    if not jti:
        return False
    ensure_schema_initialized()
    now_ts = int(time.time())
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT 1 AS revoked
                FROM `revoked_tokens`
                WHERE `jti` = %s AND `expires_at` > %s
                LIMIT 1
                """,
                (str(jti)[:64], now_ts),
            )
            return cursor.fetchone() is not None
    except pymysql.Error as exc:
        raise DatabaseConnectionError("Database error while verifying token status.") from exc
    finally:
        conn.close()
