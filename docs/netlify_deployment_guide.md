# SignConnect AI – Production Deployment Guide (Netlify + Flask + MySQL)

**Important Architecture Note:** Netlify hosts **static frontend files only** (`frontend/`). Your Python Flask backend (MediaPipe hand tracking, Text-to-Sign API, authentication) and MySQL database cannot run inside Netlify's static CDN and must be hosted separately.

---

## 1. Deploy the Frontend to Netlify

- **Repository / Folder:** Connect your GitHub repository or upload the project folder.
- **Publish Directory:** `frontend` (already configured in `netlify.toml`)
- **Build Command:** Leave blank (pure static HTML, CSS, JS, and verified ISL media assets; `14.44 MB`).
- **Headers (`netlify.toml`):** Automatically sets `Permissions-Policy: camera=(self), microphone=(self)` so browser webcam and microphone access remain enabled on HTTPS.

### Connect Frontend to Your Hosted Flask Backend
Choose **one** of these options before deploying to Netlify:

1. **Runtime Config (`frontend/js/config.js` — recommended):**
   Set `API_BASE_URL` to your hosted Flask backend origin (without a trailing slash), then redeploy:
   ```js
   window.SIGNCONNECT_CONFIG = {
     API_BASE_URL: 'https://your-signconnect-api.onrender.com'
   };
   ```
2. **Netlify Reverse Proxy (`frontend/_redirects`):**
   Keep `API_BASE_URL: ''` in `frontend/js/config.js` and uncomment the proxy rule in `frontend/_redirects`:
   ```
   /api/*  https://your-signconnect-api.onrender.com/api/:splat  200
   ```

> **Security Rule:** Never place MySQL passwords, `JWT_SECRET_KEY`, or `.env` files inside `frontend/` or `config.js`.

---

## 2. Host the Python Flask Backend Separately

Deploy the full repository root (`SignConnectAI`) to a Python cloud host such as **Render**, **Railway**, **Fly.io**, or a **Linux VPS**:

- **Install Command:**
  ```bash
  pip install -r backend/requirements-prod.txt
  ```
- **Start Command:**
  ```bash
  gunicorn wsgi:app --bind 0.0.0.0:$PORT --workers 1 --timeout 120
  ```
  *(Note: `backend/config.py` reads `$PORT` automatically if set. Because MediaPipe HandLandmarker + OpenCV consume significant memory, allocate at least **512 MB–1 GB RAM** when running camera landmark inference in the cloud.)*
- **Required Backend Environment Variables (set in host dashboard, never commit to Git):**
  - `FLASK_HOST=0.0.0.0`
  - `FLASK_DEBUG=false`
  - `CORS_ORIGINS=https://<your-netlify-site>.netlify.app` *(comma-separated if multiple origins)*
  - `JWT_SECRET_KEY=<long-random-32+-character-secret>`
  - `JWT_EXPIRATION_MINUTES=60`
  - `DB_HOST=<managed-mysql-host>`
  - `DB_PORT=<managed-mysql-port>`
  - `DB_NAME=signconnect_ai`
  - `DB_USER=<mysql-user>`
  - `DB_PASSWORD=<mysql-password>`

---

## 3. Host the MySQL Database Separately

1. Provision a **MySQL 8.x** database instance (for example: Aiven for MySQL, Railway MySQL, AWS RDS, or Azure Database for MySQL) and create database `signconnect_ai`.
2. Run the existing idempotent database initialization & migrations against your remote MySQL environment:
   - Base table (`users`): `backend/database/schema.sql`
   - Phase 8A tables (`revoked_tokens`, `user_preferences`, `learning_progress`, `emergency_contacts`): `backend/database/migrations/002_phase8a_tables.sql` (or `python backend/database/migrate.py` with production DB env vars set).
3. Restrict MySQL firewall/network access to your hosted Flask backend and require SSL/TLS where supported by your cloud MySQL provider.
