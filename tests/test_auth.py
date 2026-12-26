"""
Automated tests for SignConnect AI authentication, registration, JWT,
protected user profile, and logout workflows.

Uses Flask's test_client() with an isolated in-memory SQLite compatibility
connection so all 12 required scenarios execute cleanly without requiring
live MySQL credentials or modifying real database tables.
"""

import sqlite3
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import jwt
import pymysql

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.app import create_app
from backend.config import Config
from backend.controllers import auth_controller
from backend.database import db as db_module
from backend.models import user_model


class _CompatCursor:
    """Wrap sqlite3 cursor to support PyMySQL DictCursor and %s placeholders."""

    def __init__(self, sqlite_cursor):
        self._cur = sqlite_cursor
        self.lastrowid = 0

    def execute(self, sql, params=None):
        adapted = sql.replace("%s", "?").replace("INSERT IGNORE INTO", "INSERT OR IGNORE INTO")
        try:
            if params is not None:
                self._cur.execute(adapted, params)
            else:
                self._cur.execute(adapted)
        except sqlite3.IntegrityError as exc:
            raise pymysql.err.IntegrityError(1062, str(exc)) from exc
        self.lastrowid = self._cur.lastrowid

    def fetchone(self):
        row = self._cur.fetchone()
        return dict(row) if row is not None else None

    def fetchall(self):
        return [dict(r) for r in self._cur.fetchall()]

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        self._cur.close()


class _CompatConnection:
    """Wrap an in-memory sqlite3 connection with PyMySQL-compatible methods."""

    def __init__(self, sqlite_conn):
        self._conn = sqlite_conn

    def cursor(self):
        return _CompatCursor(self._conn.cursor())

    def commit(self):
        self._conn.commit()

    def rollback(self):
        self._conn.rollback()

    def close(self):
        # Keep the shared in-memory DB alive across test requests; torn down explicitly
        pass


