"""Live MySQL integration and isolation tests for /api/user/translation-history."""

import unittest
import uuid

from backend.app import create_app
from backend.database.db import get_db_connection


class TranslationHistorySecurityTests(unittest.TestCase):
    """Verify CRUD, combined filters, JWT checks, and cross-user isolation."""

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

    def _register_and_login(self, label):
        email = f"qa_hist_{label}_{uuid.uuid4().hex[:8]}@example.com"
        pw = "HistPass!2026"
        self.created_emails.append(email)

        reg = self.client.post(
            "/api/auth/register",
            json={
                "full_name": f"History QA {label}",
                "email": email,
                "password": pw,
                "confirm_password": pw,
            },
        )
        self.assertEqual(reg.status_code, 201)

        login = self.client.post("/api/auth/login", json={"email": email, "password": pw})
        self.assertEqual(login.status_code, 200)
        return login.get_json()["token"], reg.get_json()["user"]["id"]

    def test_requires_valid_jwt(self):
        res_missing = self.client.get("/api/user/translation-history")
        self.assertEqual(res_missing.status_code, 401)

        res_bad = self.client.post(
            "/api/user/translation-history",
            headers={"Authorization": "Bearer invalid.jwt.token"},
            json={"translation_type": "Text-to-Speech", "original_input": "Hi", "translated_output": "Hi"},
        )
        self.assertEqual(res_bad.status_code, 401)

    def test_crud_filters_and_cross_user_isolation(self):
        token_a, user_a_id = self._register_and_login("A")
        token_b, _ = self._register_and_login("B")
        headers_a = {"Authorization": f"Bearer {token_a}"}
        headers_b = {"Authorization": f"Bearer {token_b}"}

        # Create 2 records for User A, 1 for User B
        r1 = self.client.post(
            "/api/user/translation-history",
            headers=headers_a,
            json={
                "translation_type": "Sign-to-Text",
                "original_input": "ISL Hello Gesture",
                "translated_output": "Hello",
                "language": "ISL",
                "status": "Completed",
            },
        )
        self.assertEqual(r1.status_code, 201)
        rec_a1_id = r1.get_json()["record"]["id"]

        r2 = self.client.post(
            "/api/user/translation-history",
            headers=headers_a,
            json={
                "translation_type": "Speech-to-Text",
                "original_input": "Spoken audio Hindi",
                "translated_output": "नमस्ते सहायता चाहिए",
                "language": "Hindi (hi-IN)",
                "status": "Completed",
            },
        )
        self.assertEqual(r2.status_code, 201)

        r_b = self.client.post(
            "/api/user/translation-history",
            headers=headers_b,
            json={
                "translation_type": "Text-to-Speech",
                "original_input": "Private User B Note",
                "translated_output": "Private User B Note",
                "language": "English (India) (en-IN)",
                "status": "Completed",
            },
        )
        self.assertEqual(r_b.status_code, 201)
        rec_b_id = r_b.get_json()["record"]["id"]

        # Verify User A sees ONLY their 2 records
        list_a = self.client.get("/api/user/translation-history", headers=headers_a)
        self.assertEqual(list_a.status_code, 200)
        data_a = list_a.get_json()
        self.assertEqual(data_a["stats"]["total"], 2)
        self.assertEqual(data_a["stats"]["sign_to_text"], 1)
        self.assertEqual(data_a["stats"]["speech_to_text"], 1)
        self.assertEqual(len(data_a["records"]), 2)
        self.assertTrue(all(r["id"] != rec_b_id for r in data_a["records"]))

        # Verify combined filters
        filtered = self.client.get(
            "/api/user/translation-history?type=Speech-to-Text&language=hi-IN&date_range=today&q=नमस्ते",
            headers=headers_a,
        )
        self.assertEqual(filtered.status_code, 200)
        self.assertEqual(len(filtered.get_json()["records"]), 1)

        # Verify cross-user delete attempt fails cleanly with 404 (not deleted!)
        cross_del = self.client.delete(
            f"/api/user/translation-history/{rec_b_id}",
            headers=headers_a,
        )
        self.assertEqual(cross_del.status_code, 404)

        # Verify ownership mismatch query param returns 403
        spoof = self.client.get(
            f"/api/user/translation-history?user_id={user_a_id + 999}",
            headers=headers_a,
        )
        self.assertEqual(spoof.status_code, 403)

        # Verify User A can delete their own record
        del_a = self.client.delete(
            f"/api/user/translation-history/{rec_a1_id}",
            headers=headers_a,
        )
        self.assertEqual(del_a.status_code, 200)

        after_del = self.client.get("/api/user/translation-history", headers=headers_a).get_json()
        self.assertEqual(after_del["stats"]["total"], 1)

        # Verify User B's record is untouched
        list_b = self.client.get("/api/user/translation-history", headers=headers_b).get_json()
        self.assertEqual(list_b["stats"]["total"], 1)


if __name__ == "__main__":
    unittest.main()
