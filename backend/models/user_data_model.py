"""
MySQL persistence helpers for user learning progress and emergency contacts.
Uses parameterized queries strictly scoped to authenticated `user_id`.
"""

import pymysql

from backend.database.db import (
    DatabaseConnectionError,
    ensure_schema_initialized,
    get_db_connection,
)
from backend.models.user_model import _serialize_timestamp


def get_learning_progress(user_id):
    """Return sorted list of learned sign IDs persisted for an authenticated user."""
    ensure_schema_initialized()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT `sign_id`
                FROM `learning_progress`
                WHERE `user_id` = %s
                ORDER BY `id` ASC
                """,
                (int(user_id),),
            )
            rows = cursor.fetchall()
            return [row["sign_id"] for row in rows]
    except pymysql.Error as exc:
        raise DatabaseConnectionError("Database error while loading learning progress.") from exc
    finally:
        conn.close()


def sync_learning_progress(user_id, learned_ids):
    """Persist a user's exact learned sign ID list atomically in MySQL."""
    ensure_schema_initialized()
    uid = int(user_id)
    unique_ids = []
    seen = set()
    for item in learned_ids:
        if item not in seen:
            seen.add(item)
            unique_ids.append(item)

    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute("DELETE FROM `learning_progress` WHERE `user_id` = %s", (uid,))
            if unique_ids:
                cursor.executemany(
                    "INSERT INTO `learning_progress` (`user_id`, `sign_id`) VALUES (%s, %s)",
                    [(uid, sign_id) for sign_id in unique_ids],
                )
        conn.commit()
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while saving learning progress.") from exc
    finally:
        conn.close()
    return unique_ids


def clear_learning_progress(user_id):
    """Remove all saved learning progress rows for a given user."""
    ensure_schema_initialized()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute("DELETE FROM `learning_progress` WHERE `user_id` = %s", (int(user_id),))
        conn.commit()
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while resetting learning progress.") from exc
    finally:
        conn.close()


def get_emergency_contact(user_id):
    """Fetch an authenticated user's saved emergency contact card or None."""
    ensure_schema_initialized()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT `user_name`, `contact_name`, `contact_phone`, `medical_info`, `updated_at`
                FROM `emergency_contacts`
                WHERE `user_id` = %s
                LIMIT 1
                """,
                (int(user_id),),
            )
            row = cursor.fetchone()
            if not row:
                return None
            return {
                "user_name": row["user_name"],
                "contact_name": row["contact_name"],
                "contact_phone": row["contact_phone"],
                "medical_info": row.get("medical_info") or "",
                "updated_at": _serialize_timestamp(row.get("updated_at")),
            }
    except pymysql.Error as exc:
        raise DatabaseConnectionError("Database error while loading emergency contact.") from exc
    finally:
        conn.close()


def upsert_emergency_contact(user_id, user_name, contact_name, contact_phone, medical_info=""):
    """Insert or update an authenticated user's emergency contact record in MySQL."""
    ensure_schema_initialized()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO `emergency_contacts`
                  (`user_id`, `user_name`, `contact_name`, `contact_phone`, `medical_info`)
                VALUES (%s, %s, %s, %s, %s)
                ON DUPLICATE KEY UPDATE
                  `user_name` = VALUES(`user_name`),
                  `contact_name` = VALUES(`contact_name`),
                  `contact_phone` = VALUES(`contact_phone`),
                  `medical_info` = VALUES(`medical_info`)
                """,
                (int(user_id), user_name, contact_name, contact_phone, medical_info),
            )
        conn.commit()
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while saving emergency contact.") from exc
    finally:
        conn.close()
    return get_emergency_contact(user_id)


def delete_emergency_contact(user_id):
    """Delete an authenticated user's emergency contact record from MySQL."""
    ensure_schema_initialized()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute("DELETE FROM `emergency_contacts` WHERE `user_id` = %s", (int(user_id),))
        conn.commit()
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while clearing emergency contact.") from exc
    finally:
        conn.close()
