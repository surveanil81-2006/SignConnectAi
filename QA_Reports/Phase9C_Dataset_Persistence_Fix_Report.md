# Phase 9C – Dataset Collection Persistence Fix Report

**Project:** SignConnect AI – Smart Sign Language Communication System  
**Date:** 2026-12-13  
**Scope:** Investigation and fix of the mismatch where the Dataset Collector UI showed increasing sample counts while `ai/dataset/isl_landmarks.csv` did not exist and `GET /api/sign/dataset/summary` returned `0` samples.

---

## 1. Root Cause Analysis

1. **No Completed Live Collection Saves Found in Server Logs:**
   - Inspection of the project's Flask server logs showed **`0` `POST /api/sign/dataset/collect` requests** sent from earlier browser sessions (only page loads such as `GET /sign-to-text.html` and landmark checks such as `POST /api/sign/detect-landmarks` were recorded).
2. **Optimistic UI Counter & Error-Handling Masking (`frontend/js/dataset-collector.js`):**
   - When handling `POST /api/sign/dataset/collect` responses, `captureSingleSample()` fell back to optimistic incrementing (`state.totalSamples = data.total_samples || state.totalSamples + 1` and `state.sessionSaved += 1`) as long as `data.success` was truthy, without verifying explicit disk-persistence confirmation (`data.persisted === true`, `data.sample_id`, and numeric `data.total_samples`).
   - Server errors (`resp.status >= 500`) were caught as `"Frame Skipped"` instead of stopping recording and surfacing `"Save Failed"`.
3. **Unawaited Refresh & Browser Caching Window (`frontend/js/dataset-collector.js`, `backend/controllers/sign_controller.py`):**
   - `captureSingleSample()` triggered `refreshDatasetSummary(false)` without `await` and without `cache: 'no-store'` / `Cache-Control: no-store`, allowing stale `0`-count GET responses or out-of-order UI updates.
4. **No Explicit Flush / `os.fsync` & Post-Write Verification (`ai/dataset_collector.py`):**
   - `save_landmark_sample()` appended to `ai/dataset/isl_landmarks.csv` without flushing to OS buffers (`fh.flush()`, `os.fsync(fh.fileno())`) or performing a read-back verification of the written `sample_id` and `126` feature columns before returning HTTP `201`.

---

## 2. Files Modified

| File | Summary of Changes | Status |
| :--- | :--- | :--- |
| `ai/dataset_collector.py` | Imported `os`; updated `save_landmark_sample()` to call `fh.flush()` and `os.fsync(fh.fileno())`, read back the CSV on disk to verify the saved `sample_id` and `126` features (`RuntimeError` if missing), and return `"persisted": True`. | Modified & Tested |
| `backend/controllers/sign_controller.py` | Added `"Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"` headers to `handle_dataset_summary()` and `handle_validate_dataset()`. | Modified & Tested |
| `frontend/js/dataset-collector.js` | Added `summarySeq` request ordering guard; enforced `cache: 'no-store'` on summary/validation GETs; stopped recording with `"Save Failed"` on `resp.status >= 500`; required `data.success === true && data.persisted === true && data.sample_id && typeof data.total_samples === 'number'` before updating counters; awaited `refreshDatasetSummary(false)`. | Modified & Tested |
| `tests/test_dataset_collector.py` | Added regression test `test_09_persisted_flag_126_features_and_cache_headers` checking CSV column count (`133` total = `7` metadata + `126` features), `"persisted": True`, and `Cache-Control: no-store` headers. | Added & Passed |

---

## 3. End-to-End Trace & Chrome Verification Results

### A. Frame-to-CSV Trace (Genuine 2-Hand ISL Frames)
- Executed against `create_app().test_client()` using an isolated temporary CSV:
  - Frames 12 and 18 from genuine ISL clip `okay.mp4`: `POST /api/sign/dataset/collect` returned HTTP `201` (`hands=2`, `133` CSV columns, `SUMMARY: 2 {'Okay': 2}`, `VALIDATE: 2 {'Okay': 2}`, `CORRUPT: 0`).
  - Frame 24 (no hand visible): returned HTTP `400` cleanly without saving a record.

### B. Real Chrome Browser Persistence & Reload Test (`run_phase9c_e2e.py`)
Ran against Flask on `http://127.0.0.1:5001` with an isolated temporary CSV so the project's real dataset directory remained untouched:
- **Unconfirmed Save Rejection (`rejects_unconfirmed_save`):** Simulated missing `persisted` confirmation → `total_count: "0"`, `alert_title: "Recording Stopped"`, `status: "Save Failed"` (**PASS**).
- **Real Frame Recording (`after_real_record`):** Recorded 2 genuine hand frames → `session_count: "2"`, `total_count: "2"`, `monitor_valid: "2"`, `alert_title: "Recording Complete"` (**PASS**).
- **Persistence Across Page Reload (`after_page_reload`):** Reloaded the page and verified backend-driven hydration → `total_count: "2"`, `monitor_valid: "2"`, `okay_badge: "Okay (2)"` (**PASS**).
- **CSV Disk Verification (`csv_disk_verification`):** `exists: true`, `saved_rows: 2`, `feature_columns_per_row: 126`, `labels: ["Okay", "Okay"]`, `hand_counts: [2, 2]` (**PASS**).
- **Browser Health:** `console_errors: []`, `page_errors: []`, `real_project_csv_clean: true` (**PASS**).

---

## 4. Regression Test & Syntax Check Results

| Check / Suite | Command / Scope | Result |
| :--- | :--- | :--- |
| Python & JS Syntax Checks | `py_compile` (`ai/dataset_collector.py`, `backend/controllers/sign_controller.py`, `tests/test_dataset_collector.py`) + `node --check frontend/js/dataset-collector.js` | **PASS** (exit code `0`) |
| Offline Unittest Suites | `test_auth`, `test_dataset_collector` (including `test_09_persisted_flag_126_features_and_cache_headers`), `test_gesture_training`, `test_sign`, `test_speech` | **PASS** (`31 tests in 10.211s — OK`) |
| Live MySQL Security & Integration Tests | `unittest tests.test_phase8a_mysql tests.test_phase8b_security -v` | **PASS** (`10 tests in 7.503s — OK`) |

---

## 5. Current Project Data & Model State

- `ai/dataset/isl_landmarks.csv` remains cleanly absent (`0` genuine user samples recorded; no synthetic samples added).
- `gesture_model_trained` remains `false`; no gesture classification model has been trained yet.
- Existing `users` MySQL records and Phase 8A/8B tables were preserved without modification.
