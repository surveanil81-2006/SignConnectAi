# SignConnect AI – Authentication & MySQL Implementation Report

**Date:** 2026-12-12  
**Project Path:** `C:\Users\Asus\Desktop\SignConnectAI`  
**Backend Server:** `http://127.0.0.1:5001` (`backend/app.py`)

---

## 1. Files Created and Modified

### Frontend (`frontend/`)
- [`frontend/login.html`](file:///C:/Users/Asus/Desktop/SignConnectAI/frontend/login.html) *(Updated from empty stub)* — Responsive Sign In UI with Email, Password, show/hide toggle, inline error alerts, active session banner, and navigation links to Homepage, Dashboard, and Register.
- [`frontend/register.html`](file:///C:/Users/Asus/Desktop/SignConnectAI/frontend/register.html) *(Updated from empty stub)* — Responsive Create Account UI with Full Name, Email, Password, Confirm Password, show/hide toggles, inline validation, and navigation links.
- [`frontend/css/auth.css`](file:///C:/Users/Asus/Desktop/SignConnectAI/frontend/css/auth.css) *(Updated from 1-line stub)* — Navy/White/Light-Blue accessible auth styles aligned with `css/style.css` and mobile responsive breakpoints.
- [`frontend/js/auth.js`](file:///C:/Users/Asus/Desktop/SignConnectAI/frontend/js/auth.js) *(Updated from 4-line stub)* — Client validation (required fields, email regex, password length/mismatch), password visibility toggles, JWT Bearer auth storage, `GET /api/user/profile` session check, and `POST /api/auth/logout`. No secrets or demo credentials exist in frontend code.

### Backend & Database (`backend/`, `.env.example`)
- [`backend/requirements.txt`](file:///C:/Users/Asus/Desktop/SignConnectAI/backend/requirements.txt) *(Modified)* — Added verified dependencies: `PyMySQL==1.2.4`, `cryptography==51.0.1`, `PyJWT==2.15.1`, `python-dotenv==1.2.4`.
- [`.env.example`](file:///C:/Users/Asus/Desktop/SignConnectAI/.env.example) *(Modified)* — Documented MySQL env vars (`DB_HOST=127.0.0.1`, `DB_PORT=3306`, `DB_NAME=signconnect_ai`, `DB_USER=root`, `DB_PASSWORD=...`) and JWT config (`JWT_SECRET_KEY`, `JWT_EXPIRATION_MINUTES`).
- [`backend/config.py`](file:///C:/Users/Asus/Desktop/SignConnectAI/backend/config.py) *(Modified)* — Loads `.env` via `python-dotenv`, exposes MySQL env vars and HS256 JWT config with per-process CSPRNG fallback when `JWT_SECRET_KEY` is unset.
- [`backend/database/schema.sql`](file:///C:/Users/Asus/Desktop/SignConnectAI/backend/database/schema.sql) *(Updated from 1-line stub)* — Non-destructive MySQL schema (`CREATE DATABASE IF NOT EXISTS signconnect_ai`, `CREATE TABLE IF NOT EXISTS users` with `id`, `full_name`, `email` `UNIQUE`, `password_hash`, `created_at`).
- [`backend/database/db.py`](file:///C:/Users/Asus/Desktop/SignConnectAI/backend/database/db.py) *(Updated from 1-line stub)* — PyMySQL connection helper using env credentials (`DictCursor`, `utf8mb4`), idempotent `init_database()` / `ensure_schema_initialized()`, and clean `DatabaseConnectionError`.
- [`backend/models/user_model.py`](file:///C:/Users/Asus/Desktop/SignConnectAI/backend/models/user_model.py) *(Updated from 1-line stub)* — Parameterized `%s` SQL helpers (`create_user`, `find_user_by_email`, `find_user_by_id`, `to_public_user` stripping `password_hash`, `DuplicateEmailError` on errno `1062`).
- [`backend/controllers/auth_controller.py`](file:///C:/Users/Asus/Desktop/SignConnectAI/backend/controllers/auth_controller.py) *(Updated from 1-line stub)* — Salted `werkzeug.security` password hashing, strict input validation, HS256 JWT issue & verification, `jti` revocation blocklist on logout, `@token_required` decorator, and `503` handling on DB outage.
- [`backend/routes/auth_routes.py`](file:///C:/Users/Asus/Desktop/SignConnectAI/backend/routes/auth_routes.py) *(Updated from 1-line stub)* — `auth_bp` routes (`/api/auth/register`, `/api/auth/login`, `/api/auth/logout`).
- [`backend/routes/user_routes.py`](file:///C:/Users/Asus/Desktop/SignConnectAI/backend/routes/user_routes.py) *(Updated from 1-line stub)* — `user_bp` route (`/api/user/profile`).
- [`backend/app.py`](file:///C:/Users/Asus/Desktop/SignConnectAI/backend/app.py) *(Modified)* — Registered `auth_bp` and `user_bp`.
- [`tests/test_auth.py`](file:///C:/Users/Asus/Desktop/SignConnectAI/tests/test_auth.py) *(Updated from 1-line stub)* — Automated `unittest` suite covering all 12 authentication scenarios.

---

## 2. Database Setup Instructions (MySQL 8.0)

`MySQL80` is already running on `127.0.0.1:3306`, and connecting without credentials returns `OperationalError 1045 (Access denied for user 'root'@'localhost' (using password: NO))`. Configure `.env` with your MySQL credentials before testing against live MySQL:

1. Create `.env` from `.env.example` in `C:\Users\Asus\Desktop\SignConnectAI\`:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Edit `.env` and set your actual `DB_PASSWORD` (and a strong random `JWT_SECRET_KEY`). Keep `DB_NAME=signconnect_ai`.
3. Optionally initialize the schema non-destructively via MySQL CLI (or let `db.py` create `signconnect_ai` and `users` automatically on the first auth request):
   ```powershell
   & "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -p -e "SOURCE C:/Users/Asus/Desktop/SignConnectAI/backend/database/schema.sql;"
   ```
4. Start the Flask backend:
   ```powershell
   & "C:\Users\Asus\AppData\Local\Python\pythoncore-3.15-64\python.exe" backend/app.py
   ```

---

## 3. Implemented API Endpoints

| Method | Path | Auth Required | Valid Request / Responses |
|---|---|---|---|
| `POST` | `/api/auth/register` | No | Body: `{"full_name","email","password","confirm_password"}` → `201 Created` (`token`, safe `user` without `password_hash`), `400` validation/mismatch, `409` duplicate email, `503` DB unconfigured |
| `POST` | `/api/auth/login` | No | Body: `{"email","password"}` → `200 OK` (`token`, safe `user` without `password_hash`), `400` validation error, `401` invalid credentials |
| `POST` | `/api/auth/logout` | `Bearer <jwt>` | Revokes token `jti` server-side → `200 OK` `{"success":true,"message":"Logged out successfully."}`, `401` missing/invalid/already-revoked token |
| `GET` | `/api/user/profile` | `Bearer <jwt>` | Returns `200 OK` `{"success":true,"user":{id,full_name,email,created_at}}` (never `password_hash`), `401` missing/invalid/logged-out token |

---

## 4. Test Cases & Actual Observed Results

### A. 12 Required Auth Scenarios (`tests/test_auth.py` — `python -m unittest tests.test_auth -v`)
Executed via Flask `app.test_client()` using an isolated in-memory SQLite compatibility adapter (`%s` → `?`, `IntegrityError` → MySQL errno `1062`) so no real MySQL user data was touched (`Ran 12 tests in 2.287s — OK`):

| # | Scenario | Status | Actual Result |
|---|---|---|---|
| 1 | Successful registration | **PASS** | `201 Created`, JWT issued, `password_hash` omitted from JSON, DB stores salted scrypt hash (not plaintext) |
| 2 | Duplicate email registration | **PASS** | `409 Conflict` JSON error |
| 3 | Invalid email | **PASS** | `400 Bad Request` (`"Please enter a valid email address."`) |
| 4 | Empty fields (register & login) | **PASS** | `400 Bad Request` on both endpoints |
| 5 | Password mismatch | **PASS** | `400 Bad Request` (`"Passwords do not match."`) |
| 6 | Successful login | **PASS** | `200 OK`, fresh JWT returned, case-insensitive email match, no `password_hash` in JSON |
| 7 | Incorrect password | **PASS** | `401 Unauthorized` |
| 8 | Login with unregistered email | **PASS** | `401 Unauthorized` |
| 9 | Profile access after login | **PASS** | `200 OK` with `Authorization: Bearer <token>`, returns `user` without `password_hash` |
| 10 | Profile access without authentication | **PASS** | `401 Unauthorized` for missing header and invalid token |
| 11 | Logout | **PASS** | `200 OK`, and replaying the revoked token against `GET /api/user/profile` returns `401 Unauthorized` |
| 12 | Login after logout | **PASS** | `200 OK` issues a new distinct JWT that passes `GET /api/user/profile` (`200 OK`) |

### B. Live HTTP Server Tests (`http://127.0.0.1:5001`)
- `GET /login.html`, `/register.html`, `/css/auth.css`, `/js/auth.js`, `/index.html`, `/dashboard.html`, `/sign-to-text.html`, `/text-to-sign.html`, `/speech-to-text.html`, `/text-to-speech.html` → **PASS (`200 OK`)**
- Live `POST /api/auth/register` empty/invalid/mismatch & `POST /api/auth/login` empty → **PASS (`400 Bad Request`)**
- Live `GET /api/user/profile` & `POST /api/auth/logout` without token → **PASS (`401 Unauthorized`)**
- Live `POST /api/auth/register` valid DB insert probe without `.env` `DB_PASSWORD` → **HTTP `503`** (`"Unable to connect to MySQL database. Verify that MySQL is running and DB_HOST, DB_PORT, DB_NAME, DB_USER, and DB_PASSWORD are set in .env."`) — clean error without traceback leakage.
- Regression on existing modules (`GET /api/sign/health`, `GET /api/sign/text-to-sign-assets` [`50` assets], `POST /api/sign/text-to-sign` `"Thank you"`, `POST /api/sign/detect-landmarks` with physical webcam `CAP_DSHOW`) → **PASS (`200 OK`)**.

### C. Frontend JS Syntax & Simulated DOM Unit Checks (Not Real Browser)
- `py_compile` on all 8 modified/added `.py` files & `node --check frontend/js/auth.js` → **PASS**
- `AUTH_HTML_LINKS_AND_IDS: PASS` (zero broken links; all DOM IDs match `auth.js`)
- `AUTH_JS_TOGGLE_AND_CLIENT_VALIDATION: PASS` (`show/hide password` toggles `type="password"` ↔ `"text"`; client password mismatch blocks submission cleanly)
- Existing UI regressions (`test_complete_tts_ui.js`, `test_camera_flow.js`) → **PASS**

### D. Not Tested (Requires User Action / Real Browser)
- **Live MySQL `users` table read/write (`NOT TESTED`):** Pending `.env` configuration with your MySQL `DB_PASSWORD`.
- **Real Chrome/Edge UI rendering, form submit clicks, and console verification (`NOT TESTED`):** Chrome DevTools MCP remains unavailable (`DevToolsActivePort` missing).
