"""Security, authorization, cross-user ownership, and MySQL integrity tests for Phase 8B."""

import sys
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

import jwt

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.app import create_app  # noqa: E402
from backend.config import Config  # noqa: E402
from backend.controllers import auth_controller  # noqa: E402
from backend.database.db import get_db_connection  # noqa: E402


class Phase8BSecurityIntegrityTests(unittest.TestCase):
    """Verify multi-user isolation, IDOR rejection, token hardening, and DB constraints."""

    def setUp(self):
        self.app = create_app()
        self.client = self.app.test_client()
        ts = int(time.time() * 1000)
        self.email_a = f"qa_p8b_a_{ts}@example.com"
        self.email_b = f"qa_p8b_b_{ts}@example.com"
        self.pw = "SecPass!2026#"

        ra = self.client.post(
            "/api/auth/register",
            json={
                "full_name": "User Alpha",
                "email": self.email_a,
                "password": self.pw,
                "confirm_password": self.pw,
            },
        )
        rb = self.client.post(
            "/api/auth/register",
            json={
                "full_name": "User Beta",
                "email": self.email_b,
                "password": self.pw,
                "confirm_password": self.pw,
            },
        )
        self.assertEqual(ra.status_code, 201)
        self.assertEqual(rb.status_code, 201)
        self.token_a = ra.get_json()["token"]
        self.id_a = ra.get_json()["user"]["id"]
        self.token_b = rb.get_json()["token"]
        self.id_b = rb.get_json()["user"]["id"]

    def tearDown(self):
        conn = get_db_connection(use_database=True)
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM `users` WHERE `email` IN (%s, %s)",
                    (self.email_a, self.email_b),
                )
            conn.commit()
        finally:
            conn.close()

    def _hdr(self, token):
        return {"Authorization": f"Bearer {token}"}

    def test_01_database_foreign_keys_and_unique_constraints(self):
        conn = get_db_connection(use_database=True)
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT CONSTRAINT_NAME, TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME
                    FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
                    WHERE TABLE_SCHEMA = %s AND REFERENCED_TABLE_NAME = 'users'
                    """,
                    (Config.DB_NAME,),
                )
                fk_tables = {r["TABLE_NAME"] for r in cur.fetchall()}
                self.assertEqual(
                    fk_tables,
                    {
                        "revoked_tokens",
                        "user_preferences",
                        "learning_progress",
                        "emergency_contacts",
                        "translation_history",
                    },
                )

                cur.execute(
                    """
                    SELECT TABLE_NAME, INDEX_NAME
                    FROM INFORMATION_SCHEMA.STATISTICS
                    WHERE TABLE_SCHEMA = %s AND NON_UNIQUE = 0
                    """,
                    (Config.DB_NAME,),
                )
                uniq = {(r["TABLE_NAME"], r["INDEX_NAME"]) for r in cur.fetchall()}
                self.assertIn(("users", "uq_users_email"), uniq)
                self.assertIn(("revoked_tokens", "uq_revoked_tokens_jti"), uniq)
                self.assertIn(("user_preferences", "uq_user_preferences_user"), uniq)
                self.assertIn(("learning_progress", "uq_learning_progress_user_sign"), uniq)
                self.assertIn(("emergency_contacts", "uq_emergency_contacts_user"), uniq)
        finally:
            conn.close()

    def test_02_cross_user_isolation_and_idor_403_rejection(self):
        # User A creates data under own account
        self.client.put(
            "/api/user/preferences",
            headers=self._hdr(self.token_a),
            json={"preferred_sign_language": "Fingerspelling A-Z", "high_contrast": True},
        )
        self.client.put(
            "/api/user/learning-progress",
            headers=self._hdr(self.token_a),
            json={"learned_ids": ["alpha-c", "alpha-l"]},
        )
        self.client.put(
            "/api/user/emergency-contact",
            headers=self._hdr(self.token_a),
            json={
                "user_name": "User Alpha",
                "contact_name": "Alpha Guardian",
                "contact_phone": "+91 91111 22222",
                "medical_info": "Alpha only note",
            },
        )

        # User B sees NONE of User A's data
        prof_b = self.client.get("/api/user/profile", headers=self._hdr(self.token_b)).get_json()
        self.assertEqual(prof_b["user"]["id"], self.id_b)
        self.assertEqual(prof_b["preferences"]["preferred_sign_language"], "Indian Sign Language (ISL)")
        self.assertFalse(prof_b["preferences"]["high_contrast"])

        learn_b = self.client.get("/api/user/learning-progress", headers=self._hdr(self.token_b)).get_json()
        self.assertEqual(learn_b["learned_ids"], [])

        ec_b = self.client.get("/api/user/emergency-contact", headers=self._hdr(self.token_b)).get_json()
        self.assertIsNone(ec_b["emergency_contact"])

        # User B attempts IDOR against User A's ID -> all blocked with 403 Forbidden
        idor_calls = [
            ("GET", f"/api/user/profile?user_id={self.id_a}", None),
            ("PUT", "/api/user/profile", {"user_id": self.id_a, "full_name": "Hijacked"}),
            ("PUT", "/api/user/profile", {"email": self.email_a, "full_name": "User Beta"}),
            ("PUT", "/api/user/preferences", {"user_id": self.id_a, "high_contrast": False}),
            ("PUT", "/api/user/password", {"user_id": self.id_a, "current_password": self.pw, "new_password": "OtherPass!2026"}),
            ("GET", f"/api/user/learning-progress?user_id={self.id_a}", None),
            ("PUT", "/api/user/learning-progress", {"user_id": self.id_a, "learned_ids": []}),
            ("DELETE", f"/api/user/learning-progress?user_id={self.id_a}", None),
            ("GET", f"/api/user/emergency-contact?user_id={self.id_a}", None),
            ("PUT", "/api/user/emergency-contact", {"user_id": self.id_a, "user_name": "X", "contact_name": "Y", "contact_phone": "+91 90000 00000"}),
            ("DELETE", f"/api/user/emergency-contact?user_id={self.id_a}", None),
        ]
        for method, path, body in idor_calls:
            resp = self.client.open(path, method=method, headers=self._hdr(self.token_b), json=body)
            self.assertEqual(resp.status_code, 403, f"{method} {path} should forbid cross-user access")

        # Confirm User A's records remain completely unchanged
        ec_a = self.client.get("/api/user/emergency-contact", headers=self._hdr(self.token_a)).get_json()
        self.assertEqual(ec_a["emergency_contact"]["contact_name"], "Alpha Guardian")

    def test_03_token_security_missing_invalid_expired_and_persisted_logout(self):
        # Missing & invalid tokens -> 401
        self.assertEqual(self.client.get("/api/user/learning-progress").status_code, 401)
        self.assertEqual(
            self.client.get(
                "/api/user/emergency-contact",
                headers={"Authorization": "Bearer tampered.token.value"},
            ).status_code,
            401,
        )

        # Expired token -> 401
        expired_tok = jwt.encode(
            {
                "sub": str(self.id_a),
                "email": self.email_a,
                "jti": "expired_test_jti",
                "exp": int((datetime.now(timezone.utc) - timedelta(minutes=5)).timestamp()),
            },
            Config.JWT_SECRET_KEY,
            algorithm=Config.JWT_ALGORITHM,
        )
        self.assertEqual(
            self.client.get("/api/user/profile", headers=self._hdr(expired_tok)).status_code,
            401,
        )

        # Logout persisted in MySQL + cleared L1 memory + fresh Flask instance -> still rejected 401
        logout = self.client.post("/api/auth/logout", headers=self._hdr(self.token_a))
        self.assertEqual(logout.status_code, 200)
        auth_controller._revoked_tokens.clear()
        fresh_client = create_app().test_client()
        self.assertEqual(
            fresh_client.get("/api/user/profile", headers=self._hdr(self.token_a)).status_code,
            401,
        )

    def test_04_strict_validation_duplicates_oversized_and_sqli_safety(self):
        # Reject string 'false' where boolean expected
        bad_bool = self.client.put(
            "/api/user/preferences",
            headers=self._hdr(self.token_a),
            json={"visual_alerts": "false"},
        )
        self.assertEqual(bad_bool.status_code, 400)

        # Reject oversized full_name and medical_info
        self.assertEqual(
            self.client.put(
                "/api/user/profile",
                headers=self._hdr(self.token_a),
                json={"full_name": "A" * 121},
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.put(
                "/api/user/emergency-contact",
                headers=self._hdr(self.token_a),
                json={
                    "user_name": "Alpha",
                    "contact_name": "Contact",
                    "contact_phone": "+91 98765 43210",
                    "medical_info": "M" * 256,
                },
            ).status_code,
            400,
        )

        # Deduplicate repeated sign IDs without integrity error & prevent SQL injection
        sqli_name = "Alpha'; DROP TABLE users;--"
        ok_sqli_literal = self.client.put(
            "/api/user/profile",
            headers=self._hdr(self.token_a),
            json={"full_name": sqli_name},
        )
        self.assertEqual(ok_sqli_literal.status_code, 200)
        self.assertEqual(ok_sqli_literal.get_json()["user"]["full_name"], sqli_name)

        dedup = self.client.put(
            "/api/user/learning-progress",
            headers=self._hdr(self.token_a),
            json={"learned_ids": ["alpha-a", "alpha-a", "alpha-b", "alpha-a"]},
        )
        self.assertEqual(dedup.status_code, 200)
        self.assertEqual(dedup.get_json()["learned_ids"], ["alpha-a", "alpha-b"])


if __name__ == "__main__":
    unittest.main()
