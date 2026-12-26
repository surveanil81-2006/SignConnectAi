"""Live MySQL integration and ownership security tests for /api/user/emergency-contacts."""

import unittest
import uuid

from backend.app import create_app
from backend.database.db import get_db_connection


class EmergencyContactsSecurityTests(unittest.TestCase):
    """Verify multi-contact MySQL CRUD, validation, JWT checks, and user isolation."""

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
        email = f"qa_em_{label}_{uuid.uuid4().hex[:8]}@example.com"
        pw = "EmergPass!2026"
        self.created_emails.append(email)

        reg = self.client.post(
            "/api/auth/register",
            json={
                "full_name": f"Emergency QA {label}",
                "email": email,
                "password": pw,
                "confirm_password": pw,
            },
        )
        self.assertEqual(reg.status_code, 201)

        login = self.client.post("/api/auth/login", json={"email": email, "password": pw})
        self.assertEqual(login.status_code, 200)
        data = login.get_json()
        return data["token"], data["user"]["id"]

    def test_01_unauthenticated_requests_rejected(self):
        self.assertEqual(self.client.get("/api/user/emergency-contacts").status_code, 401)
        self.assertEqual(
            self.client.post(
                "/api/user/emergency-contacts",
                json={
                    "contact_name": "Asha Patil",
                    "relationship": "Mother",
                    "contact_phone": "+91 9876543210",
                },
            ).status_code,
            401,
        )

    def test_02_multi_contact_crud_and_validation(self):
        token, _ = self._register_and_login("crud")
        headers = {"Authorization": f"Bearer {token}"}

        # Initial empty list
        r0 = self.client.get("/api/user/emergency-contacts", headers=headers)
        self.assertEqual(r0.status_code, 200)
        self.assertEqual(r0.get_json()["contacts"], [])

        # Invalid phone rejected with 400
        bad_phone = self.client.post(
            "/api/user/emergency-contacts",
            headers=headers,
            json={
                "contact_name": "Dr. Nair",
                "relationship": "Doctor",
                "contact_phone": "123",
            },
        )
        self.assertEqual(bad_phone.status_code, 400)

        # Add first contact
        c1_res = self.client.post(
            "/api/user/emergency-contacts",
            headers=headers,
            json={
                "contact_name": "Asha Patil",
                "relationship": "Mother",
                "contact_phone": "+91 98765 43210",
            },
        )
        self.assertEqual(c1_res.status_code, 201)
        c1 = c1_res.get_json()["contact"]
        self.assertEqual(c1["contact_name"], "Asha Patil")
        self.assertEqual(c1["relationship"], "Mother")

        # Add second contact
        c2_res = self.client.post(
            "/api/user/emergency-contacts",
            headers=headers,
            json={
                "contact_name": "Vikram Patil",
                "relationship": "Brother",
                "contact_phone": "9822011223",
            },
        )
        self.assertEqual(c2_res.status_code, 201)
        c2 = c2_res.get_json()["contact"]
        self.assertEqual(len(c2_res.get_json()["contacts"]), 2)

        # Legacy single-contact endpoint stays synced with primary contact
        legacy_res = self.client.get("/api/user/emergency-contact", headers=headers)
        self.assertEqual(legacy_res.status_code, 200)
        self.assertEqual(legacy_res.get_json()["emergency_contact"]["contact_name"], "Asha Patil")

        # Edit second contact
        upd_res = self.client.put(
            f"/api/user/emergency-contacts/{c2['id']}",
            headers=headers,
            json={
                "contact_name": "Vikram Patil",
                "relationship": "Sibling",
                "contact_phone": "+91 98220 99887",
            },
        )
        self.assertEqual(upd_res.status_code, 200)
        self.assertEqual(upd_res.get_json()["contact"]["relationship"], "Sibling")

        # Delete first contact
        del_res = self.client.delete(
            f"/api/user/emergency-contacts/{c1['id']}",
            headers=headers,
        )
        self.assertEqual(del_res.status_code, 200)
        remaining = del_res.get_json()["contacts"]
        self.assertEqual(len(remaining), 1)
        self.assertEqual(remaining[0]["id"], c2["id"])

    def test_03_cross_user_isolation_and_idor_blocked(self):
        token_a, id_a = self._register_and_login("usera")
        token_b, id_b = self._register_and_login("userb")

        res_a = self.client.post(
            "/api/user/emergency-contacts",
            headers={"Authorization": f"Bearer {token_a}"},
            json={
                "contact_name": "Private Contact A",
                "relationship": "Guardian",
                "contact_phone": "9988776655",
            },
        )
        self.assertEqual(res_a.status_code, 201)
        contact_a_id = res_a.get_json()["contact"]["id"]

        # User B sees empty contacts (never User A's contacts)
        list_b = self.client.get(
            "/api/user/emergency-contacts",
            headers={"Authorization": f"Bearer {token_b}"},
        )
        self.assertEqual(list_b.status_code, 200)
        self.assertEqual(list_b.get_json()["contacts"], [])

        # User B cannot delete or edit User A's contact ID
        del_b = self.client.delete(
            f"/api/user/emergency-contacts/{contact_a_id}",
            headers={"Authorization": f"Bearer {token_b}"},
        )
        self.assertEqual(del_b.status_code, 404)

        # IDOR query param mismatch returns 403
        idor = self.client.get(
            f"/api/user/emergency-contacts?user_id={id_a}",
            headers={"Authorization": f"Bearer {token_b}"},
        )
        self.assertEqual(idor.status_code, 403)
        self.assertNotEqual(id_a, id_b)


if __name__ == "__main__":
    unittest.main()
