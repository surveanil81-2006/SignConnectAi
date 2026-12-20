"""
Safe, CPU-friendly ISL static gesture training pipeline for SignConnect AI.

Reads genuine landmark samples from `ai/dataset/isl_landmarks.csv`, validates all
126 normalized hand-landmark coordinates, enforces minimum sample count (30/class),
minimum recording-session diversity (3 sessions/class), duplicate-free and balanced
classes, performs a session-isolated stratified train/test split (preventing data
leakage across recording sessions), trains a lightweight pure-NumPy 1-hidden-layer
MLP classifier, and saves artifacts atomically only upon full validation & success.
"""

import json
import os
import pickle
import tempfile
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

from ai.dataset_collector import (
    DEFAULT_DATASET_FILE,
    TOTAL_FEATURE_COUNT,
    load_dataset_samples,
    validate_dataset_quality,
)


DEFAULT_MODEL_PATH = (
    Path(__file__).resolve().parent / "trained_models" / "isl_gesture_model.pkl"
)
DEFAULT_METADATA_PATH = (
    Path(__file__).resolve().parent / "trained_models" / "isl_gesture_metadata.json"
)

MIN_SAMPLES_PER_CLASS = 30
MIN_SESSIONS_PER_CLASS = 3
MAX_IMBALANCE_RATIO = 2.0
MODEL_FORMAT_VERSION = 1


def _one_hot(indices, num_classes):
    matrix = np.zeros((len(indices), num_classes), dtype=np.float64)
    matrix[np.arange(len(indices)), indices] = 1.0
    return matrix


def _softmax(logits):
    shifted = logits - np.max(logits, axis=1, keepdims=True)
    exp_scores = np.exp(shifted)
    return exp_scores / np.sum(exp_scores, axis=1, keepdims=True)


def forward_mlp_probabilities(features_matrix, model_payload):
    """Run forward pass on standardized or raw 126-feature matrix using saved NumPy weights."""
    x = np.asarray(features_matrix, dtype=np.float64)
    if x.ndim == 1:
        x = x.reshape(1, -1)

    mean = np.asarray(model_payload["scaler_mean"], dtype=np.float64)
    std = np.asarray(model_payload["scaler_std"], dtype=np.float64)
    x_norm = (x - mean) / std

    w1 = np.asarray(model_payload["w1"], dtype=np.float64)
    b1 = np.asarray(model_payload["b1"], dtype=np.float64)
    w2 = np.asarray(model_payload["w2"], dtype=np.float64)
    b2 = np.asarray(model_payload["b2"], dtype=np.float64)

    hidden = np.maximum(0.0, x_norm @ w1 + b1)
    logits = hidden @ w2 + b2
    return _softmax(logits)


