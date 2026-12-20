# SignConnect AI – Backend Phase 2 MySQL Schema & Registration Report

**Date:** 2026-12-12  
**Project Path:** `C:\Users\Asus\Desktop\SignConnectAI`  
**Live Server Verified:** `http://127.0.0.1:5001` (`task-1199`)  
**MySQL Instance:** `127.0.0.1:3306` (`MySQL80`)

> [!IMPORTANT]
> Schema creation used non-destructive `CREATE DATABASE IF NOT EXISTS` and `CREATE TABLE IF NOT EXISTS` statements (`init_database()` matching `backend/database/schema.sql`). Zero existing databases, tables, or records were dropped, truncated, or altered. No passwords, hashes, or JWT secrets are logged or exposed.

---

## 1. Schema Initialization & Structure Verification

Executed `backend.database.db.init_database()` against live MySQL `127.0.0.1:3306`:
- **Database Created / Verified:** `signconnect_ai` (`utf8mb4` / `utf8mb4_unicode_ci`)
- **Table Created / Verified:** `users`

### `DESCRIBE users` Verified Columns
| Field | Type | Null | Key | Extra |
|---|---|---|---|---|
| `id` | `int unsigned` | `NO` | `PRI` | `auto_increment` |
| `full_name` | `varchar(120)` | `NO` | — | — |
| `email` | `varchar(255)` | `NO` | `UNI` | — |
| `password_hash` | `varchar(255)` | `NO` | — | — |
| `created_at` | `timestamp` | `NO` | — | `DEFAULT_GENERATED` |

### `SHOW INDEX FROM users` Verified Indexes
- `PRIMARY` on `id` (`Non_unique = 0`)
- `uq_users_email` on `email` (`Non_unique = 0`)

---

## 2. Registration API & Security Verification

- **Route:** `POST /api/auth/register` (`backend/routes/auth_routes.py` → `handle_register()` in `backend/controllers/auth_controller.py` → `backend/models/user_model.py`)
- **Database Driver & SQL:** `PyMySQL==1.2.4` with parameterized `%s` queries (`INSERT INTO users ...`, `SELECT ... WHERE email = %s`).
- **Password Hashing:** Salted `scrypt` via `werkzeug.security.generate_password_hash()` (plaintext password never saved or returned; `to_public_user()` strips `password_hash`).
- **Validation & Duplicate Handling:** Rejects empty/short/long `full_name`, invalid/empty `email`, short/empty `password`, and password mismatch with `HTTP 400`; prevents duplicates via both `find_user_by_email` and MySQL errno `1062` catch (`DuplicateEmailError` → `HTTP 409`).

---

## 3. Automated & Live Integration Test Results

| Test Case | Environment | Result | Observed Output |
|---|---|---|---|
| `GET /api/health` | Live Flask (`127.0.0.1:5001`) | **PASS (`200 OK`)** | `{"service":"SignConnect AI Backend","success":true}` |
| `GET /api/health/db` | Live Flask + Live MySQL | **PASS (`200 OK`)** | `connected: true`, `database: "signconnect_ai"`, `database_exists: true`, `users_table_exists: true`, `unique_email_constraint: true`, `db_password_configured: true`, `placeholder_detected: false` |
| `POST /api/auth/register` empty fields (`""`), invalid email, short password (`"123"`), password mismatch | Live Flask + Live MySQL | **PASS (`400 Bad Request`)** | Clean JSON error returned for each invalid payload (`LIVE_REGISTER_VALIDATION_400: PASS`) |
| `POST /api/auth/register` unique disposable test user (`qa_phase2_<epoch>@example.com`) | Live Flask + Live MySQL | **PASS (`201 Created`)** | Row persisted in `signconnect_ai.users` (`user_id=1`), `password_hash` omitted from API JSON response |
| Direct MySQL hash verification (`SELECT ... WHERE email = %s`) | Live MySQL (`PyMySQL`) | **PASS** | `password_hash != plaintext`, uses salted `scrypt` scheme verified by `check_password_hash()` |
| Duplicate email registration (`QA_PHASE2_...` uppercase) | Live Flask + Live MySQL | **PASS (`409 Conflict`)** | Case-insensitive duplicate rejected cleanly without server error; disposable test row removed cleanly afterward |
| Existing Sign-to-Text & Text-to-Sign regressions | Live Flask | **PASS (`200 OK`)** | `/api/sign/health` (`tracker_ready: true`), `/api/sign/text-to-sign-assets` (`count=50`), `/api/sign/text-to-sign` (`"Hello"`, `available_steps=1`) |
| Authentication unit suite (`python -m unittest tests.test_auth -v`) | Flask `test_client()` + SQLite compat | **PASS (`12/12`)** | `Ran 12 tests in 3.125s — OK` |
| Live MySQL Login/Profile/Logout HTTP end-to-end & Chrome `register.html` submission | Live Browser / Phase 3 | **NOT TESTED** | Deliberately deferred per Phase 2 boundary (*"Do not start login implementation yet"*). |

---

## 4. Remaining / Next Phase Scope

- **Zero failures observed** in Phase 2 schema initialization, database health, registration validation, password hashing, and duplicate prevention.
- Ready for **Phase 3** (live MySQL Login, JWT Profile, Logout verification, and connecting remaining modules if desired) whenever you approve.