class AuthWorkflowTests(unittest.TestCase):
    """End-to-end test suite for all 12 authentication and profile scenarios."""

    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.app.testing = True

    def setUp(self):
        self.sqlite_conn = sqlite3.connect(":memory:")
        self.sqlite_conn.row_factory = sqlite3.Row
        self.sqlite_conn.execute(
            """
            CREATE TABLE users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                phone_number TEXT NOT NULL DEFAULT '',
                date_of_birth TEXT NOT NULL DEFAULT '',
                gender TEXT NOT NULL DEFAULT '',
                location TEXT NOT NULL DEFAULT '',
                token_version INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        self.sqlite_conn.execute(
            """
            CREATE TABLE revoked_tokens (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                jti TEXT NOT NULL UNIQUE,
                user_id INTEGER NULL,
                expires_at INTEGER NOT NULL,
                revoked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        self.sqlite_conn.execute(
            """
            CREATE TABLE user_preferences (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL UNIQUE,
                preferred_sign_language TEXT NOT NULL DEFAULT 'Indian Sign Language (ISL)',
                preferred_language TEXT NOT NULL DEFAULT 'English',
                text_size TEXT NOT NULL DEFAULT 'Medium',
                notify_translation_alerts INTEGER NOT NULL DEFAULT 1,
                notify_learning_reminders INTEGER NOT NULL DEFAULT 1,
                notify_security_updates INTEGER NOT NULL DEFAULT 1,
                visual_alerts INTEGER NOT NULL DEFAULT 1,
                high_contrast INTEGER NOT NULL DEFAULT 0,
                large_text INTEGER NOT NULL DEFAULT 0,
                avatar_data_url TEXT NULL,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        self.sqlite_conn.commit()

        self.db_patcher = patch.object(
            user_model,
            "get_db_connection",
            side_effect=lambda use_database=True: _CompatConnection(self.sqlite_conn),
        )
        self.schema_patcher = patch.object(
            user_model,
            "ensure_schema_initialized",
            return_value=None,
        )
        self.db_patcher.start()
        self.schema_patcher.start()
        auth_controller._revoked_tokens.clear()
        self.client = self.app.test_client()

    def tearDown(self):
        self.db_patcher.stop()
        self.schema_patcher.stop()
        self.sqlite_conn.close()

    def _register_sample_user(self, email="aarav@example.com", password="Password123"):
        return self.client.post(
            "/api/auth/register",
            json={
                "full_name": "Aarav Sharma",
                "email": email,
                "password": password,
                "confirm_password": password,
            },
        )

    def test_01_successful_registration(self):
        resp = self._register_sample_user()
        data = resp.get_json()
        self.assertEqual(resp.status_code, 201)
        self.assertTrue(data["success"])
        self.assertIn("token", data)
        self.assertEqual(data["user"]["email"], "aarav@example.com")
        self.assertNotIn("password_hash", data["user"])

        row = self.sqlite_conn.execute(
            "SELECT password_hash FROM users WHERE email = ?", ("aarav@example.com",)
        ).fetchone()
        self.assertIsNotNone(row)
        self.assertNotEqual(row["password_hash"], "Password123")

    def test_02_duplicate_email_registration(self):
        self._register_sample_user()
        resp = self._register_sample_user()
        data = resp.get_json()
        self.assertEqual(resp.status_code, 409)
        self.assertFalse(data["success"])

    def test_03_invalid_email(self):
        resp = self.client.post(
            "/api/auth/register",
            json={
                "full_name": "Test User",
                "email": "not-an-email",
                "password": "Password123",
                "confirm_password": "Password123",
            },
        )
        self.assertEqual(resp.status_code, 400)
        self.assertFalse(resp.get_json()["success"])

    def test_04_empty_fields(self):
        reg_resp = self.client.post(
            "/api/auth/register",
            json={"full_name": "  ", "email": "", "password": "", "confirm_password": ""},
        )
        login_resp = self.client.post(
            "/api/auth/login",
            json={"email": "", "password": ""},
        )
        self.assertEqual(reg_resp.status_code, 400)
        self.assertEqual(login_resp.status_code, 400)

    def test_05_password_mismatch(self):
        resp = self.client.post(
            "/api/auth/register",
            json={
                "full_name": "Aarav Sharma",
                "email": "mismatch@example.com",
                "password": "Password123",
                "confirm_password": "Password456",
            },
        )
        data = resp.get_json()
        self.assertEqual(resp.status_code, 400)
        self.assertIn("match", data["error"].lower())

    def test_06_successful_login(self):
        self._register_sample_user()
        resp = self.client.post(
            "/api/auth/login",
            json={"email": "AARAV@example.com", "password": "Password123"},
        )
        data = resp.get_json()
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(data["success"])
        self.assertIn("token", data)
        self.assertNotIn("password_hash", data["user"])

    def test_07_incorrect_password(self):
        self._register_sample_user()
        resp = self.client.post(
            "/api/auth/login",
            json={"email": "aarav@example.com", "password": "WrongPassword99"},
        )
        self.assertEqual(resp.status_code, 401)
        self.assertFalse(resp.get_json()["success"])

    def test_08_login_unregistered_email(self):
        resp = self.client.post(
            "/api/auth/login",
            json={"email": "nobody@example.com", "password": "Password123"},
        )
        self.assertEqual(resp.status_code, 401)
        self.assertFalse(resp.get_json()["success"])

    def test_09_profile_access_after_login(self):
        self._register_sample_user()
        login_data = self.client.post(
            "/api/auth/login",
            json={"email": "aarav@example.com", "password": "Password123"},
        ).get_json()
        token = login_data["token"]
        prof_resp = self.client.get(
            "/api/user/profile",
            headers={"Authorization": f"Bearer {token}"},
        )
        prof_data = prof_resp.get_json()
        self.assertEqual(prof_resp.status_code, 200)
        self.assertTrue(prof_data["success"])
        self.assertEqual(prof_data["user"]["email"], "aarav@example.com")
        self.assertNotIn("password_hash", prof_data["user"])

    def test_10_profile_access_without_authentication(self):
        no_hdr = self.client.get("/api/user/profile")
        bad_hdr = self.client.get(
            "/api/user/profile",
            headers={"Authorization": "Bearer invalid.jwt.token"},
        )
        self.assertEqual(no_hdr.status_code, 401)
        self.assertEqual(bad_hdr.status_code, 401)

    def test_11_logout_revokes_token(self):
        self._register_sample_user()
        token = self.client.post(
            "/api/auth/login",
            json={"email": "aarav@example.com", "password": "Password123"},
        ).get_json()["token"]

        logout_resp = self.client.post(
            "/api/auth/logout",
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(logout_resp.status_code, 200)
        self.assertTrue(logout_resp.get_json()["success"])

        # Replaying revoked token on protected profile must fail with 401
        prof_after = self.client.get(
            "/api/user/profile",
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(prof_after.status_code, 401)

    def test_12_login_after_logout(self):
        self._register_sample_user()
        token1 = self.client.post(
            "/api/auth/login",
            json={"email": "aarav@example.com", "password": "Password123"},
        ).get_json()["token"]
        self.client.post("/api/auth/logout", headers={"Authorization": f"Bearer {token1}"})

        login2 = self.client.post(
            "/api/auth/login",
            json={"email": "aarav@example.com", "password": "Password123"},
        )
        token2 = login2.get_json()["token"]
        self.assertEqual(login2.status_code, 200)
        self.assertNotEqual(token1, token2)

        prof_resp = self.client.get(
            "/api/user/profile",
            headers={"Authorization": f"Bearer {token2}"},
        )
        self.assertEqual(prof_resp.status_code, 200)

    def test_13_expired_token_rejected(self):
        reg = self._register_sample_user().get_json()
        user_id = str(reg["user"]["id"])
        past = datetime.now(timezone.utc) - timedelta(minutes=10)
        expired_token = jwt.encode(
            {
                "sub": user_id,
                "email": "aarav@example.com",
                "jti": "expiredjti123",
                "iat": int((past - timedelta(minutes=5)).timestamp()),
                "exp": int(past.timestamp()),
            },
            Config.JWT_SECRET_KEY,
            algorithm=Config.JWT_ALGORITHM,
        )
        resp = self.client.get(
            "/api/user/profile",
            headers={"Authorization": f"Bearer {expired_token}"},
        )
        data = resp.get_json()
        self.assertEqual(resp.status_code, 401)
        self.assertIn("expired", data["error"].lower())

    def test_14_non_bearer_wrong_secret_and_double_logout_rejected(self):
        reg = self._register_sample_user().get_json()
        token = reg["token"]

        non_bearer = self.client.get(
            "/api/user/profile",
            headers={"Authorization": f"Basic {token}"},
        )
        wrong_sig = jwt.encode(
            {
                "sub": str(reg["user"]["id"]),
                "email": "aarav@example.com",
                "jti": "wrongsig123",
                "exp": int((datetime.now(timezone.utc) + timedelta(minutes=5)).timestamp()),
            },
            "completely-wrong-signing-key",
            algorithm="HS256",
        )
        wrong_sig_resp = self.client.get(
            "/api/user/profile",
            headers={"Authorization": f"Bearer {wrong_sig}"},
        )
        self.assertEqual(non_bearer.status_code, 401)
        self.assertEqual(wrong_sig_resp.status_code, 401)

        first_logout = self.client.post(
            "/api/auth/logout",
            headers={"Authorization": f"Bearer {token}"},
        )
        second_logout = self.client.post(
            "/api/auth/logout",
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(first_logout.status_code, 200)
        self.assertEqual(second_logout.status_code, 401)


if __name__ == "__main__":
    unittest.main(verbosity=2)