def _train_numpy_mlp(
    x_train,
    y_train,
    num_classes,
    hidden_dim=32,
    epochs=220,
    lr=0.05,
    l2_reg=1e-3,
    seed=42,
):
    """Train a lightweight CPU-friendly 1-hidden-layer ReLU MLP using pure NumPy."""
    rng = np.random.default_rng(seed)

    scaler_mean = np.mean(x_train, axis=0)
    scaler_std = np.std(x_train, axis=0)
    scaler_std = np.where(scaler_std < 1e-6, 1.0, scaler_std)
    x_norm = (x_train - scaler_mean) / scaler_std

    n_samples, n_features = x_norm.shape
    w1 = rng.normal(0.0, np.sqrt(2.0 / n_features), size=(n_features, hidden_dim))
    b1 = np.zeros((1, hidden_dim), dtype=np.float64)
    w2 = rng.normal(0.0, np.sqrt(2.0 / hidden_dim), size=(hidden_dim, num_classes))
    b2 = np.zeros((1, num_classes), dtype=np.float64)

    y_onehot = _one_hot(y_train, num_classes)
    batch_size = min(32, max(8, n_samples // 3))

    for _ in range(epochs):
        perm = rng.permutation(n_samples)
        for start in range(0, n_samples, batch_size):
            idx = perm[start : start + batch_size]
            xb = x_norm[idx]
            yb = y_onehot[idx]
            m = float(len(idx))

            z1 = xb @ w1 + b1
            a1 = np.maximum(0.0, z1)
            logits = a1 @ w2 + b2
            probs = _softmax(logits)

            d_logits = (probs - yb) / m
            dw2 = a1.T @ d_logits + l2_reg * w2
            db2 = np.sum(d_logits, axis=0, keepdims=True)

            da1 = d_logits @ w2.T
            dz1 = da1 * (z1 > 0.0)
            dw1 = xb.T @ dz1 + l2_reg * w1
            db1 = np.sum(dz1, axis=0, keepdims=True)

            w2 -= lr * dw2
            b2 -= lr * db2
            w1 -= lr * dw1
            b1 -= lr * db1

    return {
        "format_version": MODEL_FORMAT_VERSION,
        "model_type": "numpy_relu_mlp",
        "feature_count": n_features,
        "hidden_dim": hidden_dim,
        "scaler_mean": scaler_mean,
        "scaler_std": scaler_std,
        "w1": w1,
        "b1": b1,
        "w2": w2,
        "b2": b2,
    }


def session_stratified_split(samples, target_test_ratio=0.25):
    """
    Partition validated samples into train and test sets while keeping every
    `recording_session_id` strictly isolated between splits (zero data leakage)
    and ensuring every gesture class appears in both train and test splits.
    """
    sessions_map = {}
    label_totals = {}
    for idx, sample in enumerate(samples):
        sid = sample["recording_session_id"]
        lbl = sample["gesture_label"]
        sessions_map.setdefault(sid, []).append(idx)
        label_totals[lbl] = label_totals.get(lbl, 0) + 1

    all_labels = sorted(label_totals.keys())
    session_ids = sorted(sessions_map.keys())
    if len(session_ids) < 2:
        raise ValueError(
            "At least 2 distinct recording sessions overall are required for leak-free splitting."
        )

    # Track counts held out in test per label while maintaining >= 2 train sessions/label
    test_sessions = set()
    test_label_counts = {lbl: 0 for lbl in all_labels}
    sessions_per_label = {}
    for idx, sample in enumerate(samples):
        sessions_per_label.setdefault(sample["gesture_label"], set()).add(
            sample["recording_session_id"]
        )

    train_sessions_remaining = {
        lbl: set(sids) for lbl, sids in sessions_per_label.items()
    }

    # Sort sessions smallest-first so per-label sessions or shared sessions allocate cleanly
    ordered_sessions = sorted(session_ids, key=lambda sid: (len(sessions_map[sid]), sid))

    for sid in ordered_sessions:
        sess_indices = sessions_map[sid]
        sess_labels = {}
        for i in sess_indices:
            lbl = samples[i]["gesture_label"]
            sess_labels[lbl] = sess_labels.get(lbl, 0) + 1

        # Can we assign this entire session to test without leaving any class < 2 train sessions?
        can_hold_out = True
        adds_needed_coverage = False
        for lbl, cnt in sess_labels.items():
            if len(train_sessions_remaining[lbl] - {sid}) < 2:
                can_hold_out = False
                break
            projected_ratio = (test_label_counts[lbl] + cnt) / float(label_totals[lbl])
            if test_label_counts[lbl] == 0:
                adds_needed_coverage = True
            elif projected_ratio > 0.45:
                can_hold_out = False
                break

        if not can_hold_out:
            continue

        avg_projected = sum(
            (test_label_counts[lbl] + sess_labels.get(lbl, 0)) / float(label_totals[lbl])
            for lbl in sess_labels
        ) / float(len(sess_labels))

        if adds_needed_coverage or avg_projected <= target_test_ratio + 0.12:
            test_sessions.add(sid)
            for lbl, cnt in sess_labels.items():
                test_label_counts[lbl] += cnt
                train_sessions_remaining[lbl].discard(sid)

    missing_in_test = [lbl for lbl, cnt in test_label_counts.items() if cnt == 0]
    if missing_in_test:
        raise ValueError(
            f"Unable to construct a stratified zero-leakage test split covering classes: {missing_in_test}"
        )

    train_indices = [
        idx for idx, s in enumerate(samples) if s["recording_session_id"] not in test_sessions
    ]
    test_indices = [
        idx for idx, s in enumerate(samples) if s["recording_session_id"] in test_sessions
    ]

    if not train_indices or not test_indices:
        raise ValueError("Train/test split produced an empty partition.")

    return train_indices, test_indices, sorted(test_sessions)


def _atomic_write_bytes(target_path, data_bytes):
    """Write file atomically inside target directory so existing valid artifacts are never corrupted."""
    target_path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=str(target_path.parent), prefix=".tmp_", suffix=".part")
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data_bytes)
        os.replace(str(tmp_path), str(target_path))
    except Exception:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise


