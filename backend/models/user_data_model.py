"""
MySQL persistence helpers for user learning progress and emergency contacts.
Uses parameterized queries strictly scoped to authenticated `user_id`.
"""

import json
import uuid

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


def _normalize_contact_entry(entry, fallback_id="c-primary"):
    if not isinstance(entry, dict):
        return None
    name = str(entry.get("contact_name") or "").strip()
    phone = str(entry.get("contact_phone") or "").strip()
    rel = str(entry.get("relationship") or "Trusted Contact").strip() or "Trusted Contact"
    cid = str(entry.get("id") or fallback_id).strip() or fallback_id
    if not name or not phone:
        return None
    return {
        "id": cid[:40],
        "contact_name": name[:120],
        "relationship": rel[:60],
        "contact_phone": phone[:32],
    }


def _parse_contacts_json(row):
    """Extract normalized multi-contact list from a `emergency_contacts` DB row."""
    if not row:
        return []
    raw_json = row.get("contacts_json")
    parsed = []
    if raw_json:
        try:
            items = json.loads(raw_json)
            if isinstance(items, list):
                for idx, item in enumerate(items):
                    normalized = _normalize_contact_entry(item, fallback_id=f"c-{idx + 1}")
                    if normalized:
                        parsed.append(normalized)
        except (TypeError, ValueError):
            parsed = []
    if not parsed and row.get("contact_name") and row.get("contact_phone"):
        fallback = _normalize_contact_entry(
            {
                "id": "c-primary",
                "contact_name": row["contact_name"],
                "relationship": "Trusted Contact",
                "contact_phone": row["contact_phone"],
            }
        )
        if fallback:
            parsed.append(fallback)
    return parsed


def get_emergency_contact(user_id):
    """Fetch an authenticated user's primary saved emergency contact card or None."""
    ensure_schema_initialized()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT `user_name`, `contact_name`, `contact_phone`, `medical_info`, `contacts_json`, `updated_at`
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
    uid = int(user_id)
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                "SELECT `contacts_json` FROM `emergency_contacts` WHERE `user_id` = %s LIMIT 1",
                (uid,),
            )
            existing_row = cursor.fetchone()
            existing_contacts = _parse_contacts_json(existing_row)
            primary_entry = {
                "id": existing_contacts[0]["id"] if existing_contacts else "c-primary",
                "contact_name": contact_name,
                "relationship": existing_contacts[0]["relationship"] if existing_contacts else "Trusted Contact",
                "contact_phone": contact_phone,
            }
            updated_contacts = [primary_entry] + existing_contacts[1:] if existing_contacts else [primary_entry]
            contacts_payload = json.dumps(updated_contacts)

            cursor.execute(
                """
                INSERT INTO `emergency_contacts`
                  (`user_id`, `user_name`, `contact_name`, `contact_phone`, `medical_info`, `contacts_json`)
                VALUES (%s, %s, %s, %s, %s, %s)
                ON DUPLICATE KEY UPDATE
                  `user_name` = VALUES(`user_name`),
                  `contact_name` = VALUES(`contact_name`),
                  `contact_phone` = VALUES(`contact_phone`),
                  `medical_info` = VALUES(`medical_info`),
                  `contacts_json` = VALUES(`contacts_json`)
                """,
                (uid, user_name, contact_name, contact_phone, medical_info, contacts_payload),
            )
        conn.commit()
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while saving emergency contact.") from exc
    finally:
        conn.close()
    return get_emergency_contact(user_id)


