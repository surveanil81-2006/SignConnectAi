"""Live MySQL integration and security tests for Stitch My Profile APIs."""

import unittest
import uuid

from backend.app import create_app
from backend.database.db import get_db_connection


class ProfileManagementSecurityTests(unittest.TestCase):
    """Test personal info CRUD, preferences, session invalidation, and safe account deletion."""

    @classmethod
    def setUpClass(cls):
        cls.app = create_app()
        cls.client = cls.app.test_client()
        cls.created_emails = []

    @classmethod
    def tearDownClass(cls):
        if not cls.created_emails:
            return
        with get_db_connection() as conn:
            with conn.cursor() as cur:
                for email in cls.created_emails:
                    cur.execute("DELETE FROM users WHERE email = %s", (email,))
            conn.commit()

    def _register_and_login(self, label):
        email = f"qa_prof_{label}_{uuid.uuid4().hex[:8]}@example.com"
        pw = "ProfilePass!2026"
        self.created_emails.append(email)

        reg = self.client.post(
            "/api/auth/register",
            json={
                "full_name": f"Profile QA {label}",
                "email": email,
                "password": pw,
                "confirm_password": pw,
            },
        )
        self.assertEqual(reg.status_code, 201)

        login = self.client.post("/api/auth/login", json={"email": email, "password": pw})
        self.assertEqual(login.status_code, 200)
        data = login.get_json()
        return data["token"], data["user"]["id"], email, pw

    def test_01_personal_information_update_validation_and_persistence(self):
        token, _, _, _ = self._register_and_login("info")
        headers = {"Authorization": f"Bearer {token}"}

        # Invalid phone rejected
        self.assertEqual(
            self.client.put(
                "/api/user/profile",
                headers=headers,
                json={"full_name": "Valid Name", "phone_number": "123"},
            ).status_code,
            400,
        )

        # Future date of birth rejected
        self.assertEqual(
            self.client.put(
                "/api/user/profile",
                headers=headers,
                json={"full_name": "Valid Name", "date_of_birth": "2099-01-01"},
            ).status_code,
            400,
        )

        # Invalid avatar rejected
        self.assertEqual(
            self.client.put(
                "/api/user/profile",
                headers=headers,
                json={"full_name": "Valid Name", "avatar_data_url": "data:text/plain;base64,abc"},
            ).status_code,
            400,
        )

        # Valid complete personal info update
        upd = self.client.put(
            "/api/user/profile",
            headers=headers,
            json={
                "full_name": "Rhea Sawant",
                "phone_number": "+91 98230 11223",
                "date_of_birth": "2004-06-15",
                "gender": "Female",
                "location": "Pune, Maharashtra",
            },
        )
        self.assertEqual(upd.status_code, 200)
        user_data = upd.get_json()["user"]
        self.assertEqual(user_data["full_name"], "Rhea Sawant")
        self.assertEqual(user_data["phone_number"], "+91 98230 11223")
        self.assertEqual(user_data["date_of_birth"], "2004-06-15")
        self.assertEqual(user_data["gender"], "Female")
        self.assertEqual(user_data["location"], "Pune, Maharashtra")

        # Verify persisted on reload
        prof = self.client.get("/api/user/profile", headers=headers)
        self.assertEqual(prof.status_code, 200)
        self.assertEqual(prof.get_json()["user"]["location"], "Pune, Maharashtra")

    def test_02_preferences_language_text_size_and_notifications(self):
        token, _, _, _ = self._register_and_login("prefs")
        headers = {"Authorization": f"Bearer {token}"}

        # Invalid options rejected
        self.assertEqual(
            self.client.put(
                "/api/user/preferences",
                headers=headers,
                json={"preferred_language": "French"},
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.put(
                "/api/user/preferences",
                headers=headers,
                json={"text_size": "Giant"},
            ).status_code,
            400,
        )

        # Valid preferences persisted
        save = self.client.put(
            "/api/user/preferences",
            headers=headers,
            json={
                "preferred_language": "Marathi",
                "text_size": "Large",
                "notify_translation_alerts": False,
                "notify_learning_reminders": True,
                "notify_security_updates": False,
            },
        )
        self.assertEqual(save.status_code, 200)
        prefs = save.get_json()["preferences"]
        self.assertEqual(prefs["preferred_language"], "Marathi")
        self.assertEqual(prefs["text_size"], "Large")
        self.assertTrue(prefs["large_text"])
        self.assertFalse(prefs["notify_translation_alerts"])
        self.assertTrue(prefs["notify_learning_reminders"])
        self.assertFalse(prefs["notify_security_updates"])

    def test_03_password_change_invalidates_prior_tokens(self):
        token_old, _, email, pw = self._register_and_login("pw")
        # Create a second concurrent login token
        login2 = self.client.post("/api/auth/login", json={"email": email, "password": pw})
        token_concurrent = login2.get_json()["token"]

        new_pw = "UpdatedPass!2027"
        res = self.client.put(
            "/api/user/password",
            headers={"Authorization": f"Bearer {token_old}"},
            json={
                "current_password": pw,
                "new_password": new_pw,
                "confirm_password": new_pw,
            },
        )
        self.assertEqual(res.status_code, 200)
        token_fresh = res.get_json().get("token")
        self.assertTrue(token_fresh)

        # Both old tokens must now be rejected with 401
        self.assertEqual(
            self.client.get("/api/user/profile", headers={"Authorization": f"Bearer {token_old}"}).status_code,
            401,
        )
        self.assertEqual(
            self.client.get("/api/user/profile", headers={"Authorization": f"Bearer {token_concurrent}"}).status_code,
            401,
        )

        # Fresh token works cleanly
        self.assertEqual(
            self.client.get("/api/user/profile", headers={"Authorization": f"Bearer {token_fresh}"}).status_code,
            200,
        )

    def test_04_account_deletion_requires_verification_and_cleans_related_data(self):
        token_a, uid_a, email_a, pw_a = self._register_and_login("del_a")
        token_b, _, _, pw_b = self._register_and_login("del_b")
        headers_a = {"Authorization": f"Bearer {token_a}"}

        # Seed child data for User A (history, learning progress, emergency contact)
        self.client.put(
            "/api/user/learning-progress",
            headers=headers_a,
            json={"learned_ids": ["alpha-c", "alpha-l"]},
        )
        self.client.post(
            "/api/user/translation-history",
            headers=headers_a,
            json={
                "translation_type": "Text-to-Speech",
                "original_input": "Hello",
                "translated_output": "Hello",
                "language": "English (India) (en-IN)",
            },
        )
        self.client.post(
            "/api/user/emergency-contacts",
            headers=headers_a,
            json={
                "contact_name": "Contact Test",
                "relationship": "Family",
                "contact_phone": "+91 9876543210",
            },
        )

        # Missing DELETE text or wrong password rejected; IDOR rejected 403
        self.assertEqual(
            self.client.delete(
                "/api/user/account",
                headers=headers_a,
                json={"confirm_text": "NO", "password": pw_a},
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.delete(
                "/api/user/account",
                headers=headers_a,
                json={"confirm_text": "DELETE", "password": "WrongPassword"},
            ).status_code,
            401,
        )
        self.assertEqual(
            self.client.delete(
                "/api/user/account",
                headers={"Authorization": f"Bearer {token_b}"},
                json={"user_id": uid_a, "confirm_text": "DELETE", "password": pw_b},
            ).status_code,
            403,
        )

        # Confirmed deletion succeeds
        del_res = self.client.delete(
            "/api/user/account",
            headers=headers_a,
            json={"confirm_text": "DELETE", "password": pw_a},
        )
        self.assertEqual(del_res.status_code, 200)

        # Deleted user's token now rejected with 401
        self.assertEqual(
            self.client.get("/api/user/profile", headers=headers_a).status_code,
            401,
        )

        # Verify DB rows in child tables removed cleanly
        with get_db_connection() as conn:
            with conn.cursor() as cur:
                for tbl, col in (
                    ("users", "id"),
                    ("translation_history", "user_id"),
                    ("learning_progress", "user_id"),
                    ("emergency_contacts", "user_id"),
                    ("user_preferences", "user_id"),
                ):
                    cur.execute(f"SELECT COUNT(*) AS cnt FROM `{tbl}` WHERE `{col}` = %s", (uid_a,))
                    self.assertEqual(cur.fetchone()["cnt"], 0, f"{tbl} still has rows for deleted user")


if __name__ == "__main__":
    unittest.main()