def train_isl_gesture_model(
    dataset_file=None,
    model_path=None,
    metadata_path=None,
    assets_dir=None,
    min_samples_per_class=MIN_SAMPLES_PER_CLASS,
    min_sessions_per_class=MIN_SESSIONS_PER_CLASS,
):
    """
    Validate genuine ISL dataset readiness, train a CPU-friendly gesture model using
    session-isolated stratified splitting, evaluate test accuracy, and save atomically.
    """
    target_csv = Path(dataset_file) if dataset_file else DEFAULT_DATASET_FILE
    target_model = Path(model_path) if model_path else DEFAULT_MODEL_PATH
    target_meta = Path(metadata_path) if metadata_path else DEFAULT_METADATA_PATH

    validation = validate_dataset_quality(
        dataset_file=target_csv,
        assets_dir=assets_dir,
        min_samples_per_class=min_samples_per_class,
        min_sessions_per_class=min_sessions_per_class,
    )

    if not validation["dataset_exists"] or validation["valid_samples"] == 0:
        raise ValueError(
            f"Training stopped: genuine dataset is missing or empty ({target_csv})."
        )
    if validation["missing_landmarks"]["corrupt_row_count"] > 0:
        raise ValueError(
            "Training stopped: dataset contains missing or invalid landmark rows "
            f"at lines {validation['missing_landmarks']['corrupt_row_numbers']}."
        )
    if validation["unverified_labels_found"]:
        raise ValueError(
            "Training stopped: unverified gesture labels detected: "
            f"{validation['unverified_labels_found']}"
        )
    if validation["duplicates"]["exact_duplicate_count"] > 0:
        raise ValueError(
            "Training stopped: exact duplicate pose rows detected "
            f"({validation['duplicates']['exact_duplicate_count']})."
        )
    if validation["unique_gestures"] < 2:
        raise ValueError(
            "Training stopped: at least 2 verified ISL gesture classes are required."
        )
    if validation["class_balance"]["underrepresented_labels"]:
        raise ValueError(
            "Training stopped: classes below minimum "
            f"{min_samples_per_class} samples: {validation['class_balance']['underrepresented_labels']}"
        )
    if validation["recording_sessions"]["low_session_diversity_labels"]:
        raise ValueError(
            "Training stopped: classes below minimum "
            f"{min_sessions_per_class} recording sessions: "
            f"{validation['recording_sessions']['low_session_diversity_labels']}"
        )
    imbalance = validation["class_balance"]["imbalance_ratio"]
    if imbalance is None or imbalance > MAX_IMBALANCE_RATIO:
        raise ValueError(
            f"Training stopped: class imbalance ratio {imbalance} exceeds maximum {MAX_IMBALANCE_RATIO}."
        )

    samples = load_dataset_samples(dataset_file=target_csv)
    if len(samples) != validation["valid_samples"]:
        raise ValueError("Training stopped: mismatch between validated and loaded sample counts.")

    labels = sorted({s["gesture_label"] for s in samples})
    label_to_idx = {lbl: i for i, lbl in enumerate(labels)}

    train_idx, test_idx, test_sessions = session_stratified_split(samples)

    x_all = np.asarray([s["features"] for s in samples], dtype=np.float64)
    y_all = np.asarray([label_to_idx[s["gesture_label"]] for s in samples], dtype=np.int64)

    if x_all.shape[1] != TOTAL_FEATURE_COUNT or not np.all(np.isfinite(x_all)):
        raise ValueError("Training stopped: invalid 126-feature matrix values.")

    x_train, y_train = x_all[train_idx], y_all[train_idx]
    x_test, y_test = x_all[test_idx], y_all[test_idx]

    trained_weights = _train_numpy_mlp(x_train, y_train, num_classes=len(labels))
    trained_weights["labels"] = labels

    train_probs = forward_mlp_probabilities(x_train, trained_weights)
    test_probs = forward_mlp_probabilities(x_test, trained_weights)
    train_preds = np.argmax(train_probs, axis=1)
    test_preds = np.argmax(test_probs, axis=1)

    train_accuracy = round(float(np.mean(train_preds == y_train)), 4)
    test_accuracy = round(float(np.mean(test_preds == y_test)), 4)

    per_class_test_accuracy = {}
    for cls_idx, lbl in enumerate(labels):
        mask = y_test == cls_idx
        if np.any(mask):
            per_class_test_accuracy[lbl] = round(float(np.mean(test_preds[mask] == cls_idx)), 4)

    train_sessions = sorted({samples[i]["recording_session_id"] for i in train_idx})
    metadata = {
        "format_version": MODEL_FORMAT_VERSION,
        "model_type": "numpy_relu_mlp",
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "dataset_file": str(target_csv),
        "feature_count": TOTAL_FEATURE_COUNT,
        "class_labels": labels,
        "total_samples": len(samples),
        "train_samples": int(len(train_idx)),
        "test_samples": int(len(test_idx)),
        "train_sessions": train_sessions,
        "test_sessions": test_sessions,
        "session_leakage_free": set(train_sessions).isdisjoint(set(test_sessions)),
        "counts_by_label": validation["class_balance"]["counts_by_label"],
        "sessions_per_label": validation["recording_sessions"]["sessions_per_label"],
        "train_accuracy": train_accuracy,
        "test_accuracy": test_accuracy,
        "per_class_test_accuracy": per_class_test_accuracy,
        "scope_note": (
            "Static 126-landmark ISL pose classifier trained only on collected classes. "
            "Not complete ISL grammar or dynamic sentence translation."
        ),
    }

    model_bytes = pickle.dumps(trained_weights, protocol=pickle.HIGHEST_PROTOCOL)
    meta_bytes = (json.dumps(metadata, indent=2) + "\n").encode("utf-8")

    _atomic_write_bytes(target_model, model_bytes)
    _atomic_write_bytes(target_meta, meta_bytes)

    return metadata


if __name__ == "__main__":
    try:
        result = train_isl_gesture_model()
        print(json.dumps({"success": True, **result}, indent=2))
    except Exception as exc:
        print(json.dumps({"success": False, "error": str(exc)}, indent=2))
        raise SystemExit(1)
