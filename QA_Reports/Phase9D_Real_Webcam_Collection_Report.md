# Phase 9D – Real Webcam Dataset Collection Verification Report

**Project:** SignConnect AI – Smart Sign Language Communication System  
**Date:** 2026-12-13  
**Scope:** Read-only inspection and verification of genuine collected webcam samples in `ai/dataset/isl_landmarks.csv`, dataset quality metrics (`C`, `L`, `V`, sessions, 126 features, duplicates/invalid rows), Flask restart and browser reload consistency, and regression tests.

---

## 1. Production Dataset CSV Inspection

- **Target CSV Path:** `C:\Users\Asus\Desktop\SignConnectAI\ai\dataset\isl_landmarks.csv`
- **CSV File Exists:** `False` (`ai/dataset/` currently contains only `README.md` — `4,080` bytes)
- **Genuine Samples Collected:** **`0`**
- **Server Activity Check:** Prior Flask session logs recorded `GET /sign-to-text.html`, `GET /api/sign/dataset/summary`, `GET /api/sign/dataset/validate`, and `GET /api/sign/health` (`HTTP 200`), with **`0`** `POST /api/sign/dataset/collect` upload requests sent yet from a live user webcam recording session.
- **Model Status (`get_model_status_details()`):**
  - `model_trained`: `false`
  - `model_file_exists`: `false` (`isl_gesture_model.pkl` not present; training blocked until real dataset passes validation)
  - `metadata_file_exists`: `false`

---

## 2. Dataset Summary & Quality Validator Output

Results from `get_dataset_summary()` and `validate_dataset_quality()` on `C:\Users\Asus\Desktop\SignConnectAI\ai\dataset\isl_landmarks.csv`:

| Metric | Observed Value | Requirement for Training | Status |
| :--- | :--- | :--- | :--- |
| `dataset_exists` | `false` | `true` | Pending Collection |
| `total_rows` / `valid_samples` | `0` / `0` | `>= 30` per class | **BLOCKED (Empty)** |
| `unique_gestures` | `0` | `>= 2` classes (`C`, `L`, `V`) | **BLOCKED (Empty)** |
| `feature_count` | `126` | `126` (2 hands × 21 landmarks × 3 coords) | Configured |
| `corrupt_row_count` | `0` | `0` invalid rows | Clean (No corrupt rows) |
| `exact_duplicate_count` / `near_duplicate_count` | `0` / `0` | Low duplicates | Clean |
| `sessions_count` (`total_sessions`) | `0` | `>= 3` distinct sessions per class | **BLOCKED (Empty)** |
| `ready_for_training` | `false` | `true` | **NOT READY** |

### Target Gesture Breakdown (`C`, `L`, `V`)

| Gesture Class | Observed Samples | Target Samples | Distinct Sessions | Target Sessions | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **C** | `0` | `30` | `0` | `3` | Missing (`0 / 30` samples, `0 / 3` sessions) |
| **L** | `0` | `30` | `0` | `3` | Missing (`0 / 30` samples, `0 / 3` sessions) |
| **V** | `0` | `30` | `0` | `3` | Missing (`0 / 30` samples, `0 / 3` sessions) |

Validator `issues`:
- `No genuine dataset file exists yet at ai/dataset/isl_landmarks.csv.`

---

## 3. Flask Restart & Browser Reload Persistence Verification

Restarted the Flask backend (`backend/app.py` on `http://127.0.0.1:5001`) and verified `http://127.0.0.1:5001/sign-to-text.html` in isolated Chrome (`1366×768`) before and after `page.reload(wait_until="networkidle")`:

- **Initial & Reloaded UI State Match (`states_match`):** `true` (**PASS**)
- **Displayed UI Counts (Initial & After Reload):**
  - `collector-total-count`: `"0"`
  - `monitor-valid-samples`: `"0"`
  - `monitor-invalid-samples`: `"0"`
  - `monitor-duplicate-samples`: `"0 (0 exact, 0 near)"`
  - `monitor-total-sessions`: `"0"`
  - `monitor-unique-gestures`: `"0"`
  - `monitor-training-status`: `"Not Ready"`
  - `monitor-eligibility-text`: `"Not Ready for Training"`
  - `C` / `L` / `V` cards: `"Missing (0)"`, `"0 / 30 samples"`, `"0 / 3 sessions"`
  - `backend-status-text`: `"Backend Connected on port 5001 (MediaPipe 21 landmarks, max 2 hands)"`
- **Browser Errors:** `console_errors: []`, `page_errors: []`, `failed_responses: []` (**PASS**)

---

## 4. Regression Test Results

| Test Suite | Command | Result |
| :--- | :--- | :--- |
| Offline Unit & API Tests (`test_auth`, `test_dataset_collector`, `test_gesture_training`, `test_sign`, `test_speech`) | `python -m unittest tests.test_auth tests.test_dataset_collector tests.test_gesture_training tests.test_sign tests.test_speech -v` | **PASS** (`Ran 31 tests in 8.960s — OK`; note `test_sign.py` and `test_speech.py` are empty placeholder files) |
| Live MySQL Integration & Security Tests (`test_phase8a_mysql`, `test_phase8b_security`) | `python -m unittest tests.test_phase8a_mysql tests.test_phase8b_security -v` | **PASS** (`Ran 10 tests in 7.609s — OK`) |

---

## 5. Remaining Blockers & Next Required Action

1. **Blocker:** Manual webcam sample collection has not yet been performed (`ai/dataset/isl_landmarks.csv` does not exist; `0` genuine samples collected).
2. **No Synthetic Samples Added / Model Untrained:** No temporary, synthetic, or fake samples were written to production CSV, and `isl_gesture_model.pkl` was **not** trained.
3. **Manual Collection Steps Required Before Model Training:**
   1. Open `http://127.0.0.1:5001/sign-to-text.html` in Chrome and click **Start Camera**.
   2. Verify your hand appears cleanly with **21 landmarks** detected in the live preview.
   3. In **ISL Landmark Dataset Collector**, select `C`, confirm a **Recording Session ID**, set target samples (e.g., `10–15` per session), and click **Start Recording**.
   4. Click **New Session ID** between sessions and repeat across at least **3 distinct sessions** (varying hand position/distance/lighting) until `C` reaches **`30+` samples across `3+` sessions**.
   5. Repeat the same multi-session collection process for `L` and `V`.
   6. Click **Refresh Dataset Status** in the Monitoring Dashboard and confirm `Eligible for Training` before running `ai/train_gesture_model.py`.
