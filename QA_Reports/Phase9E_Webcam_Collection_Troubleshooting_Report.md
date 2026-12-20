# Phase 9E – Live Webcam Dataset Collection Troubleshooting Report

**Project:** SignConnect AI – Smart Sign Language Communication System  
**Date:** 2026-12-13  
**Scope:** End-to-end troubleshooting of why live webcam recording did not produce saved samples in `ai/dataset/isl_landmarks.csv`, live UI diagnostics implementation, Chrome pipeline verification, and regression testing.

---

## 1. End-to-End Pipeline Inspection & Findings

| Pipeline Stage | Verified Behavior / Finding | Status |
| :--- | :--- | :--- |
| **1. Camera Permission & Webcam Device** | Non-headless Chrome check detected a physical `videoinput` device with `navigator.permissions` (`camera`) at `"prompt"`. Server logs showed no `POST /api/sign/detect-landmarks` or `POST /api/sign/dataset/collect` calls had been submitted from a live granted webcam session. | **Verified** |
| **2. Start / Stop Recording Event Handlers** | `#collector-start-btn` binds `startRecording` and `#collector-stop-btn` binds `stopRecording`. Fixed an async UI race in `captureSingleSample()` where clicking **Stop Recording** while `POST /api/sign/dataset/collect` was in flight could briefly overwrite the status back to `Recording (...)` upon completion. | **Fixed & Verified** |
| **3. Label & Session ID Validation** | `#collector-session-input` auto-populates `sess_YYYYMMDD_HHMMSS` on load; `#collector-label-input` normalizes against the 50 verified ISL labels in `ATTRIBUTION.json` (e.g., `C`, `L`, `V`). | **Verified** |
| **4. Capture Timer Loop** | `startRecording()` calls `captureSingleSample()` immediately and `scheduleNextCapture()` repeats every `450 ms` while `state.recording === true`. Fixed silent rescheduling when `captureFrameDataUrl()` returns `null` (`video.readyState < 2`), now reporting waiting state in diagnostics. | **Fixed & Verified** |
| **5. Landmark Data & Frame Flow** | `captureSingleSample()` captures the active `#webcam-video` canvas frame as JPEG base64 (`data:image/jpeg;base64,...`) and sends it to `POST /api/sign/dataset/collect`, where `handle_collect_landmark_sample()` invokes `process_base64_frame()` (MediaPipe `HandTracker`, 21 landmarks/hand, max 2 hands). Fixed frozen landmark status during recording by updating diagnostics and `SignConnectRecognition.renderResult` when frames are skipped for `0` detected hands. | **Fixed & Verified** |
| **6. `POST /api/sign/dataset/collect` Call & Payload Schema** | Confirmed Chrome sends `{ "image": "data:image/jpeg;base64,...", "gesture_label": "C", "session_id": "sess_..." }`, matching `handle_collect_landmark_sample()` in `backend/controllers/sign_controller.py`. | **Verified** |
| **7. Live UI Diagnostics Panel** | Added real-time diagnostics in `#dataset-collector-section` displaying Camera & Permission, Capture Timer ticks, Label & Session validity, Landmark Stream status, and CSV Save / Skip status, synced with new `signconnect:camera-started`, `signconnect:camera-error`, and `signconnect:landmarks-updated` events. | **Implemented & Verified** |

---

## 2. Files Modified

| File | Changes Made |
| :--- | :--- |
| `frontend/sign-to-text.html` | Added the **Live Collection Diagnostics** panel (`#collector-diag-camera`, `#collector-diag-timer`, `#collector-diag-validation`, `#collector-diag-landmarks`, `#collector-diag-save`) inside `#dataset-collector-section`. |
| `frontend/js/sign-recognition.js` | Dispatched `signconnect:camera-started`, `signconnect:camera-error`, and `signconnect:landmarks-updated` custom events so the dataset collector stays synced with webcam and detection state. |
| `frontend/js/dataset-collector.js` | Added live permission/video/timer/label/landmark/save diagnostic rendering, safe JSON response parsing, visible feedback when waiting for video readiness or skipped frames, and stopped in-flight recording state races after clicking Stop Recording. |