def list_emergency_contacts(user_id):
    """Return the authenticated user's complete list of saved emergency contacts from MySQL."""
    ensure_schema_initialized()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT `user_name`, `contact_name`, `contact_phone`, `medical_info`, `contacts_json`, `updated_at`
                FROM `emergency_contacts`
                WHERE `user_id` = %s
                LIMIT 1
                """,
                (int(user_id),),
            )
            row = cursor.fetchone()
            return _parse_contacts_json(row)
    except pymysql.Error as exc:
        raise DatabaseConnectionError("Database error while loading emergency contacts.") from exc
    finally:
        conn.close()


def add_emergency_contact(user_id, user_name, contact_name, relationship, contact_phone):
    """Append a validated emergency contact to the authenticated user's MySQL record."""
    ensure_schema_initialized()
    uid = int(user_id)
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT `user_name`, `contact_name`, `contact_phone`, `medical_info`, `contacts_json`
                FROM `emergency_contacts`
                WHERE `user_id` = %s
                LIMIT 1
                """,
                (uid,),
            )
            row = cursor.fetchone()
            contacts = _parse_contacts_json(row)
            if len(contacts) >= 15:
                raise ValueError("Maximum limit of 15 emergency contacts reached.")

            new_entry = {
                "id": f"c-{uuid.uuid4().hex[:10]}",
                "contact_name": contact_name,
                "relationship": relationship,
                "contact_phone": contact_phone,
            }
            contacts.append(new_entry)
            primary = contacts[0]
            resolved_user_name = (row["user_name"] if row and row.get("user_name") else user_name)[:120]
            resolved_medical = (row.get("medical_info") or "") if row else ""
            cursor.execute(
                """
                INSERT INTO `emergency_contacts`
                  (`user_id`, `user_name`, `contact_name`, `contact_phone`, `medical_info`, `contacts_json`)
                VALUES (%s, %s, %s, %s, %s, %s)
                ON DUPLICATE KEY UPDATE
                  `user_name` = VALUES(`user_name`),
                  `contact_name` = VALUES(`contact_name`),
                  `contact_phone` = VALUES(`contact_phone`),
                  `contacts_json` = VALUES(`contacts_json`)
                """,
                (
                    uid,
                    resolved_user_name,
                    primary["contact_name"],
                    primary["contact_phone"],
                    resolved_medical,
                    json.dumps(contacts),
                ),
            )
        conn.commit()
        return {"contact": new_entry, "contacts": contacts}
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while adding emergency contact.") from exc
    finally:
        conn.close()


def update_emergency_contact_item(user_id, contact_id, contact_name, relationship, contact_phone):
    """Update a specific emergency contact owned by `user_id`. Returns None if not found."""
    ensure_schema_initialized()
    uid = int(user_id)
    target_id = str(contact_id or "").strip()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT `user_name`, `contact_name`, `contact_phone`, `medical_info`, `contacts_json`
                FROM `emergency_contacts`
                WHERE `user_id` = %s
                LIMIT 1
                """,
                (uid,),
            )
            row = cursor.fetchone()
            contacts = _parse_contacts_json(row)
            updated_entry = None
            for item in contacts:
                if item["id"] == target_id:
                    item["contact_name"] = contact_name
                    item["relationship"] = relationship
                    item["contact_phone"] = contact_phone
                    updated_entry = dict(item)
                    break

            if updated_entry is None:
                return None

            primary = contacts[0]
            cursor.execute(
                """
                UPDATE `emergency_contacts`
                SET `contact_name` = %s,
                    `contact_phone` = %s,
                    `contacts_json` = %s
                WHERE `user_id` = %s
                """,
                (
                    primary["contact_name"],
                    primary["contact_phone"],
                    json.dumps(contacts),
                    uid,
                ),
            )
        conn.commit()
        return {"contact": updated_entry, "contacts": contacts}
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while updating emergency contact.") from exc
    finally:
        conn.close()


