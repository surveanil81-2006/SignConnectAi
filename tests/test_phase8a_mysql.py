"""Integration tests for Phase 8A MySQL persistence and frontend-ready APIs."""

import sys
import time
import unittest
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.app import create_app  # noqa: E402
from backend.database.db import get_db_connection  # noqa: E402
from backend.database.migrate import run_additive_migrations  # noqa: E402


class Phase8AMySQLIntegrationTests(unittest.TestCase):
    """Test persistent JWT revocation, profile/password/preferences, learning, and emergency APIs."""

    @classmethod
    def setUpClass(cls):
        cls.migration_info = run_additive_migrations()

    def setUp(self):
        self.app = create_app()
        self.client = self.app.test_client()
        self.test_email = f"qa_phase8a_{int(time.time() * 1000)}@example.com"
        self.initial_password = "InitPass!2026"

        reg = self.client.post(
            "/api/auth/register",
            json={
                "full_name": "Phase8A Tester",
                "email": self.test_email,
                "password": self.initial_password,
                "confirm_password": self.initial_password,
            },
        )
        self.assertEqual(reg.status_code, 201)
        data = reg.get_json()
        self.token = data["token"]
        self.user_id = data["user"]["id"]

    def tearDown(self):
        # Clean up ONLY this test case's disposable user (cascades to child tables)
        conn = get_db_connection(use_database=True)
        try:
            with conn.cursor() as cursor:
                cursor.execute("DELETE FROM `users` WHERE `email` = %s", (self.test_email,))
            conn.commit()
        finally:
            conn.close()

    def _auth_headers(self, token=None):
        return {"Authorization": f"Bearer {token or self.token}"}

    def test_01_all_five_tables_exist(self):
        for expected in (
            "users",
            "revoked_tokens",
            "user_preferences",
            "learning_progress",
            "emergency_contacts",
        ):
            self.assertIn(expected, self.migration_info["tables"])

    def test_02_unauthenticated_endpoints_blocked(self):
        checks = [
            ("PUT", "/api/user/profile", {"full_name": "Nope"}),
            ("PUT", "/api/user/preferences", {"visual_alerts": False}),
            ("PUT", "/api/user/password", {"current_password": "a", "new_password": "b"}),
            ("GET", "/api/user/learning-progress", None),
            ("PUT", "/api/user/learning-progress", {"learned_ids": ["alpha-a"]}),
            ("DELETE", "/api/user/learning-progress", None),
            ("GET", "/api/user/emergency-contact", None),
            ("PUT", "/api/user/emergency-contact", {"user_name": "A", "contact_name": "B", "contact_phone": "9999999999"}),
            ("DELETE", "/api/user/emergency-contact", None),
        ]
        for method, path, body in checks:
            resp = self.client.open(path, method=method, json=body)
            self.assertEqual(resp.status_code, 401, f"{method} {path} should require JWT")

    def test_03_profile_update_preferences_and_password_change(self):
        # Update full name
        upd = self.client.put(
            "/api/user/profile",
            headers=self._auth_headers(),
            json={"full_name": "Phase8A Updated Name"},
        )
        self.assertEqual(upd.status_code, 200)
        self.assertEqual(upd.get_json()["user"]["full_name"], "Phase8A Updated Name")

        # Update preferences
        pref = self.client.put(
            "/api/user/preferences",
            headers=self._auth_headers(),
            json={
                "preferred_sign_language": "Fingerspelling A-Z",
                "visual_alerts": False,
                "high_contrast": True,
                "large_text": True,
            },
        )
        self.assertEqual(pref.status_code, 200)
        pref_data = pref.get_json()["preferences"]
        self.assertEqual(pref_data["preferred_sign_language"], "Fingerspelling A-Z")
        self.assertFalse(pref_data["visual_alerts"])
        self.assertTrue(pref_data["high_contrast"])
        self.assertTrue(pref_data["large_text"])

        # Reject invalid preference option
        bad_pref = self.client.put(
            "/api/user/preferences",
            headers=self._auth_headers(),
            json={"preferred_sign_language": "UnsupportedLang"},
        )
        self.assertEqual(bad_pref.status_code, 400)

        # Verify persisted via GET /api/user/profile
        prof = self.client.get("/api/user/profile", headers=self._auth_headers())
        self.assertEqual(prof.status_code, 200)
        prof_json = prof.get_json()
        self.assertEqual(prof_json["user"]["full_name"], "Phase8A Updated Name")
        self.assertEqual(prof_json["preferences"]["preferred_sign_language"], "Fingerspelling A-Z")
        self.assertTrue(prof_json["preferences"]["high_contrast"])

        # Wrong current password rejected
        wrong_pw = self.client.put(
            "/api/user/password",
            headers=self._auth_headers(),
            json={
                "current_password": "WrongPassword!1",
                "new_password": "NewStrongPass!2026",
                "confirm_password": "NewStrongPass!2026",
            },
        )
        self.assertEqual(wrong_pw.status_code, 401)

        # Valid password update succeeds
        new_pw = "NewStrongPass!2026"
        ok_pw = self.client.put(
            "/api/user/password",
            headers=self._auth_headers(),
            json={
                "current_password": self.initial_password,
                "new_password": new_pw,
                "confirm_password": new_pw,
            },
        )
        self.assertEqual(ok_pw.status_code, 200)

        # Old password rejected, new password works
        old_login = self.client.post(
            "/api/auth/login",
            json={"email": self.test_email, "password": self.initial_password},
        )
        self.assertEqual(old_login.status_code, 401)

        new_login = self.client.post(
            "/api/auth/login",
            json={"email": self.test_email, "password": new_pw},
        )
        self.assertEqual(new_login.status_code, 200)

    def test_04_learning_progress_mysql_sync_and_reset(self):
        r0 = self.client.get("/api/user/learning-progress", headers=self._auth_headers())
        self.assertEqual(r0.status_code, 200)
        self.assertEqual(r0.get_json()["learned_ids"], [])

        bad = self.client.put(
            "/api/user/learning-progress",
            headers=self._auth_headers(),
            json={"learned_ids": ["valid-id", "invalid space!"]},
        )
        self.assertEqual(bad.status_code, 400)

        saved = self.client.put(
            "/api/user/learning-progress",
            headers=self._auth_headers(),
            json={"learned_ids": ["alpha-c", "alpha-l", "word-hello", "alpha-c"]},
        )
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.get_json()["learned_ids"], ["alpha-c", "alpha-l", "word-hello"])

        loaded = self.client.get("/api/user/learning-progress", headers=self._auth_headers())
        self.assertEqual(loaded.get_json()["learned_ids"], ["alpha-c", "alpha-l", "word-hello"])

        cleared = self.client.delete("/api/user/learning-progress", headers=self._auth_headers())
        self.assertEqual(cleared.status_code, 200)
        self.assertEqual(cleared.get_json()["learned_ids"], [])

    def test_05_emergency_contact_mysql_sync_and_delete(self):
        empty = self.client.get("/api/user/emergency-contact", headers=self._auth_headers())
        self.assertEqual(empty.status_code, 200)
        self.assertIsNone(empty.get_json()["emergency_contact"])

        bad_phone = self.client.put(
            "/api/user/emergency-contact",
            headers=self._auth_headers(),
            json={"user_name": "Tester", "contact_name": "Family", "contact_phone": "123"},
        )
        self.assertEqual(bad_phone.status_code, 400)

        saved = self.client.put(
            "/api/user/emergency-contact",
            headers=self._auth_headers(),
            json={
                "user_name": "Phase8A Tester",
                "contact_name": "Trusted Contact",
                "contact_phone": "+91 98765 43210",
                "medical_info": "Uses ISL",
            },
        )
        self.assertEqual(saved.status_code, 200)
        ec = saved.get_json()["emergency_contact"]
        self.assertEqual(ec["contact_name"], "Trusted Contact")
        self.assertEqual(ec["medical_info"], "Uses ISL")

        loaded = self.client.get("/api/user/emergency-contact", headers=self._auth_headers())
        self.assertEqual(loaded.get_json()["emergency_contact"]["contact_phone"], "+91 98765 43210")

        deleted = self.client.delete("/api/user/emergency-contact", headers=self._auth_headers())
        self.assertEqual(deleted.status_code, 200)
        self.assertIsNone(deleted.get_json()["emergency_contact"])

    def test_06_persistent_mysql_jwt_revocation_across_app_restart(self):
        logout_resp = self.client.post("/api/auth/logout", headers=self._auth_headers())
        self.assertEqual(logout_resp.status_code, 200)

        # Simulate brand-new Flask server instance with empty process memory
        fresh_client = create_app().test_client()
        blocked = fresh_client.get("/api/user/profile", headers=self._auth_headers())
        self.assertEqual(blocked.status_code, 401)
        self.assertIn("logged out", blocked.get_json()["error"].lower())


if __name__ == "__main__":
    unittest.main()
