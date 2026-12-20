# SignConnect AI – Phase 7A AI Gesture Model Training Pipeline Report

**Date:** 2026-12-12  
**Project Path:** `C:\Users\Asus\Desktop\SignConnectAI`  
**Backend Server:** `http://127.0.0.1:5001`  
**Model Status:** **NOT TRAINED YET (`model_trained: false`)** — waiting for genuine collected ISL samples in `ai/dataset/isl_landmarks.csv`.

---

## 1. Files Created & Modified

| File | Role |
|---|---|
| `ai/train_gesture_model.py` *(new)* | Implements validation-gated, session-isolated stratified training (`session_stratified_split`), pure-NumPy 1-hidden-layer ReLU MLP classifier (`numpy 2.5.5`, CPU-friendly for Intel i3 without installing `scikit-learn`/`scipy`), evaluation metrics, and atomic writes (`os.replace`) so valid existing models are never overwritten on failure. |
| `ai/sign_classifier.py` *(updated)* | Integrates safe artifact loading (`ai/trained_models/isl_gesture_model.pkl` + `isl_gesture_metadata.json`), shares canonical `extract_two_hand_landmark_vector()` 126-feature preprocessing with dataset collection/training, enforces confidence thresholding (`0.55`), safely falls back to `is_trained = False` if missing/corrupted, and adds `get_model_status()`. |
| `ai/dataset_collector.py` *(updated)* | Delegates `extract_two_hand_features()` directly to `ISLSignClassifier.extract_two_hand_landmark_vector()` so collection, training, and inference share the exact same 126-feature normalization with zero duplicate logic or circular imports. |
| `ai/gesture_recognition.py` *(updated)* | Added `get_model_status_details()` exposing loaded classifier state and metrics cleanly to the Flask controller. |
| `backend/controllers/sign_controller.py` *(updated)* | Added `handle_model_status()` combining `get_model_status_details()` with dataset readiness validation. |
| `backend/routes/sign_routes.py` *(updated)* | Registered `GET /api/sign/model/status`. |
| `tests/test_gesture_training.py` *(new)* | Added 7 controlled-fixture unit & API tests verifying rejection rules, leak-free splitting, atomic no-overwrite safety, inference, missing/corrupt fallback, and `/api/sign/model/status`. |

---

## 2. Dataset Status, Training Eligibility & Model Architecture

- **Real Dataset (`ai/dataset/isl_landmarks.csv`):** Does not exist (`0` samples, `0` classes, `0` sessions). No synthetic samples were added to the project dataset.
- **Training Eligibility:** **Ineligible (`dataset_ready_for_training: false`)**.
- **Training Safety Gates Enforced by `train_isl_gesture_model()`:**
  1. Genuine CSV must exist with `> 0` valid rows and `0` corrupt/missing `126`-feature rows.
  2. All gesture labels must verify against SignConnect AI's ISL reference vocabulary (`ATTRIBUTION.json`), with `>= 2` classes.
  3. Zero exact duplicate pose rows allowed; class imbalance ratio `<= 2.0`.
  4. Minimum **`30` valid samples per gesture class**.
  5. Minimum **`3` distinct recording sessions per class**, split via `session_stratified_split()` so **zero `recording_session_id` overlaps** between train and test (`session_leakage_free: true`).
- **Classifier Design (Python `3.15.2` + `numpy 2.5.5`):** Lightweight 1-hidden-layer ReLU MLP (`126 -> 32 -> num_classes`) with feature standardization (`scaler_mean`, `scaler_std`), L2 regularization, deterministic RNG seed, and calibrated softmax probabilities. Runs purely in NumPy + `pickle` without adding heavy ML dependencies.
- **Real CLI Refusal Check (`python -m ai.train_gesture_model`):** Stopped cleanly with exit code `1` and JSON error `"Training stopped: genuine dataset is missing or empty (C:\\Users\\Asus\\Desktop\\SignConnectAI\\ai\\dataset\\isl_landmarks.csv)."` without creating `.pkl` or `.json` files.

---

## 3. Tests Executed & Exact Results (`PASS`)

| Check | Scope | Result |
|---|---|---|
| `python -m py_compile ...` | 7 modified/created AI, backend, and test files | **PASS** (`exit code 0`) |
| `python -m unittest discover -s tests -v` | All **29** tests (`14` auth + `8` dataset collector/validator + `7` Phase 7A training/inference/API tests) | **PASS** (`Ran 29 tests in 4.732s — OK`) |
| `python -m ai.train_gesture_model` | Guardrail check against empty real dataset | **PASS** (correctly stopped, exit `1`, no `.pkl` created) |
| `GET http://127.0.0.1:5001/api/sign/model/status` | Live Flask endpoint check | **PASS** (`HTTP 200`, `model_trained: false`, `model_file_exists: false`, `feature_count: 126`, `dataset_ready_for_training: false`) |

---

## 4. Current Model Status & Remaining Limitations

- **Live Model Status:** `model_trained: false`, `model_file_exists: false`, `metadata_file_exists: false`, `class_labels: []`, `metrics: null`.
- **Remaining Limitations:**
  1. **No genuine model has been trained yet** because `ai/dataset/isl_landmarks.csv` has `0` real webcam samples.
  2. **Static Poses Only:** The pipeline classifies single-frame `126`-landmark static handshapes (such as `C`, `L`, `V`), not dynamic motion words (`Hello`, `Thank You`, `Help`) or complete ISL grammar/sentences.
  3. **Real Accuracy Unknown Until Real Training:** Controlled unit fixtures tested only mechanical pipeline separability; genuine accuracy can only be measured after collecting `30+` real webcam samples per class across `3+` sessions on `sign-to-text.html`.
