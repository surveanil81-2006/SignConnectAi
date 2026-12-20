# SignConnect AI – Database & Storage Architecture Audit Report

**Date:** 2026-12-13  
**Project Path:** `C:\Users\Asus\Desktop\SignConnectAI`  
**Audit Mode:** Read-only inspection (no tables created, altered, or dropped; zero records modified or deleted; no passwords, hashes, JWT secrets, or user PII exposed).

---

## 1. Existing MySQL Database Summary

- **Database Name:** `signconnect_ai` (configured via `backend/config.py`, `backend/database/db.py`, and `backend/database/schema.sql`, UTF-8 `utf8mb4_unicode_ci`)
- **Total Existing Tables:** `1` (`users`)
- **Database Purpose Currently Stored:** Registered user account credentials and core identity metadata (`id`, `full_name`, `email`, salted scrypt `password_hash`, `created_at`) accessed via PyMySQL parameterized queries in `backend/models/user_model.py`.

### Table: `users` (Exact Record Count: `1`)

| Column | Type | Null | Key | Default / Extra | Notes |
|---|---|---|---|---|---|
| `id` | `int unsigned` | `NO` | `PRI` | `auto_increment` | Primary key returned as JWT `sub` and profile ID |
| `full_name` | `varchar(120)` | `NO` | — | — | User display name (`utf8mb4_unicode_ci`) |
| `email` | `varchar(255)` | `NO` | `UNI` (`uq_users_email`) | — | Unique login email (`utf8mb4_unicode_ci`) |
| `password_hash` | `varchar(255)` | `NO` | — | — | Werkzeug salted scrypt hash (never returned by APIs) |
| `created_at` | `timestamp` | `NO` | — | `CURRENT_TIMESTAMP` | Account creation timestamp |

**Indexes on `users`:**
- `PRIMARY` on `id` (`Non_unique: 0`)
- `uq_users_email` on `email` (`Non_unique: 0`)

---

## 2. Data Stored Outside MySQL (In-Memory, CSV, JSON, Files, Browser Storage)

| Storage Type | Location / Key | Data Stored | Current State / Count |
|---|---|---|---|
| **Backend In-Memory Dict** | `backend/controllers/auth_controller.py` (`_revoked_tokens`) | Logged-out JWT `jti -> exp` revocation map | Volatile (cleared on Flask restart) |
| **CSV Dataset (Target)** | `ai/dataset/isl_landmarks.csv` (`ai/dataset_collector.py`) | Collected ISL landmark samples (`133` columns: `sample_id`, `gesture_label`, `isl_reference`, `hand_count`, `handedness`, `recording_session_id`, `timestamp`, `f000`–`f125`) | File not created yet (`0` rows; `ai/dataset/README.md` only) |
| **JSON Attribution** | `frontend/assets/sign-animations/ATTRIBUTION.json` | Verified ISL sign asset source, license, and URL metadata | `50` asset metadata entries (`252` lines) |
| **JSON/Pickle Models (Target)** | `ai/trained_models/isl_gesture_model.pkl`, `isl_gesture_metadata.json` | Trained static ISL MLP weights and evaluation metrics | Files not created yet (`model_trained: false`) |
| **Binary Model Asset** | `ai/trained_models/hand_landmarker.task` | Pre-trained MediaPipe HandLandmarker model binary | Exists (`7,819,105` bytes) |
| **Static Media Assets** | `frontend/assets/sign-animations/` & `frontend/favicon.ico` | `50` ISL word/alphabet assets (`26` `.jpg`, `17` `.gif`, `7` `.mp4`), `README.md`, `ATTRIBUTION.json`, and app favicon (`884` bytes) | `52` files in `sign-animations/`, `1` `favicon.ico` |
| **Browser `localStorage`** | `signconnect_auth_token` (`auth.js`, `dashboard.js`, `profile.js`) | Signed JWT Bearer token for active browser session | Client-side per browser |
| **Browser `localStorage`** | `signconnect_auth_user` (`auth.js`, `dashboard.js`, `profile.js`) | Cached public user profile summary (`id`, `full_name`, `email`, `created_at`) | Client-side cache |
| **Browser `localStorage`** | `signconnect_large_text` (`main.js`, `dashboard.js`) | Large Text accessibility mode flag (`true`/`false`) | Client-side per device |
| **Browser `localStorage`** | `signconnect_emergency_info_v1` (`emergency.js`) | Device-only emergency user name, contact name/phone, optional medical note | Client-side per device |
| **Browser `localStorage`** | `signconnect_learned_signs_v1` (`sign-learning.js`) | Array of completed ISL learning card IDs | Client-side per device |
| **Browser `sessionStorage`** | `signconnect_dashboard_activity` (`dashboard.js`) | Per-tab recent dashboard activity feed | Cleared when browser tab closes |
| **UI-Only State (Not Persisted)** | `frontend/js/profile.js` | Profile edits (`fullName`, avatar preview), accessibility toggles, preferred sign language, and change-password UI | In-memory JS only; not saved to MySQL |

*(Note: `backend/routes/speech_routes.py` is currently a placeholder with 0 routes; Speech-to-Text and Text-to-Speech use client-side Web Speech APIs.)*

---

## 3. Missing Database Storage Requirements (Gap Analysis)

Based strictly on existing features implemented in `auth_controller.py`, `user_routes.py`, `profile.js`, `sign-learning.js`, `emergency.js`, `dashboard.js`, and `dataset_collector.py`:

1. **Persistent JWT Revocation Table (`revoked_tokens`):**
   - Logout currently revokes `jti` only in Python process memory (`_revoked_tokens`). If Flask restarts, previously logged-out tokens with remaining `exp` lifetime are no longer flagged as revoked.
2. **Profile Management, Password Change & User Preferences Persistence:**
   - `backend/routes/user_routes.py` currently provides only `GET /api/user/profile`. `profile.html` / `profile.js` exposes Edit Profile (`full_name`, avatar preview), Accessibility Preferences (`preferred_sign_language`, `visual_alerts`, `high_contrast`, `large_text`), and Change Password UI that cannot yet persist to MySQL.
3. **Sign Learning Progress Sync (`learning_progress` table):**
   - `sign-learning.js` tracks learned signs only in browser `localStorage` (`signconnect_learned_signs_v1`), which cannot sync across browsers/devices for authenticated accounts.
4. **Emergency Contacts Sync for Signed-In Users (`emergency_contacts` table):**
   - `emergency.js` explicitly stores emergency info only on-device (`localStorage`), lacking optional MySQL persistence tied to `users.id`.
5. **Activity & Communication History (`activity_logs` / `translation_history`):**
   - Dashboard recent activity uses `sessionStorage` (`signconnect_dashboard_activity`); saved user sign/speech transcripts or session summaries have no MySQL table.
6. **Dataset / Training Metadata Log (Optional):**
   - Collected ISL landmark datasets (`ai/dataset/isl_landmarks.csv`) and future training metrics (`isl_gesture_metadata.json`) are stored strictly as local files; tracking collection sessions or model training runs in MySQL is missing if centralized auditing is desired.
