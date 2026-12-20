# SignConnect AI – Phase 9B Real Dataset Validation & AI Model Training Report

**Date:** 2026-12-13  
**Project Path:** `C:\Users\Asus\Desktop\SignConnectAI`  
**Live Server:** `http://127.0.0.1:5001`  
**Training Outcome:** **NOT TRAINED (BLOCKED — Dataset Validation Failed / No Genuine Samples Collected Yet)**

> **Integrity Guarantee:** Zero synthetic/fabricated samples were created, validation gates were strictly enforced, and no model was trained against an empty dataset.

---

## 1. Real Dataset Inspection & Quality Validator Output

| Check | Observed Value |
|---|---|
| `ai/dataset/isl_landmarks.csv` exists on disk | **No (`False`, 0 bytes)** |
| Valid collected samples | **0** |
| Sample counts (`C`, `L`, `V`) | **`C`: 0**, **`L`: 0**, **`V`: 0** |
| Recording sessions count | **0** |
| Class balance / duplicate check | N/A (`0` rows; `balanced: false`) |
| `python -m ai.dataset_collector validate` | `ready_for_training: false`, `issues: ["No genuine dataset file exists yet at ai/dataset/isl_landmarks.csv."]` |
| `GET /api/sign/dataset/summary` (`127.0.0.1:5001`) | HTTP `200` (`total_samples: 0`, `50` `verified_labels`) |
| `GET /api/sign/model/status` (`127.0.0.1:5001`) | HTTP `200` (`model_trained: false`, `model_file_exists: false`, `dataset_ready_for_training: false`) |

### What Is Missing Before Model Training Can Run
To pass `train_isl_gesture_model()` requirements in `ai/train_gesture_model.py`:
1. **`ai/dataset/isl_landmarks.csv` must be created** by recording genuine webcam landmark samples on `http://127.0.0.1:5001/sign-to-text.html`.
2. **At least `2` verified ISL gesture classes** (recommended **`C`**, **`L`**, and **`V`**).
3. **At least `30` valid, non-duplicate `126`-feature samples per class** (`>= 90` total across `C`, `L`, `V`, with class imbalance ratio `<= 2.0`).
4. **At least `3` distinct `recording_session_id`s per class** (for zero-leakage `session_stratified_split()`).

---

## 2. Training Guardrail, Model Artifacts & Confidence Testing

- **Training Pipeline Guardrail (`python -m ai.train_gesture_model`):** Stopped cleanly with exit code `1` and output:  
  `"Training stopped: genuine dataset is missing or empty (C:\\Users\\Asus\\Desktop\\SignConnectAI\\ai\\dataset\\isl_landmarks.csv)."`
- **Existing `ai/trained_models/` Directory:** Unchanged — contains only `hand_landmarker.task` (`7,819,105` bytes) and `README.md` (`118` bytes). Neither `isl_gesture_model.pkl` nor `isl_gesture_metadata.json` exists yet.
- **Pipeline, Model Loading, Confidence Threshold (`0.55`) & Unknown/Empty Hand Handling:**
  - Verified on isolated temporary fixtures via `tests/test_gesture_training.py` (including new `test_08_confidence_threshold_and_unknown_gesture_rejection`, checking `recognized_gesture: None` when below `confidence_threshold` or when `0` hands are detected).
  - **Real Webcam Live Classification Inference:** **BLOCKED** — requires genuine collected samples + trained `.pkl` model + live camera permission in Chrome.

---

## 3. Automated Test Suite Results (`40 / 40` PASS, `0` FAIL)

| Suite | Command | Count | Outcome |
|---|---|---|---|
| Python Syntax (`py_compile`) | `tests/test_gesture_training.py` | `1` file | **PASS** (`exit 0`) |
| Offline Auth, Dataset & Training Suite | `python -m unittest tests.test_auth tests.test_dataset_collector tests.test_gesture_training tests.test_sign tests.test_speech -v` | **`30`** tests | **PASS** (`6.699s`: `14` auth + `8` collector/validator + `8` training/inference/confidence) |
| Live MySQL Phase 8A & 8B Suite | `python -m unittest tests.test_phase8a_mysql tests.test_phase8b_security -v` | **`10`** tests | **PASS** (`7.454s`) |

---

## 4. Exact Steps to Complete Real Dataset Collection & Training

1. Open Google Chrome and navigate to **`http://127.0.0.1:5001/sign-to-text.html`**.
2. Click **Start Camera** and click **Allow** when Chrome asks for webcam access.
3. Under **ISL Landmark Dataset Collector**, collect **`30+` samples across `3+` distinct sessions** (clicking **New Session ID** between takes and varying hand angle/distance/lighting) for **`C`**, **`L`**, and **`V`**.
4. Confirm **Dataset Collection Monitoring Dashboard** shows **Eligible for Training** (`ready_for_training: true`).
5. Re-run Phase 9B (`python -m ai.train_gesture_model`) so `isl_gesture_model.pkl` and `isl_gesture_metadata.json` are generated from your real dataset and tested against your live webcam feed.
