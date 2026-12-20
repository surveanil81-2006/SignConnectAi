# SignConnect AI – Login Page & MySQL Fix Report

**Date:** 2026-12-12  
**Project Path:** `C:\Users\Asus\Desktop\SignConnectAI`  
**Live Server:** `http://127.0.0.1:5001`

---

## 1. Root Causes & Fixes Applied

### Issue 1 — Contradictory `"Signed In User"` & `"Login Failed"` State
- **Root Cause A (CSS `[hidden]` Override):** In `frontend/css/auth.css`, `.auth-session-card` declared `display: grid;` without a `[hidden]` rule, overriding the HTML `hidden` attribute so `#auth-session-panel` stayed visible even with no session or on failed login.
- **Root Cause B (Static Placeholder & Session Verification):** `frontend/login.html` and `frontend/register.html` contained static `"Signed In User"` text inside `#session-user-name`, and `frontend/js/auth.js` displayed user details immediately from login/register responses before explicitly verifying `GET /api/user/profile`.
- **Fixes Applied:**
  - Added `.auth-session-card[hidden], .auth-alert[hidden] { display: none !important; }` in [`auth.css`](file:///C:/Users/Asus/Desktop/SignConnectAI/frontend/css/auth.css#L327-L333).
  - Removed static placeholder text `"Signed In User"` from `#session-user-name` in [`login.html`](file:///C:/Users/Asus/Desktop/SignConnectAI/frontend/login.html#L115-L120) and [`register.html`](file:///C:/Users/Asus/Desktop/SignConnectAI/frontend/register.html#L117-L122).
  - Hardened [`auth.js`](file:///C:/Users/Asus/Desktop/SignConnectAI/frontend/js/auth.js) so `#auth-session-panel` is hidden on `DOMContentLoaded`, **only** shown when `GET /api/user/profile` returns HTTP `200` with a valid `user.id`, and cleared/hidden immediately on invalid/expired/revoked tokens, failed logins, or `503` errors.

### Issue 2 — MySQL Connection Error (`HTTP 503`)
- **Root Cause:** `.env` exists at `C:\Users\Asus\Desktop\SignConnectAI\.env` with keys `DB_HOST=127.0.0.1`, `DB_PORT=3306`, `DB_NAME=signconnect_ai`, `DB_USER=root`, **but `DB_PASSWORD` is still set to the literal template string `your_mysql_password`** (`MySQL error 1045: Access denied for user 'root'@'localhost'`) and `JWT_SECRET_KEY` still holds `replace_with_a_long_random_secret_key`.
- **Fixes Applied:**
  - Updated [`config.py`](file:///C:/Users/Asus/Desktop/SignConnectAI/backend/config.py#L38-L48) to ignore the placeholder `JWT_SECRET_KEY` (falling back to a CSPRNG per-process key) and expose `Config.DB_USES_PLACEHOLDER_PASSWORD`.
  - Updated [`db.py`](file:///C:/Users/Asus/Desktop/SignConnectAI/backend/database/db.py#L32-L75) to detect placeholder `.env` credentials and map PyMySQL codes (`1045`, `2003`, `1049`) into clear, safe messages without ever logging or exposing `DB_PASSWORD`.

---

## 2. Actual Test Results (Testing Checklist 1–7)

| # | Test Scenario | Execution Environment | Result |
|---|---|---|---|
| 1 | Open `login.html` without session | Live HTTP `127.0.0.1:5001` (`>Signed In User<` absent, CSS `[hidden]` rule present) + Node DOM simulation | **PASS** |
| 2 | Verify `#auth-session-panel` hidden (including stale/401 token cleared) | Node DOM simulation (`TEST_1_2_NO_SESSION_PANEL_HIDDEN`, `TEST_2B_STALE_TOKEN_CLEARED_AND_HIDDEN`) | **PASS** |
| 3 | Attempt login with invalid credentials / DB error | Node DOM + live `POST /api/auth/login` (`503` clear JSON diagnostic, `tests/test_auth.py` `401`) | **PASS** |
| 4 | Verify `"Login Failed"` shows **without** `"Signed In User"` | Node DOM simulation (`TEST_3_4_FAILED_LOGIN_HIDES_SESSION_PANEL`) | **PASS** |
| 5 | Valid login verification | `tests/test_auth.py` (12/12 via Flask `test_client()` + isolated SQLite DB) & Node `TEST_5_6_7` | **PASS (Isolated DB/Mock)** · **Live MySQL NOT TESTED** *(awaiting your real `DB_PASSWORD` in `.env`)* |
| 6 | Reload page & verify session via `GET /api/user/profile` | Node DOM reload (`TEST_5_6_7`) & `tests/test_auth.py` | **PASS (Simulated/Unit)** · **Chrome reload NOT TESTED** *(DevTools MCP unavailable)* |
| 7 | Logout & verify panel disappears + token revoked | Node DOM (`TEST_5_6_7`) & `tests/test_auth.py` (`401` after logout) | **PASS (Simulated/Unit)** |
| R1 | Existing Sign-to-Text & Text-to-Sign APIs untouched | Live `POST /api/sign/detect-landmarks` (`CAP_DSHOW`) & `/api/sign/text-to-sign` (`"Hello"`) | **PASS (`200 OK`)** |
