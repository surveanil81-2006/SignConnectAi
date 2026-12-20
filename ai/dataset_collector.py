"""
Webcam hand-landmark dataset collection and validation for Indian Sign Language (ISL).

Collects genuine 1-hand or 2-hand MediaPipe landmark vectors (up to 2 hands ×
21 landmarks × 3 coordinates = 126 normalized features) without storing any raw
webcam images or fabricating synthetic data. Gesture labels are validated
against the project's verified ISL reference vocabulary from ATTRIBUTION.json.
"""

import csv
import hashlib
import json
import math
import os
import re
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path

from ai.sign_classifier import ISLSignClassifier
from ai.text_to_sign import SIGN_ANIMATIONS_DIR, normalize_token_key


DEFAULT_DATASET_DIR = Path(__file__).resolve().parent / "dataset"
DEFAULT_DATASET_FILE = DEFAULT_DATASET_DIR / "isl_landmarks.csv"

FEATURES_PER_HAND = 63  # 21 landmarks × 3 coordinates (x, y, z)
MAX_HANDS = 2
TOTAL_FEATURE_COUNT = MAX_HANDS * FEATURES_PER_HAND  # 126
DUPLICATE_POSE_TOLERANCE = 0.006

CSV_METADATA_COLUMNS = [
    "sample_id",
    "gesture_label",
    "isl_reference",
    "hand_count",
    "handedness",
    "recording_session_id",
    "timestamp",
]
CSV_FEATURE_COLUMNS = [f"f{idx:03d}" for idx in range(TOTAL_FEATURE_COUNT)]
CSV_FIELDNAMES = CSV_METADATA_COLUMNS + CSV_FEATURE_COLUMNS

_dataset_lock = threading.Lock()


def load_verified_isl_vocabulary(assets_dir=None):
    """
    Build a mapping of normalized keys -> canonical ISL labels and references
    strictly from verified entries in `frontend/assets/sign-animations/ATTRIBUTION.json`.
    """
    target_dir = Path(assets_dir) if assets_dir else SIGN_ANIMATIONS_DIR
    attr_path = target_dir / "ATTRIBUTION.json"
    vocab = {}

    if not attr_path.is_file():
        return vocab

    try:
        raw_meta = json.loads(attr_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return vocab

    if not isinstance(raw_meta, dict):
        return vocab

    for filename, meta in raw_meta.items():
        stem = Path(filename).stem
        key = normalize_token_key(stem)
        if not key or not isinstance(meta, dict):
            continue

        display_label = key.upper() if len(key) == 1 else " ".join(
            part.capitalize() for part in key.split("_")
        )
        vocab[key] = {
            "key": key,
            "label": display_label,
            "source_name": meta.get("source_name", "Verified ISL Reference"),
            "license": meta.get("license", ""),
        }

    return vocab


def validate_gesture_label(raw_label, assets_dir=None):
    """
    Validate a gesture label against the verified ISL reference list.

    Returns (canonical_label, source_reference). Raises ValueError for empty,
    malformed, or unverified labels.
    """
    if not raw_label or not isinstance(raw_label, str):
        raise ValueError("Gesture label is required.")

    trimmed = raw_label.strip()
    if len(trimmed) > 40 or not re.fullmatch(r"[A-Za-z0-9 _-]+", trimmed):
        raise ValueError(
            "Gesture label must be 1–40 characters using letters, numbers, spaces, '-' or '_'."
        )

    key = normalize_token_key(trimmed)
    vocab = load_verified_isl_vocabulary(assets_dir=assets_dir)
    if key not in vocab:
        raise ValueError(
            f"Unverified gesture label '{trimmed}'. Choose a label from SignConnect AI's "
            "verified ISL vocabulary (A–Z or the 24 verified ISL words)."
        )

    entry = vocab[key]
    return entry["label"], entry["source_name"]


def validate_session_id(raw_session_id):
    """Validate or generate a safe recording session identifier."""
    if not raw_session_id or not isinstance(raw_session_id, str):
        return f"sess_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}"

    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "_", raw_session_id.strip()).strip("_")
    if not cleaned:
        return f"sess_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}"
    return cleaned[:48]


def extract_two_hand_features(hands):
    """
    Extract a normalized 126-value feature vector from 1 or 2 detected hands.

    Delegates to ISLSignClassifier.extract_two_hand_landmark_vector so dataset
    collection, training, and inference share identical 126-feature preprocessing.
    """
    return ISLSignClassifier.extract_two_hand_landmark_vector(hands)