def delete_emergency_contact_item(user_id, contact_id):
    """Delete a specific emergency contact owned by `user_id`. Returns remaining list or None."""
    ensure_schema_initialized()
    uid = int(user_id)
    target_id = str(contact_id or "").strip()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT `user_name`, `contact_name`, `contact_phone`, `medical_info`, `contacts_json`
                FROM `emergency_contacts`
                WHERE `user_id` = %s
                LIMIT 1
                """,
                (uid,),
            )
            row = cursor.fetchone()
            contacts = _parse_contacts_json(row)
            remaining = [item for item in contacts if item["id"] != target_id]
            if len(remaining) == len(contacts):
                return None

            if not remaining:
                cursor.execute("DELETE FROM `emergency_contacts` WHERE `user_id` = %s", (uid,))
            else:
                primary = remaining[0]
                cursor.execute(
                    """
                    UPDATE `emergency_contacts`
                    SET `contact_name` = %s,
                        `contact_phone` = %s,
                        `contacts_json` = %s
                    WHERE `user_id` = %s
                    """,
                    (
                        primary["contact_name"],
                        primary["contact_phone"],
                        json.dumps(remaining),
                        uid,
                    ),
                )
        conn.commit()
        return remaining
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while deleting emergency contact.") from exc
    finally:
        conn.close()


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


def _serialize_history_row(row):
    return {
        "id": int(row["id"]),
        "translation_type": row["translation_type"],
        "original_input": row["original_input"],
        "translated_output": row["translated_output"],
        "language": row["language"],
        "status": row["status"],
        "created_at": _serialize_timestamp(row.get("created_at")),
    }


def list_translation_history(
    user_id,
    translation_type=None,
    language=None,
    search_query=None,
    date_range=None,
    limit=200,
):
    """
    Fetch translation history records and aggregate counts strictly for `user_id`.
    Applies optional type, language, date_range, and search filters using parameterized SQL.
    """
    ensure_schema_initialized()
    uid = int(user_id)
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT
                  COUNT(*) AS total_count,
                  SUM(CASE WHEN `translation_type` = 'Sign-to-Text' THEN 1 ELSE 0 END) AS sign_to_text_count,
                  SUM(CASE WHEN `translation_type` = 'Speech-to-Text' THEN 1 ELSE 0 END) AS speech_to_text_count,
                  SUM(CASE WHEN `translation_type` = 'Text-to-Speech' THEN 1 ELSE 0 END) AS text_to_speech_count,
                  SUM(CASE WHEN `translation_type` = 'Text-to-Sign' THEN 1 ELSE 0 END) AS text_to_sign_count,
                  SUM(CASE WHEN `translation_type` = 'Two-Way' THEN 1 ELSE 0 END) AS two_way_count
                FROM `translation_history`
                WHERE `user_id` = %s
                """,
                (uid,),
            )
            agg = cursor.fetchone() or {}
            stats = {
                "total": int(agg.get("total_count") or 0),
                "sign_to_text": int(agg.get("sign_to_text_count") or 0),
                "speech_to_text": int(agg.get("speech_to_text_count") or 0),
                "text_to_speech": int(agg.get("text_to_speech_count") or 0),
                "text_to_sign": int(agg.get("text_to_sign_count") or 0),
                "two_way": int(agg.get("two_way_count") or 0),
            }

            clauses = ["`user_id` = %s"]
            params = [uid]

            if translation_type and translation_type != "all":
                clauses.append("`translation_type` = %s")
                params.append(translation_type)

            if language and language != "all":
                clauses.append("`language` LIKE %s")
                params.append(f"%{language}%")

            if search_query:
                like_term = f"%{search_query}%"
                clauses.append("(`original_input` LIKE %s OR `translated_output` LIKE %s)")
                params.extend([like_term, like_term])

            if date_range == "today":
                clauses.append("DATE(`created_at`) = CURDATE()")
            elif date_range == "7d":
                clauses.append("`created_at` >= DATE_SUB(NOW(), INTERVAL 7 DAY)")
            elif date_range == "30d":
                clauses.append("`created_at` >= DATE_SUB(NOW(), INTERVAL 30 DAY)")

            safe_limit = max(1, min(int(limit or 200), 500))
            sql = (
                "SELECT `id`, `translation_type`, `original_input`, `translated_output`, "
                "`language`, `status`, `created_at` "
                "FROM `translation_history` "
                f"WHERE {' AND '.join(clauses)} "
                "ORDER BY `created_at` DESC, `id` DESC "
                "LIMIT %s"
            )
            params.append(safe_limit)
            cursor.execute(sql, tuple(params))
            rows = cursor.fetchall() or []
            return [_serialize_history_row(r) for r in rows], stats
    except pymysql.Error as exc:
        raise DatabaseConnectionError("Database error while loading translation history.") from exc
    finally:
        conn.close()


def create_translation_history_record(
    user_id,
    translation_type,
    original_input,
    translated_output,
    language,
    status="Completed",
):
    """Insert a verified translation history entry for an authenticated user."""
    ensure_schema_initialized()
    uid = int(user_id)
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO `translation_history`
                  (`user_id`, `translation_type`, `original_input`, `translated_output`, `language`, `status`)
                VALUES (%s, %s, %s, %s, %s, %s)
                """,
                (uid, translation_type, original_input, translated_output, language, status),
            )
            record_id = cursor.lastrowid
        conn.commit()

        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT `id`, `translation_type`, `original_input`, `translated_output`,
                       `language`, `status`, `created_at`
                FROM `translation_history`
                WHERE `id` = %s AND `user_id` = %s
                LIMIT 1
                """,
                (record_id, uid),
            )
            row = cursor.fetchone()
            return _serialize_history_row(row) if row else None
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while saving translation history record.") from exc
    finally:
        conn.close()


def delete_translation_history_record(user_id, record_id):
    """Delete a single history row only if owned by `user_id`. Returns True if deleted."""
    ensure_schema_initialized()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                "DELETE FROM `translation_history` WHERE `id` = %s AND `user_id` = %s",
                (int(record_id), int(user_id)),
            )
            deleted = cursor.rowcount > 0
        conn.commit()
        return deleted
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while deleting translation history record.") from exc
    finally:
        conn.close()


def clear_translation_history(user_id):
    """Delete all translation history records belonging to `user_id`."""
    ensure_schema_initialized()
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                "DELETE FROM `translation_history` WHERE `user_id` = %s",
                (int(user_id),),
            )
            deleted_count = int(cursor.rowcount or 0)
        conn.commit()
        return deleted_count
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError("Database error while clearing translation history.") from exc
    finally:
        conn.close()
