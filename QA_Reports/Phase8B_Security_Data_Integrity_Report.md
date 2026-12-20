# SignConnect AI – Phase 8B Database Security & Data Integrity Hardening Report

**Date:** 2026-12-13  
**Project Path:** `C:\Users\Asus\Desktop\SignConnectAI`  
**Database:** MySQL `signconnect_ai` (`http://127.0.0.1:5001`)  
**Privacy & Safety Compliance:** Existing `users` account (`1` row) preserved; zero passwords, password hashes, JWT secrets, or personal user data exposed; only disposable QA accounts were cleaned up.

---

## 1. Confirmed Bugs Discovered & Hardening Applied

1. **Cross-User Browser Cache Isolation (`frontend/js/emergency.js`, `sign-learning.js`, `auth.js`, `profile.js`):**
   - *Finding:* When User A saved an emergency contact or learned signs while signed in, logging out left `signconnect_emergency_info_v1` and `signconnect_learned_signs_v1` in `localStorage`. On `emergency.html`, if User B had `emergency_contact === null` in MySQL, `emergency.js` did not clear the cached `localStorage` entry and displayed User A's contact.
   - *Fix:* Updated `clearAuthSession()` in `auth.js` and `profile.js` to remove user-synced `localStorage` caches on logout/expiry, updated `emergency.js` to clear stale cached data whenever an authenticated user has `null` in MySQL or receives `401`/`403`, and deferred initial guest `localStorage` hydration when an auth token is active on `emergency.html` and `sign-learning.html`.

2. **Explicit Cross-User IDOR Rejection (`backend/controllers/auth_controller.py`, `user_controller.py`):**
   - *Finding:* User endpoints always scoped queries to `g.current_user["id"]` from the JWT, but silently ignored explicit `user_id`/`id` tampering in query/JSON inputs or `email` override attempts in `PUT /api/user/profile`.
   - *Fix:* Added `verify_resource_ownership()` returning **HTTP `403 Forbidden`** whenever query `?user_id=...` or JSON `user_id`/`id` targets another user, and blocked email tampering via `PUT /api/user/profile` with **HTTP `403`**.

3. **Strict JSON Boolean & String Type Validation (`backend/controllers/user_controller.py`):**
   - *Finding:* `bool(payload["visual_alerts"])` coerced non-boolean values such as the string `"false"` into Python `True`.
   - *Fix:* Added `_parse_optional_bool()` and strict `isinstance(..., str)` validation rejecting malformed non-boolean / non-string fields with **HTTP `400`**.

---

## 2. Database Integrity Audit (`signconnect_ai`)

Verified directly against `INFORMATION_SCHEMA.KEY_COLUMN_USAGE` and `SHOW INDEX`:

| Table | Primary Key | Foreign Key (`ON DELETE CASCADE`) | Unique Constraints | Preserved Row Count |
|---|---|---|---|---|
| `users` | `id` (`PRIMARY`) | — | `uq_users_email` (`email`) | **`1`** |
| `revoked_tokens` | `id` (`PRIMARY`) | `fk_revoked_tokens_user` -> `users.id` | `uq_revoked_tokens_jti` (`jti`), idx `expires_at` | **`0`** |
| `user_preferences` | `id` (`PRIMARY`) | `fk_user_preferences_user` -> `users.id` | `uq_user_preferences_user` (`user_id`) | **`0`** |
| `learning_progress` | `id` (`PRIMARY`) | `fk_learning_progress_user` -> `users.id` | `uq_learning_progress_user_sign` (`user_id`, `sign_id`) | **`0`** |
| `emergency_contacts` | `id` (`PRIMARY`) | `fk_emergency_contacts_user` -> `users.id` | `uq_emergency_contacts_user` (`user_id`) | **`0`** |

All SQL queries in `user_model.py` and `user_data_model.py` use PyMySQL `%s` parameterized queries with explicit `commit()` / `rollback()` / `finally: close()`.

---

## 3. Exact Execution & Test Counts

**Summary Totals (Strictly Executed Checks Only):**
- **PASS:** **`49`** checks (`4` syntax checks JS + `3` Python `py_compile` files + `29` offline unit tests + `10` live MySQL integration/security tests + `3` Chrome E2E multi-user isolation flows)
- **FAIL:** **`0`**
- **BLOCKED:** **`0`**

| Suite / Verification | Command / Scope | Count | Outcome |
|---|---|---|---|
| Python Syntax (`py_compile`) | `auth_controller.py`, `user_controller.py`, `tests/test_phase8b_security.py` (`3` files) | `3` | **PASS** (`exit 0`) |
| JS Syntax (`node --check`) | `auth.js`, `profile.js`, `emergency.js`, `sign-learning.js` (`4` files) | `4` | **PASS** (`exit 0`) |
| Offline Unit Suite | `tests.test_auth` (`14`), `tests.test_dataset_collector` (`8`), `tests.test_gesture_training` (`7`), `tests.test_sign`, `tests.test_speech` | `29` | **PASS** (`6.017s`) |
| Live MySQL Phase 8A & 8B Tests | `tests.test_phase8a_mysql` (`6`), `tests.test_phase8b_security` (`4`: FKs/uniques, 11-route `403` IDOR block, `401` token checks + fresh-app logout persistence, strict types/bounds/dedup/SQLi safety) | `10` | **PASS** (`8.211s`) |
| Chrome E2E Isolation & Auth Flow | User A save emergency & learning -> logout (`localStorage` wiped) -> User B sees `""` phone & `0 / 50` learned -> User B logout -> `profile.html` redirects `login.html?auth=required` (`0` console/page/HTTP errors) | `3` flows | **PASS** (`task-1863`, `25s`) |
