# SignConnect AI – ISL Hand Landmark Dataset (`ai/dataset/`)

This directory stores genuine, webcam-captured **Indian Sign Language (ISL)** hand landmark data (`isl_landmarks.csv`) extracted with MediaPipe HandLandmarker.

> **Important:** Do not store synthetic/fabricated samples here, and do not train or claim full ISL recognition until genuine multi-session data has been collected and validated.

---

## 1. CSV Dataset Schema (`isl_landmarks.csv`)

Each row contains **133 columns**:
- `sample_id`: Unique sample identifier (`isl_<hex>`)
- `gesture_label`: Canonical verified ISL gesture label (checked against `frontend/assets/sign-animations/ATTRIBUTION.json`)
- `isl_reference`: Verified ISL source attribution name
- `hand_count`: `1` or `2` detected hands
- `handedness`: `Left`, `Right`, or `Left+Right`
- `recording_session_id`: Identifier grouping samples from one continuous session
- `timestamp`: UTC ISO-8601 timestamp
- `f000`–`f125`: **126 normalized coordinates** (`2 hands × 21 landmarks × 3 axes [x, y, z]`)
  - Hand 1 occupies `f000`–`f062` (wrist-centered & scaled by maximum hand span)
  - Hand 2 occupies `f063`–`f125` (`0.0` zero-padded when only 1 hand is present)

---

## 2. How to Collect Samples

1. Start the Flask backend (`python backend/app.py` on port `5001`) and open `http://127.0.0.1:5001/sign-to-text.html`.
2. Click **Start Camera** and grant explicit webcam permission.
3. Scroll to **ISL Landmark Dataset Collector**, select or enter a **Verified ISL Gesture Label** (e.g., `Hello`, `Help`, `Thank You`, `A`), set your **Target Samples** (e.g., `20`), and click **Start Recording**.
4. Hold the sign clearly in good lighting and subtly vary wrist tilt, hand height, and distance so duplicate-pose rejection does not skip frozen frames and the dataset stays diverse.
5. Click **Stop Recording** anytime or let it stop automatically when the target count is reached.

---

## 3. How to Label Gestures Safely

- Gesture labels **must match verified ISL references** documented in `frontend/assets/sign-animations/ATTRIBUTION.json` (ISLRTC, AI4Bharat INCLUDE Dataset, Mendeley/Kaggle ISL alphabets `A`–`Z`, and SignConnect AI's verified 24 ISL words).
- Unverified or arbitrary labels are rejected by `ai/dataset_collector.py` (`validate_gesture_label`).
- Never label unverified gestures or ASL-only signs as authentic ISL.
- If a word in ISL uses two hands (e.g., `Help`, `Thank You`, or two-handed fingerspelling letters), ensure **both hands** are visible in the webcam preview (`2 / 2` hands detected).

---

## 4. Collecting Multiple Recording Sessions

To avoid overfitting to a single background, angle, or lighting condition:
1. Click **New Session ID** (or enter a descriptive ID such as `sess_daylight_desk`) between separate takes.
2. Record at least `20–40` samples per gesture across `3+` different sessions (different lighting, clothing, slight distance changes, or different signers if available).
3. Keep each session short on CPU-bound laptops (Intel i3 captures ~2 frames/second cleanly).

---

## 5. Participant Privacy Protection

- **Zero Raw Media Saved:** Neither the Flask backend nor the frontend saves raw webcam images, screenshots, or video files to disk or browser storage.
- **Anonymous Numerical Coordinates Only:** Only anonymized, wrist-normalized relative `(x, y, z)` coordinates (`f000`–`f125`), hand count, handedness, session ID, and UTC timestamp are written to `isl_landmarks.csv`.
- **Explicit Consent:** Camera recording starts only after explicit user interaction (`Start Camera` + browser permission grant + `Start Recording`) and immediately releases camera tracks when stopped or closed.

---

## 6. Exporting and Backing Up the Dataset

- **In UI:** Click **Export CSV Backup** in the Dataset Collector panel on `sign-to-text.html`.
- **Direct API:** `GET http://127.0.0.1:5001/api/sign/dataset/export` downloads `isl_landmarks.csv`.
- **Direct File Backup:** Copy `ai/dataset/isl_landmarks.csv` to a safe external/versioned backup folder before modifying or training models.
