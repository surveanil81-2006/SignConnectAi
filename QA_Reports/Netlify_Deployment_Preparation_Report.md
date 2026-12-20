# Netlify Deployment Preparation Report – SignConnect AI

**Project:** SignConnect AI – Smart Sign Language Communication System  
**Date:** 2026-12-20  
**Scope:** Prepare the frontend for static Netlify deployment, centralize production API configuration, enable production CORS and WSGI startup for separate Flask + MySQL hosting, audit secrets, and verify all frontend routes and regression tests.

---

## 1. Architecture & Publish Directory Findings

- **Frontend Publish Directory:** `frontend/` (`14.44 MB`, 11 HTML pages, 4 CSS files, 13 JS files, `favicon.ico`, and 50 verified ISL assets inside `frontend/assets/sign-animations/`).
- **Frontend vs. Full Application Scope:** Netlify serves the static `frontend/` application only. Without a separately hosted Flask backend and MySQL database:
  - **Static / Client-Side Capable:** Landing Page (`/`), Dashboard UI, Sign Learning (all 50 verified ISL assets + `localStorage` progress), Speech-to-Text (Web Speech API), Text-to-Speech (`speechSynthesis`), Emergency Communication cards/`tel:` links, and Text-to-Sign client tokenization.
  - **Requires Hosted Flask + MySQL Backend:** Login/Registration/JWT Auth, MySQL-backed Profile/Learning Progress/Emergency Contacts sync, Sign-to-Text MediaPipe HandLandmarker (`/api/sign/detect-landmarks`), Dataset Collector CSV APIs, and Text-to-Sign API asset streaming.

---

## 2. Files Added & Updated

| File | Purpose |
| :--- | :--- |
| `netlify.toml` | Sets `publish = "frontend"`, security headers, `Permissions-Policy: camera=(self), microphone=(self)`, and asset caching headers. |
| `frontend/_redirects` | Optional Netlify `/api/*` reverse proxy template for same-origin backend proxying. |
| `frontend/js/config.js` | Central public runtime configuration (`window.SIGNCONNECT_CONFIG.API_BASE_URL` + `getSignConnectApiBaseUrl()`), keeping `127.0.0.1:5001` working locally while avoiding insecure HTTP localhost calls from HTTPS Netlify origins. |
| All 11 `frontend/*.html` pages | Included `<script src="js/config.js"></script>` prior to `js/main.js`. |
| 8 API JS modules (`auth.js`, `dashboard.js`, `dataset-collector.js`, `emergency.js`, `profile.js`, `sign-learning.js`, `sign-recognition.js`, `text-to-sign.js`) | Updated `getApiBaseUrl()` to delegate to `window.getSignConnectApiBaseUrl()` (including updating `text-to-sign.js` so it no longer hardcodes `http://127.0.0.1:5001` for fetches). |
| `backend/config.py` & `backend/app.py` | Added `$PORT` environment support and configurable `CORS_ORIGINS` env var alongside existing localhost regex rules. |
| `wsgi.py` & `backend/requirements-prod.txt` | Added WSGI app entry point and production Gunicorn dependency list for separate Linux backend hosting without altering Windows local requirements. |
| `.env.example` | Sanitized `DB_PASSWORD` back to `your_mysql_password` placeholder and added `CORS_ORIGINS` template entry. |
| `docs/netlify_deployment_guide.md` | Step-by-step instructions for deploying `frontend/` on Netlify, Flask on a separate Python host, and MySQL on a separate managed DB. |

---

## 3. Security Audit Note

- No MySQL credentials or JWT secrets exist in `frontend/`, `netlify.toml`, `wsgi.py`, or `backend/config.py`.
- During inspection, `.env.example` was found to contain a non-placeholder `DB_PASSWORD` value from an earlier session. It has been sanitized back to `DB_PASSWORD=your_mysql_password`. Because commit `fb9f02a` on GitHub (`https://github.com/surveanil81-2006/SignConnectAi`) previously included that `.env.example` version, rotating that local MySQL password (or scrubbing git history before public sharing) is strongly recommended.

---

## 4. Verification Results

| Check / Suite | Result |
| :--- | :--- |
| JS & Python Syntax (`node --check` on all 13 JS files + `py_compile` on `backend/config.py`, `backend/app.py`, `wsgi.py`) | **PASS** (`ALL_SYNTAX_OK`) |
| Simulated Netlify Static Routes in Chrome (`verify_netlify_prep.py` serving `frontend/` on isolated HTTP port) | **PASS** — All 12 routes (`/`, `/index.html`, `/dashboard.html`, `/login.html`, `/register.html`, `/profile.html` → `/login.html?auth=required`, `/sign-to-text.html`, `/text-to-sign.html`, `/speech-to-text.html`, `/text-to-speech.html`, `/sign-learning.html`, `/emergency.html`) returned HTTP `200`, `has_config_helper: true`, `page_errors: []`, `missing_local_assets: []` |
| Production API URL & CORS Checks (`verify_netlify_prep.py`) | **PASS** — `getSignConnectApiBaseUrl()` resolves `http://127.0.0.1:5001` locally and configured HTTPS backend origin in production; Flask CORS allows configured `https://signconnect-ai.netlify.app` and rejects unknown origins |
| Offline Regression Suite (`test_auth`, `test_dataset_collector`, `test_gesture_training`, `test_sign`, `test_speech`) | **PASS** (`Ran 31 tests in 12.236s — OK`; `test_sign.py` and `test_speech.py` remain 64-byte placeholders) |
| Live MySQL Integration & Security Tests (`test_phase8a_mysql`, `test_phase8b_security`) | **PASS** (`Ran 10 tests in 6.715s — OK`) |
