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
    "preferred_language": "English",
    "text_size": "Medium",
    "notify_translation_alerts": True,
    "notify_learning_reminders": True,
    "notify_security_updates": True,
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
        "phone_number": user_row.get("phone_number") or "",
        "date_of_birth": user_row.get("date_of_birth") or "",
        "gender": user_row.get("gender") or "",
        "location": user_row.get("location") or "",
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
                SELECT `id`, `full_name`, `email`, `password_hash`,
                       `phone_number`, `date_of_birth`, `gender`, `location`,
                       `token_version`, `created_at`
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
                SELECT `id`, `full_name`, `email`,
                       `phone_number`, `date_of_birth`, `gender`, `location`, `created_at`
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


def find_user_auth_state_by_id(user_id):
    """Fetch public user profile plus current token_version for session validation."""
    ensure_schema_initialized()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT `id`, `full_name`, `email`,
                       `phone_number`, `date_of_birth`, `gender`, `location`,
                       `token_version`, `created_at`
                FROM `users`
                WHERE `id` = %s
                LIMIT 1
                """,
                (int(user_id),),
            )
            row = cursor.fetchone()
            if not row:
                return None, None
            return to_public_user(row), int(row.get("token_version") or 1)
    except pymysql.Error as exc:
        raise DatabaseConnectionError("Database error while validating user session.") from exc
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
    return update_user_profile(user_id, full_name=full_name)


def update_user_profile(
    user_id,
    full_name,
    phone_number=None,
    date_of_birth=None,
    gender=None,
    location=None,
):
    """Update editable personal profile columns in MySQL while preserving omitted fields."""
    ensure_schema_initialized()
    uid = int(user_id)
    set_clauses = ["`full_name` = %s"]
    params = [full_name]

    optional_fields = (
        ("phone_number", phone_number),
        ("date_of_birth", date_of_birth),
        ("gender", gender),
        ("location", location),
    )
    for col_name, col_val in optional_fields:
        if col_val is not None:
            set_clauses.append(f"`{col_name}` = %s")
            params.append(col_val)

    params.append(uid)
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                f"UPDATE `users` SET {', '.join(set_clauses)} WHERE `id` = %s",
                tuple(params),
            )
        conn.commit()
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while updating profile.") from exc
    finally:
        conn.close()
    return find_user_by_id(uid)


def update_user_password_hash(user_id, password_hash):
    """Persist a new password hash and rotate token_version to invalidate old sessions."""
    ensure_schema_initialized()
    uid = int(user_id)
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                UPDATE `users`
                SET `password_hash` = %s,
                    `token_version` = `token_version` + 1
                WHERE `id` = %s
                """,
                (password_hash, uid),
            )
            cursor.execute(
                "SELECT `token_version` FROM `users` WHERE `id` = %s LIMIT 1",
                (uid,),
            )
            row = cursor.fetchone()
        conn.commit()
        return int(row["token_version"]) if row else 1
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while updating password.") from exc
    finally:
        conn.close()


def delete_user_account(user_id):
    """Permanently delete a user and all related records inside a single transaction."""
    ensure_schema_initialized()
    uid = int(user_id)
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            for child_table in (
                "translation_history",
                "learning_progress",
                "emergency_contacts",
                "user_preferences",
                "revoked_tokens",
            ):
                cursor.execute(f"DELETE FROM `{child_table}` WHERE `user_id` = %s", (uid,))
            cursor.execute("DELETE FROM `users` WHERE `id` = %s", (uid,))
            deleted = cursor.rowcount > 0
        conn.commit()
        return deleted
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while deleting account.") from exc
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
                SELECT `preferred_sign_language`, `preferred_language`, `text_size`,
                       `notify_translation_alerts`, `notify_learning_reminders`,
                       `notify_security_updates`, `visual_alerts`, `high_contrast`,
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
                "preferred_language": row.get("preferred_language")
                or DEFAULT_PREFERENCES["preferred_language"],
                "text_size": row.get("text_size") or DEFAULT_PREFERENCES["text_size"],
                "notify_translation_alerts": bool(row.get("notify_translation_alerts", 1)),
                "notify_learning_reminders": bool(row.get("notify_learning_reminders", 1)),
                "notify_security_updates": bool(row.get("notify_security_updates", 1)),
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
    preferred_language=None,
    text_size=None,
    notify_translation_alerts=None,
    notify_learning_reminders=None,
    notify_security_updates=None,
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
        "preferred_language": (
            preferred_language
            if preferred_language is not None
            else current["preferred_language"]
        ),
        "text_size": (
            text_size if text_size is not None else current["text_size"]
        ),
        "notify_translation_alerts": (
            bool(notify_translation_alerts)
            if notify_translation_alerts is not None
            else current["notify_translation_alerts"]
        ),
        "notify_learning_reminders": (
            bool(notify_learning_reminders)
            if notify_learning_reminders is not None
            else current["notify_learning_reminders"]
        ),
        "notify_security_updates": (
            bool(notify_security_updates)
            if notify_security_updates is not None
            else current["notify_security_updates"]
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
                  (`user_id`, `preferred_sign_language`, `preferred_language`,
                   `text_size`, `notify_translation_alerts`, `notify_learning_reminders`,
                   `notify_security_updates`, `visual_alerts`, `high_contrast`,
                   `large_text`, `avatar_data_url`)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                ON DUPLICATE KEY UPDATE
                  `preferred_sign_language` = VALUES(`preferred_sign_language`),
                  `preferred_language` = VALUES(`preferred_language`),
                  `text_size` = VALUES(`text_size`),
                  `notify_translation_alerts` = VALUES(`notify_translation_alerts`),
                  `notify_learning_reminders` = VALUES(`notify_learning_reminders`),
                  `notify_security_updates` = VALUES(`notify_security_updates`),
                  `visual_alerts` = VALUES(`visual_alerts`),
                  `high_contrast` = VALUES(`high_contrast`),
                  `large_text` = VALUES(`large_text`),
                  `avatar_data_url` = VALUES(`avatar_data_url`)
                """,
                (
                    int(user_id),
                    next_prefs["preferred_sign_language"],
                    next_prefs["preferred_language"],
                    next_prefs["text_size"],
                    int(next_prefs["notify_translation_alerts"]),
                    int(next_prefs["notify_learning_reminders"]),
                    int(next_prefs["notify_security_updates"]),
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
