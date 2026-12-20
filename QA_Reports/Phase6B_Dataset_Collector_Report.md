# SignConnect AI – Phase 6B ISL Webcam Landmark Dataset Collector Report

**Date:** 2026-12-12  
**Project Path:** `C:\Users\Asus\Desktop\SignConnectAI`  
**Scope:** Webcam-based MediaPipe 126-feature ISL landmark dataset collection system ONLY (no model trained yet; authentication and unrelated features untouched).

---

## 1. Files Created & Modified

| File | Purpose |
|---|---|
| `ai/dataset_collector.py` *(new)* | Extracts 1-hand/2-hand normalized 126-coordinate landmark vectors (`2 × 21 × 3`), validates labels against SignConnect AI's verified ISL references (`ATTRIBUTION.json`), rejects invalid/empty/degenerate/duplicate poses, saves/loads `ai/dataset/isl_landmarks.csv`, and summarizes counts per gesture. |
| `ai/dataset/README.md` *(updated)* | Documents CSV schema, sample collection steps, verified ISL labeling guidelines, multi-session recording workflow, participant privacy (zero raw images saved), and CSV backup/export instructions. |
| `backend/controllers/sign_controller.py` *(updated)* | Added `handle_dataset_summary`, `handle_collect_landmark_sample`, and `handle_export_dataset` while keeping all existing Sign-to-Text and Text-to-Sign endpoints intact. |
| `backend/routes/sign_routes.py` *(updated)* | Registered `GET /api/sign/dataset/summary`, `POST /api/sign/dataset/collect`, and `GET /api/sign/dataset/export`. |
| `frontend/sign-to-text.html` *(updated)* | Added the **ISL Landmark Dataset Collector** panel (`#dataset-collector-section`) reusing the existing `#webcam-video` & `#landmark-overlay` preview without modifying Sign-to-Text workflow. |
| `frontend/js/dataset-collector.js` *(new)* | Controls verified label autocomplete (`datalist`), session ID generation, sequential `450ms` CPU-friendly recording (`Start Recording` / `Stop Recording`), sample counters, progress bar, per-gesture count badges, validation alerts, and CSV export link. |
| `frontend/js/sign-recognition.js` *(updated)* | Coordinates with `dataset-collector.js` via `window.SignConnectDatasetRecording` so only one MediaPipe inference runs per frame during recording (keeping Intel i3 CPU load low) and dispatches `signconnect:camera-stopped`. |
| `tests/test_dataset_collector.py` *(new)* | Added 7 isolated unit & Flask API integration tests covering 126-feature normalization, validation, deduplication, CSV save/load/export, and regression checks. |

---

## 2. Dataset Format & Privacy Safeguards

- **Output File:** `ai/dataset/isl_landmarks.csv` (`133` columns: `sample_id`, `gesture_label`, `isl_reference`, `hand_count`, `handedness`, `recording_session_id`, `timestamp`, `f000`–`f125`).
- **One-Hand & Two-Hand Support:** Reuses `ISLSignClassifier.extract_landmark_features` (`63` wrist-centered, hand-span scaled coordinates per hand). Single-hand samples populate `f000`–`f062` and zero-pad `f063`–`f125`; two-hand samples populate all `126` features and record `handedness` (e.g., `Left+Right`).
- **Verified Label Gate:** Only labels matching verified entries in `frontend/assets/sign-animations/ATTRIBUTION.json` (`A`–`Z` and 24 verified ISL words, 50 labels total) are accepted. Arbitrary/unverified labels are rejected with HTTP `400`.
- **Duplicate & Empty Rejection:** Rejects `0` hands, `< 21` landmarks, non-finite/all-zero coordinates, and exact or near-identical (`tolerance <= 0.006`) duplicate poses within the same `gesture_label` + `recording_session_id`.
- **Privacy:** Zero raw webcam frames or video clips are saved on disk or in browser storage.

---

## 3. Verification & Test Results

### A. Syntax & Automated Unit / API Tests (`PASS`)
- `python -m py_compile ai/dataset_collector.py backend/controllers/sign_controller.py backend/routes/sign_routes.py tests/test_dataset_collector.py` -> **PASS** (`exit code 0`)
- `node --check frontend/js/dataset-collector.js` & `frontend/js/sign-recognition.js` -> **PASS** (`exit code 0`)
- `python -m unittest tests.test_dataset_collector tests.test_sign tests.test_auth -v` -> **`Ran 21 tests in 2.438s — OK`** (`7` new collector unit/API tests + `14` auth regression tests; existing `/api/sign/health` confirmed `gesture_model_trained: false`).

### B. Real Chrome Browser Verification (`PASS` for UI/Validation, `BLOCKED` for live webcam capture)
Executed in headless Chrome (`1366x768` & `375x812`) against `http://127.0.0.1:5001/sign-to-text.html`:
- **`datalist` Verified Labels Loaded:** `50` ISL labels (`PASS`)
- **Backend Health Banner:** `"Backend Connected on port 5001 (MediaPipe 21 landmarks, max 2 hands)"` (`PASS`)
- **Validation Alerts Verified:**
  - Empty label click -> `"Gesture Label Required"` (`PASS`)
  - Unverified label (`"UnverifiedSign999"`) -> `"Unverified ISL Label"` (`PASS`)
  - Valid label (`"Hello"`) while camera inactive -> `"Start Webcam First"` (`PASS`)
- **Desktop & Mobile Overflow:** `desktop_overflow: false`, `mobile_overflow: false` (`PASS`)
- **Console / Page / Network Errors:** `0` console errors, `0` page errors, `0` failed HTTP responses (`PASS`)
- **No Synthetic Data Written:** `ai/dataset/isl_landmarks.csv` does not exist yet (`real_csv_exists: false`), confirming no fake samples were stored (`PASS`).
- **Live Webcam Recording with Physical Hand (`BLOCKED`):** Capturing actual live frames via **Start Camera -> Allow -> Start Recording** with real hand gestures requires your explicit browser permission and physical hand presence in front of the webcam.

---

## 4. Next Steps for Data Collection (Ready to Use)

1. Open `http://127.0.0.1:5001/sign-to-text.html` in Google Chrome (`backend/app.py` is running on port `5001`).
2. Click **Start Camera** and allow webcam access.
3. Choose a verified ISL gesture (e.g., `Hello`, `Help`, `Water`, `A`) and click **Start Recording** across multiple sessions (`New Session ID`) with slight distance/angle variations.
4. Once sufficient genuine samples are collected and exported/backed up, proceed to model training when ready.