def _pose_fingerprint(features):
    """Compute a quantized pose hash to prevent exact duplicate consecutive/session saves."""
    quantized = ",".join(f"{round(float(val), 3):.3f}" for val in features)
    return hashlib.sha256(quantized.encode("utf-8")).hexdigest()


def _is_near_duplicate(features_a, features_b, tolerance=DUPLICATE_POSE_TOLERANCE):
    """Return True if two 126-element normalized poses are nearly identical."""
    if len(features_a) != len(features_b):
        return False
    return all(abs(a - b) <= tolerance for a, b in zip(features_a, features_b))


def load_dataset_samples(dataset_file=None):
    """Load all stored dataset rows safely from CSV."""
    target_file = Path(dataset_file) if dataset_file else DEFAULT_DATASET_FILE
    if not target_file.is_file():
        return []

    rows = []
    with target_file.open("r", encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            try:
                features = [float(row[col]) for col in CSV_FEATURE_COLUMNS]
                hand_count = int(row.get("hand_count", 0))
            except (KeyError, TypeError, ValueError):
                continue

            if len(features) != TOTAL_FEATURE_COUNT or hand_count not in (1, 2):
                continue

            rows.append(
                {
                    "sample_id": row.get("sample_id", ""),
                    "gesture_label": row.get("gesture_label", ""),
                    "isl_reference": row.get("isl_reference", ""),
                    "hand_count": hand_count,
                    "handedness": row.get("handedness", "Unknown"),
                    "recording_session_id": row.get("recording_session_id", ""),
                    "timestamp": row.get("timestamp", ""),
                    "features": features,
                }
            )
    return rows


def get_dataset_summary(dataset_file=None, assets_dir=None):
    """Return dataset sample counts per gesture, session count, and verified ISL labels."""
    target_file = Path(dataset_file) if dataset_file else DEFAULT_DATASET_FILE
    vocab = load_verified_isl_vocabulary(assets_dir=assets_dir)
    samples = load_dataset_samples(dataset_file=target_file)

    counts_by_label = {}
    sessions = set()
    for sample in samples:
        label = sample["gesture_label"]
        counts_by_label[label] = counts_by_label.get(label, 0) + 1
        if sample["recording_session_id"]:
            sessions.add(sample["recording_session_id"])

    sorted_counts = dict(sorted(counts_by_label.items(), key=lambda item: item[0]))
    verified_labels = sorted((v["label"] for v in vocab.values()), key=lambda x: (len(x) > 1, x))

    return {
        "dataset_file": str(target_file),
        "dataset_exists": target_file.is_file(),
        "total_samples": len(samples),
        "unique_gestures": len(sorted_counts),
        "sessions_count": len(sessions),
        "feature_count": TOTAL_FEATURE_COUNT,
        "counts_by_label": sorted_counts,
        "verified_labels": verified_labels,
    }


def save_landmark_sample(
    hands,
    gesture_label,
    session_id=None,
    dataset_file=None,
    assets_dir=None,
):
    """
    Validate and append a single genuine landmark sample to `ai/dataset/isl_landmarks.csv`.

    Rejects missing hands, unverified labels, malformed coordinates, and
    accidental duplicate/frozen-frame samples within the same label + session.
    """
    canonical_label, isl_reference = validate_gesture_label(
        gesture_label, assets_dir=assets_dir
    )
    clean_session = validate_session_id(session_id)
    features, hand_count, handedness_str = extract_two_hand_features(hands)
    pose_hash = _pose_fingerprint(features)

    target_file = Path(dataset_file) if dataset_file else DEFAULT_DATASET_FILE
    target_file.parent.mkdir(parents=True, exist_ok=True)

    with _dataset_lock:
        existing = load_dataset_samples(dataset_file=target_file)
        for sample in existing:
            if (
                sample["gesture_label"] == canonical_label
                and sample["recording_session_id"] == clean_session
            ):
                if _pose_fingerprint(sample["features"]) == pose_hash or _is_near_duplicate(
                    sample["features"], features
                ):
                    raise ValueError(
                        "Duplicate or near-identical hand pose detected for this gesture/session. "
                        "Adjust hand position slightly before capturing the next sample."
                    )

        sample_id = f"isl_{uuid.uuid4().hex[:12]}"
        timestamp = datetime.now(timezone.utc).isoformat()

        file_has_content = target_file.is_file() and target_file.stat().st_size > 0
        row_dict = {
            "sample_id": sample_id,
            "gesture_label": canonical_label,
            "isl_reference": isl_reference,
            "hand_count": hand_count,
            "handedness": handedness_str,
            "recording_session_id": clean_session,
            "timestamp": timestamp,
        }
        for col, val in zip(CSV_FEATURE_COLUMNS, features):
            row_dict[col] = f"{val:.6f}"

        with target_file.open("a", encoding="utf-8", newline="") as fh:
            writer = csv.DictWriter(fh, fieldnames=CSV_FIELDNAMES)
            if not file_has_content:
                writer.writeheader()
            writer.writerow(row_dict)
            fh.flush()
            try:
                os.fsync(fh.fileno())
            except OSError:
                pass

        # Verify the newly written row is genuinely persisted with 126 valid features on disk
        persisted_samples = load_dataset_samples(dataset_file=target_file)
        if not any(
            s["sample_id"] == sample_id and len(s["features"]) == TOTAL_FEATURE_COUNT
            for s in persisted_samples
        ):
            raise RuntimeError(
                f"Failed to verify persisted sample '{sample_id}' inside {target_file}."
            )

        updated_summary = get_dataset_summary(dataset_file=target_file, assets_dir=assets_dir)

    return {
        "persisted": True,
        "sample_id": sample_id,
        "gesture_label": canonical_label,
        "isl_reference": isl_reference,
        "hand_count": hand_count,
        "handedness": handedness_str,
        "recording_session_id": clean_session,
        "timestamp": timestamp,
        "feature_count": TOTAL_FEATURE_COUNT,
        "label_count": updated_summary["counts_by_label"].get(canonical_label, 1),
        "total_samples": updated_summary["total_samples"],
        "counts_by_label": updated_summary["counts_by_label"],
    }


def validate_dataset_quality(
    dataset_file=None,
    assets_dir=None,
    min_samples_per_class=30,
    min_sessions_per_class=3,
):
    """
    Audit `ai/dataset/isl_landmarks.csv` across four quality dimensions:
    missing/corrupt landmarks, duplicate poses, class balance, and session diversity.
    """
    target_file = Path(dataset_file) if dataset_file else DEFAULT_DATASET_FILE
    vocab = load_verified_isl_vocabulary(assets_dir=assets_dir)

    if not target_file.is_file():
        return {
            "dataset_file": str(target_file),
            "dataset_exists": False,
            "total_rows": 0,
            "valid_samples": 0,
            "unique_gestures": 0,
            "ready_for_training": False,
            "missing_landmarks": {"corrupt_row_count": 0, "corrupt_row_numbers": []},
            "duplicates": {"exact_duplicate_count": 0, "near_duplicate_count": 0},
            "class_balance": {
                "counts_by_label": {},
                "min_count": 0,
                "max_count": 0,
                "imbalance_ratio": None,
                "underrepresented_labels": [],
                "balanced": False,
            },
            "recording_sessions": {
                "total_sessions": 0,
                "sessions_per_label": {},
                "low_session_diversity_labels": [],
            },
            "unverified_labels_found": [],
            "issues": ["No genuine dataset file exists yet at ai/dataset/isl_landmarks.csv."],
        }

    raw_row_count = 0
    corrupt_rows = []
    valid_samples = []
    unverified_labels = set()

    with target_file.open("r", encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        for line_idx, row in enumerate(reader, start=2):
            raw_row_count += 1
            label = (row.get("gesture_label") or "").strip()
            session_id = (row.get("recording_session_id") or "").strip()

            try:
                hand_count = int(row.get("hand_count", 0))
                features = [float(row[col]) for col in CSV_FEATURE_COLUMNS]
            except (KeyError, TypeError, ValueError):
                corrupt_rows.append(line_idx)
                continue

            if (
                not label
                or not session_id
                or hand_count not in (1, 2)
                or len(features) != TOTAL_FEATURE_COUNT
                or not all(math.isfinite(val) for val in features)
                or all(abs(val) < 1e-6 for val in features[:FEATURES_PER_HAND])
            ):
                corrupt_rows.append(line_idx)
                continue

            if normalize_token_key(label) not in vocab:
                unverified_labels.add(label)

            valid_samples.append(
                {
                    "line": line_idx,
                    "gesture_label": label,
                    "recording_session_id": session_id,
                    "hand_count": hand_count,
                    "features": features,
                }
            )

    counts_by_label = {}
    sessions_by_label = {}
    all_sessions = set()
    seen_hashes_by_label = {}
    seen_features_by_label = {}
    exact_duplicates = 0
    near_duplicates = 0

    for sample in valid_samples:
        lbl = sample["gesture_label"]
        sess = sample["recording_session_id"]
        feats = sample["features"]

        counts_by_label[lbl] = counts_by_label.get(lbl, 0) + 1
        sessions_by_label.setdefault(lbl, set()).add(sess)
        all_sessions.add(sess)

        pose_hash = _pose_fingerprint(feats)
        label_hashes = seen_hashes_by_label.setdefault(lbl, set())
        if pose_hash in label_hashes:
            exact_duplicates += 1
        else:
            label_hashes.add(pose_hash)

        prev_list = seen_features_by_label.setdefault(lbl, [])
        if any(_is_near_duplicate(prev, feats) for prev in prev_list):
            near_duplicates += 1
        else:
            prev_list.append(feats)

    sorted_counts = dict(sorted(counts_by_label.items()))
    sessions_count_map = {
        lbl: len(sess_set) for lbl, sess_set in sorted(sessions_by_label.items())
    }

    counts_list = list(sorted_counts.values())
    min_count = min(counts_list) if counts_list else 0
    max_count = max(counts_list) if counts_list else 0
    imbalance_ratio = round(max_count / float(min_count), 2) if min_count > 0 else None

    underrepresented = [
        lbl for lbl, cnt in sorted_counts.items() if cnt < min_samples_per_class
    ]
    low_session_labels = [
        lbl for lbl, sc in sessions_count_map.items() if sc < min_sessions_per_class
    ]
    balanced = bool(counts_list and len(counts_list) >= 2 and imbalance_ratio is not None and imbalance_ratio <= 1.5)

    issues = []
    if len(valid_samples) == 0:
        issues.append("Dataset contains 0 valid landmark samples.")
    if corrupt_rows:
        issues.append(f"{len(corrupt_rows)} row(s) have missing or invalid landmark coordinates.")
    if unverified_labels:
        issues.append(f"Unverified ISL labels detected: {sorted(unverified_labels)}")
    if exact_duplicates > 0 or near_duplicates > 0:
        issues.append(
            f"Duplicate pose warning: {exact_duplicates} exact and {near_duplicates} near-duplicate frame(s)."
        )
    if len(sorted_counts) < 2:
        issues.append("Need at least 2 distinct ISL gesture classes before training.")
    if underrepresented:
        issues.append(
            f"Classes below recommended minimum ({min_samples_per_class} samples): {underrepresented}"
        )
    if low_session_labels:
        issues.append(
            f"Classes collected in fewer than {min_sessions_per_class} sessions: {low_session_labels}"
        )
    if imbalance_ratio is not None and imbalance_ratio > 1.5:
        issues.append(f"Class imbalance ratio {imbalance_ratio} exceeds 1.5 threshold.")

    ready = bool(
        len(valid_samples) > 0
        and len(sorted_counts) >= 2
        and not corrupt_rows
        and not unverified_labels
        and not underrepresented
        and all(sc >= 2 for sc in sessions_count_map.values())
        and imbalance_ratio is not None
        and imbalance_ratio <= 2.0
    )

    return {
        "dataset_file": str(target_file),
        "dataset_exists": True,
        "total_rows": raw_row_count,
        "valid_samples": len(valid_samples),
        "unique_gestures": len(sorted_counts),
        "ready_for_training": ready,
        "missing_landmarks": {
            "corrupt_row_count": len(corrupt_rows),
            "corrupt_row_numbers": corrupt_rows,
        },
        "duplicates": {
            "exact_duplicate_count": exact_duplicates,
            "near_duplicate_count": near_duplicates,
        },
        "class_balance": {
            "counts_by_label": sorted_counts,
            "min_count": min_count,
            "max_count": max_count,
            "imbalance_ratio": imbalance_ratio,
            "underrepresented_labels": underrepresented,
            "balanced": balanced,
        },
        "recording_sessions": {
            "total_sessions": len(all_sessions),
            "sessions_per_label": sessions_count_map,
            "low_session_diversity_labels": low_session_labels,
        },
        "unverified_labels_found": sorted(unverified_labels),
        "issues": issues,
    }


if __name__ == "__main__":
    import sys

    if len(sys.argv) > 1 and sys.argv[1] == "validate":
        print(json.dumps(validate_dataset_quality(), indent=2))
    else:
        print(json.dumps(get_dataset_summary(), indent=2))
