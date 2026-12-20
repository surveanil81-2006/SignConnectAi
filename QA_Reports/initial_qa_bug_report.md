# SignConnect AI – Initial QA Bug Report

**Date:** 2026-12-12  
**Project Path:** `C:\Users\Asus\Desktop\SignConnectAI`  
**Live Server Checked:** `http://127.0.0.1:5001`  
**Important Note:** No project source code was modified prior to this report.

---

## 1. Module-by-Module Initial Status Summary

| # | Module | Initial Status | Summary |
|---|--------|----------------|---------|
| 1 | Login & Registration | **FAIL** | `login.html`, `register.html`, `auth.js`, `auth.css`, `auth_routes.py`, `auth_controller.py` are empty stubs; `/api/auth/login` & `/api/auth/register` return `404`. |
| 2 | Dashboard & Linked Support Pages | **PARTIAL FAIL** | `index.html` and `dashboard.html` load (`200 OK`), but linked pages `profile.html`, `sign-learning.html`, `emergency.html` are empty `<main></main>` stubs. |
| 3 | Sign-to-Text / Camera | **PASS (API/Hardware)** / **NOT TESTED (Chrome)** | Physical webcam (`USB2.0 VGA UVC WebCam`) + MediaPipe API (`POST /api/sign/detect-landmarks`) returned `200 OK`; live Chrome `getUserMedia` UI blocked (`DevToolsActivePort` missing). |
| 4 | Text-to-Sign (50 Assets) | **PARTIAL FAIL** | All `50/50` ISL assets return `200 OK` and API matching works, **but `Pause` does not pause an active `<video>` element** (BUG-01). |
| 5 | Speech-to-Text | **NOT TESTED (Chrome)** | `speech-to-text.html` loads (`200 OK`) and `14` DOM IDs match `speech-to-text.js`, but live microphone & `SpeechRecognition` require Chrome. |
| 6 | Text-to-Speech | **NOT TESTED (Chrome)** | `text-to-speech.html` loads (`200 OK`) and `17` DOM IDs match `text-to-speech.js`, but live audio & `speechSynthesis` require Chrome. |
| 7 | Backend APIs | **PARTIAL FAIL** | `/api/health`, `/api/sign/health`, `/api/sign/detect-landmarks`, `/api/sign/text-to-sign-assets`, `/api/sign/text-to-sign` pass (`200`/`400`); auth/user/speech APIs unimplemented (`404`). |
| 8 | MySQL Database | **FAIL** | `MySQL80` service is running on `0.0.0.0:3306`, but `.env` does not exist, no Python MySQL driver is installed, and `db.py` / `schema.sql` / `user_model.py` are empty stubs. |
| 9 | Authentication & Security | **PARTIAL FAIL** | Path traversal (`/../backend/config.py`, `/../.env.example`) is blocked (`404`), **but CORS uses wildcard `*` and security headers (`X-Content-Type-Options`, `X-Frame-Options`) are missing** (BUG-04); no auth protection exists yet. |
| 10 | Responsive Design | **NOT TESTED (Chrome)** | CSS breakpoints exist in `frontend/css/responsive.css` (`1024px`, `768px`, `480px`), but rendered viewport layout could not be tested because Chrome DevTools MCP is unavailable. |

---

## 2. Confirmed Bugs & Gaps

### BUG-01 (High) — Text-to-Sign `Pause` button does not pause active `<video>` playback
- **Location:** `frontend/js/text-to-sign.js` (`pauseSequence()`)
- **Details:** Clicking **Pause** clears `state.playTimer` and sets `state.isPlaying = false`, but leaves any active `<video class="sign-media-element">` (`hello.mp4`, `thank_you.mp4`, `friend.mp4`, etc.) playing inside `#sign-viewer-stage`.
- **Action:** Fix in `frontend/js/text-to-sign.js` so `pauseSequence()` pauses the active `<video>` element and `playSequence()` resumes/plays cleanly.

### BUG-02 (High) — Blank `<main></main>` Stubs Linked from Navigation
- **Location:** `frontend/login.html` (`454` bytes), `frontend/register.html` (`457` bytes), `frontend/profile.html` (`461` bytes), `frontend/sign-learning.html` (`430` bytes), `frontend/emergency.html` (`426` bytes), `frontend/js/auth.js`, `frontend/css/auth.css`
- **Details:** Clicking **Login**, **Create Account**, **Profile Settings**, **Sign Language Learning**, or **Emergency** from `index.html` or `dashboard.html` opens empty `<main></main>` pages.
- **Scope Note:** Left as reported unimplemented modules per instruction *"STOP adding new features or vocabulary."*

### BUG-03 (High) — Missing Authentication APIs & MySQL Persistence
- **Location:** `backend/routes/auth_routes.py`, `backend/routes/user_routes.py`, `backend/controllers/auth_controller.py`, `backend/models/user_model.py`, `backend/database/db.py`, `backend/database/schema.sql`, `.env`
- **Details:** `POST /api/auth/register`, `POST /api/auth/login`, and `GET /api/user/profile` return `404 API endpoint not found`. `MySQL80` is listening on port `3306`, but `.env` and a MySQL driver are absent and database modules are 1-line placeholders.
- **Scope Note:** Documented as unimplemented; not fabricated without database credentials or schema design approval.

### BUG-04 (Medium) — Permissive Wildcard CORS & Missing Security Headers
- **Location:** `backend/app.py` (`CORS(app, resources={r"/api/*": {"origins": "*"}})`)
- **Details:** All `/api/*` responses return `Access-Control-Allow-Origin: *` and omit `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, and `Referrer-Policy`.
- **Action:** Restrict CORS to local development origins (`http://127.0.0.1:*`, `http://localhost:*`) and add standard HTTP security headers via `@app.after_request`.

### BUG-05 (Low) — Empty Automated Test Files (`tests/*.py`)
- **Location:** `tests/test_auth.py`, `tests/test_sign.py`, `tests/test_speech.py`
- **Details:** All three files contain only 1-line docstrings.

---

## 3. Blocked Browser Checks (Environment Prerequisite)
Chrome DevTools MCP could not connect (`ENOENT: C:\Users\Asus\AppData\Local\Google\Chrome\User Data\DevToolsActivePort`). Live browser verification of camera permissions, microphone permissions, Web Speech synthesis/recognition, `<video>`/`<img>` rendering, JS console errors, and mobile/desktop layouts remains **NOT TESTED** until remote debugging is enabled at `chrome://inspect/#remote-debugging`.
