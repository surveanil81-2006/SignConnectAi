# SignConnect AI – Phase 6C Real ISL Dataset Collection & Validation Report

**Date:** 2026-12-12  
**Project Path:** `C:\Users\Asus\Desktop\SignConnectAI`  
**Backend:** `http://127.0.0.1:5001` (`gesture_model_trained: false` — no model trained yet)  
**Compliance Note:** Zero synthetic/fabricated samples created; webcam recording was not started automatically; no model accuracy is claimed without real data & evaluation.

---

## 1. Current Dataset & Collector Inspection

- **`ai/dataset/isl_landmarks.csv` Exists:** **No** (`dataset_exists: false`, `total_samples: 0`)
- **Verified ISL Labels Available:** **50 verified labels** sourced from `frontend/assets/sign-animations/ATTRIBUTION.json`:
  - **26 Alphabets (`A`–`Z`):** `Ayesha Hannure et al. — Indian Sign Language Alphabet Dataset` (`Apache-2.0`)
  - **17 Words (`.gif`):** `Help`, `Water`, `Yes`, `No`, `Please`, `Sorry`, `Good`, `Good Morning`, `Eat`, `Drink`, `Food`, `Family`, `Mother`, `Medicine`, `Emergency`, `Police`, `Name` — `ISLRTC Indian Sign Language Dictionary (data.gov.in / MIT re-encode)` (`MIT / ISLRTC Acknowledgement (Non-Commercial)`)
  - **7 Words (`.mp4`):** `Hello`, `Thank You`, `Friend`, `Hospital`, `Market`, `Okay`, `School` — `AI4Bharat INCLUDE Dataset (via vidit031/isl-isolated-40words)` (`CC BY 4.0`)
- **Dataset API Verification (`http://127.0.0.1:5001`):**
  - `GET /api/sign/dataset/summary` -> **HTTP 200** (`50` verified labels, `126` features, `0` samples)
  - `GET /api/sign/dataset/export` -> **HTTP 200** (`133`-column CSV header, `0` data rows)
  - `GET /api/sign/dataset/validate` -> **HTTP 200** (`ready_for_training: false`, clear diagnostic status)

---

## 2. Static vs. Dynamic ISL Signs (Technical Distinction)

| Category | Examples in Project Assets | Landmark Requirements | Suitability for Phase 6 First Static Model |
|---|---|---|---|
| **Static ISL Gestures** | Letters `C`, `L`, `V` (`a`–`z.jpg`) | Held stationary handshape at a single moment in time (`1` frame × `126` features). | **Suitable now** — directly matches SignConnect AI's per-frame `126`-coordinate landmark vector. |
| **Dynamic / Motion ISL Signs** | `Hello`, `Thank You`, `Help`, `Water`, `Yes`, `No`, `Please` | Continuous hand/arm movement trajectory over `10–30+` frames (many also involve two-hand interaction or facial/chest orientation). | **Not suitable for single-frame static classification** — requires temporal sequence modeling (e.g., sliding frame buffer) in a later phase. |

---

## 3. Recommended Collection Plan: First 3 Static ISL Gestures

Selected directly from visually inspected reference assets (`frontend/assets/sign-animations/c.jpg`, `l.jpg`, `v.jpg`) in the **Ayesha Hannure et al. — Indian Sign Language Alphabet Dataset (`Apache-2.0`)**:

| Label | Handedness / Visual Reference | Geometric Distinction | Minimum Samples | Target Sessions |
|---|---|---|---|---|
| **`C`** | 1 hand (`c.jpg`) — curved thumb and fingers forming an open `C` shape | Curved open arch (clearly distinct from extended straight fingers) | **30–40 samples** | **3+ sessions** |
| **`L`** | 1 hand (`l.jpg`) — thumb and index extended at ~90°, remaining fingers curled | Perpendicular thumb + index (`L` angle) | **30–40 samples** | **3+ sessions** |
| **`V`** | 1 hand (`v.jpg`) — index and middle fingers extended in a `V`, thumb/ring/pinky curled | Two spread upper fingers (`V` shape) | **30–40 samples** | **3+ sessions** |

### Session & Balance Guidelines
- **Minimum Collection Target:** At least **30 samples per gesture** (`90+` total samples across `C`, `L`, `V`), aiming for equal counts (`imbalance_ratio <= 1.5`, ideally `1.0`).
- **Multi-Session Recording (`3+` sessions per gesture):** Click **New Session ID** between takes and vary lighting (daylight/lamp), camera distance (~40–70 cm), slight wrist rotation, and background so the model generalizes across sessions rather than memorizing one frame setup.

---

## 4. Dataset Quality Validation Implementation & Results

Added `validate_dataset_quality()` in `ai/dataset_collector.py`, CLI check (`python -m ai.dataset_collector validate`), and API endpoint `GET /api/sign/dataset/validate` checking:
1. **Missing / Corrupt Landmarks:** Counts rows with missing metadata, invalid `hand_count`, non-finite coordinates, or zero-span landmarks (`corrupt_row_count`).
2. **Duplicate Samples:** Flags exact (`pose_hash`) and near-identical (`tolerance <= 0.006`) repeats per label.
3. **Class Balance:** Reports `counts_by_label`, `min_count`, `max_count`, `imbalance_ratio`, and `underrepresented_labels` (`< 30` samples).
4. **Recording Sessions:** Tracks `sessions_per_label` and flags labels collected in fewer than `3` sessions.

### Validation Test Results (`PASS`)
- `python -m py_compile ...` -> **PASS** (`exit code 0`)
- `python -m unittest tests.test_dataset_collector tests.test_sign tests.test_auth -v` -> **`Ran 22 tests in 1.958s — OK`** (`8` collector/validation unit+API tests + `14` auth tests)
- **Current Real Dataset Quality Output (`python -m ai.dataset_collector validate`):**
  - `dataset_exists: false`, `total_rows: 0`, `valid_samples: 0`, `ready_for_training: false`
  - Issue reported: `"No genuine dataset file exists yet at ai/dataset/isl_landmarks.csv."`

---

## 5. Exact Manual Steps for You to Collect Genuine Samples

1. Open Chrome and navigate to **`http://127.0.0.1:5001/sign-to-text.html`** (backend is running on port `5001`).
2. Click **Start Camera** and click **Allow** when Chrome prompts for webcam access. Verify the 21-point hand overlay appears cleanly when holding up one hand.
3. Scroll down to **ISL Landmark Dataset Collector**:
   - **Session 1 (`sess_...`):** Type **`C`** in **Verified ISL Gesture Label**, keep **Target Samples** at `10` (or `15`), click **Start Recording**, and hold the ISL `C` sign while subtly shifting distance/tilt until target finishes. Click **New Session ID**, repeat for **`L`**, then click **New Session ID** and repeat for **`V`**.
   - **Session 2 & Session 3:** Change lighting or seating angle slightly, click **New Session ID**, and record another `10–15` samples each for **`C`**, **`L`**, and **`V`** until each label reaches **at least `30` samples across `3` sessions**.
4. Click **Export CSV Backup** (optional) to save a copy of `isl_landmarks.csv`.
5. Run the dataset quality report command (or ask me to generate the post-collection report):
   - Open `http://127.0.0.1:5001/api/sign/dataset/validate` in your browser, **or** run:
     ```powershell
     & "C:\Users\Asus\AppData\Local\Python\pythoncore-3.15-64\python.exe" -m ai.dataset_collector validate
     ```
   - Tell me once your genuine samples are saved so I can verify `ready_for_training: true` and generate the post-collection quality report!