---

## 3. Chrome Verification Results

### A. Unmocked Real Chrome Hardware Permission Check (`check_phase9e_devices.py`)
- `navigator.permissions.query({ name: 'camera' })`: `"prompt"`
- `enumerateDevices()` video inputs: `1` (`kind: "videoinput"`)
- **Note:** Automated tests did not force or record real physical webcam footage without explicit user permission.

### B. Chrome Capture Loop, Payload & Responsive UI Verification (`verify_phase9e_diagnostics.py`)
Executed in Chrome using Chrome's synthetic fake video stream (`--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`) with `POST /api/sign/dataset/collect` intercepted via `page.route` so **no fake samples touched production storage**:
- **Inactive Camera Guard:** Clicking Start Recording before Start Camera displayed `"Start Webcam First"` (`alert_title`), `diag_validation: "Valid: \"C\" | sess_20261213_134438"` (**PASS**).
- **Active Capture Timer & Schema Check:** After clicking `#start-camera-btn` and `#collector-start-btn`, the `450 ms` timer fired `3` times (`diag_camera: "Active (640x480, ready=4)"`, `diag_timer: "Active (450 ms loop, tick #3)"`), sending valid JSON payloads (`has_image: true`, `image_len: 9947`, `gesture_label: "C"`, `session_id: "sess_20261213_134438"`) (**PASS**).
- **Skipped-Frame Live Diagnostics:** Returned HTTP `400` (`No hands detected`) updated `diag_landmarks` to `"0 hands detected (frame skipped)"` and `diag_save` to `"Skipped #3 (HTTP 400, 0 saved)"` (**PASS**).
- **Stop Controls & Cleanup:** Clicking Stop Recording and Stop Camera updated `diag_timer` to `"Stopped (3 ticks)"`, re-enabled Start Recording, and disabled Stop Recording (**PASS**).
- **Responsive Overflow & Production CSV Safety:** `desktop_overflow: false` (`1366×768`), `mobile_overflow: false` (`375×812`), `page_errors: []`, `prod_csv_still_absent: true` (**PASS**).

---

## 4. Syntax & Regression Test Results

| Check / Suite | Result |
| :--- | :--- |
| `node --check frontend/js/sign-recognition.js` & `frontend/js/dataset-collector.js` | **PASS** (exit code `0`) |
| `unittest tests.test_auth tests.test_dataset_collector tests.test_gesture_training tests.test_sign tests.test_speech -v` | **PASS** (`Ran 31 tests in 6.877s — OK`; `test_sign.py` and `test_speech.py` remain 64-byte placeholders) |
| `unittest tests.test_phase8a_mysql tests.test_phase8b_security -v` | **PASS** (`Ran 10 tests in 7.068s — OK`) |

---

## 5. Manual Real-Webcam Test Still Required

Because real physical hand gestures with explicit user camera permission have not yet been recorded in Chrome (`ai/dataset/isl_landmarks.csv` remains absent with `0` genuine samples), the following manual test is still required:
1. Open `http://127.0.0.1:5001/sign-to-text.html` in Chrome.
2. Click **Start Camera**, click **Allow** on Chrome's webcam permission prompt, and verify **Camera & Permission** shows `Active (<width>x<height>, ready=4)`.
3. Hold your hand clearly in front of the camera and verify **Landmark Stream** shows `1 hand(s), 21 pts/hand`.
4. Enter `C` under **Verified ISL Gesture Label**, confirm **Label & Session** shows `Valid: "C" | sess_...`, and click **Start Recording**.
5. Verify **CSV Save Status** displays `HTTP 201 Saved isl_...` and `ai/dataset/isl_landmarks.csv` is created on disk.
6. Repeat across **3+ distinct sessions** (using **New Session ID**) for `C`, `L`, and `V` (`30+` samples each) before model training.
