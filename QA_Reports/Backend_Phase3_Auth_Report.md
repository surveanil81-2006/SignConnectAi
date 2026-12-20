# SignConnect AI – Backend Phase 3 Auth, JWT Profile & Logout Report

**Date:** 2026-12-12  
**Project Path:** `C:\Users\Asus\Desktop\SignConnectAI`  
**Live Backend Verified:** `http://127.0.0.1:5001` (`task-1199`)  
**MySQL Instance:** `127.0.0.1:3306` (`signconnect_ai.users`)

> [!IMPORTANT]
> No existing user records were deleted, and no database tables or schemas were modified or dropped. No passwords, password hashes, JWT secrets, or live JWT strings appear in this report.

---

## 1. Phase 3 Implementation Verified

- **`POST /api/auth/login`** ([`auth_routes.py`](file:///C:/Users/Asus/Desktop/SignConnectAI/backend/routes/auth_routes.py), [`handle_login()`](file:///C:/Users/Asus/Desktop/SignConnectAI/backend/controllers/auth_controller.py#L274-L338)):
  - Validates required email & password (`400` on empty/malformed email).
  - Queries live MySQL via parameterized `find_user_by_email(email)` and verifies `password_hash` via `werkzeug.security.check_password_hash()` (`scrypt`).
  - Returns identical `HTTP 401` `"Invalid email or password."` for wrong password and unknown email without revealing account existence.
  - Issues signed HS256 JWT (`sub`, `email`, `jti`, `iat`, `exp`) via `Config.JWT_SECRET_KEY` and `Config.JWT_EXPIRATION_MINUTES`, omitting `password_hash`.
- **`GET /api/user/profile`** ([`user_routes.py`](file:///C:/Users/Asus/Desktop/SignConnectAI/backend/routes/user_routes.py), [`token_required`](file:///C:/Users/Asus/Desktop/SignConnectAI/backend/controllers/auth_controller.py#L101-L160), [`handle_get_profile()`](file:///C:/Users/Asus/Desktop/SignConnectAI/backend/controllers/auth_controller.py#L357-L368)):
  - Extracts `Authorization: Bearer <token>`, validates signature/expiration/revocation, reloads user via `find_user_by_id(user_id)` (SQL query omits `password_hash`), and returns `401` on missing, non-Bearer, malformed, wrong-signature, expired, or logged-out tokens.
- **`POST /api/auth/logout`** ([`handle_logout()`](file:///C:/Users/Asus/Desktop/SignConnectAI/backend/controllers/auth_controller.py#L341-L354)):
  - Protected with `@token_required`, revokes the JWT's `jti` server-side in `_revoked_tokens` until token expiration (`401` if replayed on `/api/user/profile` or `/api/auth/logout`).
- **Tests Expanded:** Added `test_13_expired_token_rejected` and `test_14_non_bearer_wrong_secret_and_double_logout_rejected` in [`tests/test_auth.py`](file:///C:/Users/Asus/Desktop/SignConnectAI/tests/test_auth.py#L294-L353).

---

## 2. Test Results (`PASS` / `NOT TESTED`)

### A. Automated Unit Suite (`python -m unittest tests.test_auth -v`)
- **Result:** **`14 / 14` PASS** (`2.389s`) using Flask `app.test_client()` + isolated SQLite compatibility connection (`test_01`–`test_14`, including registration, duplicate email, invalid email, empty fields, password mismatch, login, wrong password, unknown email, protected profile, missing/invalid token, logout revocation, re-login, expired token, non-Bearer header, wrong signature, and double logout).

### B. Live HTTP + Live MySQL Integration Tests (`http://127.0.0.1:5001`)
| Test Case | Result | Observed HTTP Status / Output |
|---|---|---|
| `GET /api/health` & `GET /api/health/db` | **PASS** | Both `200 OK` |
| Disposable User `POST /api/auth/register` (preserved functionality) | **PASS** | `201 Created`, `password_hash` omitted |
| `POST /api/auth/login` wrong password & unknown email | **PASS** | Both return identical `401` `"Invalid email or password."` |
| `POST /api/auth/login` empty fields | **PASS** | `400 Bad Request` |
| `POST /api/auth/login` valid credentials (uppercase email test) | **PASS** | `200 OK`, signed JWT issued, `password_hash` omitted |
| `GET /api/user/profile` with valid `Authorization: Bearer` | **PASS** | `200 OK`, returns `id`, `full_name`, `email`, `created_at` only |
| `GET /api/user/profile` missing header / `Basic` header / malformed / wrong-secret / expired JWT | **PASS** | All `5` cases rejected with `401 Unauthorized` |
| `POST /api/auth/logout` + replay check | **PASS** | Logout `200 OK`; replaying revoked token on `/api/user/profile` and `/api/auth/logout` returns `401` |
| Re-login after logout + Profile access | **PASS** | Issues distinct fresh JWT (`200 OK`); `/api/user/profile` succeeds (`200 OK`); disposable test row deleted cleanly afterward |
| Existing Sign-to-Text (`GET /api/sign/health`, physical webcam `CAP_DSHOW` → `POST /api/sign/detect-landmarks`) & Text-to-Sign (`50` assets + `"Thank you"`) | **PASS** | All `200 OK` (`0` regressions) |

### C. Browser UI End-to-End Check
- **Live Chrome `login.html` / `register.html` manual form clicks & `localStorage` session check:** **`NOT TESTED`** in this Phase 3 backend audit (Chrome DevTools MCP unavailable).

---

## 3. Noted Operational Details

- **In-Memory JTI Revocation:** `_revoked_tokens` is stored in Flask process memory, which is appropriate for a single-process local Flask deployment (`127.0.0.1:5001`); restarting Flask resets active revocation entries (and `.env` `JWT_SECRET_KEY` governs cross-restart token validity).
- **Zero Failures Observed:** All `14` unit tests and all live MySQL HTTP auth + regression checks passed.
