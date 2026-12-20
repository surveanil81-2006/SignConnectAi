"""
Text-to-sign asset discovery and token mapping module for SignConnect AI.

Scans `frontend/assets/sign-animations/` for real sign demonstration media
files (video/gif/image), attaches verified source/license metadata from
`ATTRIBUTION.json` when available, and maps English words or fingerspelled
letters strictly to assets that genuinely exist on disk.

Note:
    This module does not generate fake animations or claim complete Indian Sign
    Language (ISL) grammar translation.
"""

import json
import re
from pathlib import Path


SIGN_ANIMATIONS_DIR = (
    Path(__file__).resolve().parent.parent
    / "frontend"
    / "assets"
    / "sign-animations"
)

VIDEO_EXTENSIONS = {".mp4", ".webm", ".ogg"}
IMAGE_EXTENSIONS = {".gif", ".png", ".jpg", ".jpeg", ".webp", ".svg"}
SUPPORTED_EXTENSIONS = VIDEO_EXTENSIONS | IMAGE_EXTENSIONS
WORD_ALIASES = {"ok": "okay"}


def normalize_token_key(text):
    """Normalize a word or letter key for filename matching (e.g. 'thank-you' -> 'thank_you')."""
    cleaned = re.sub(r"[^a-z0-9]+", "_", text.strip().lower())
    return cleaned.strip("_")


def load_attribution_metadata(assets_dir=None):
    """Load per-asset source and license attribution from ATTRIBUTION.json if present."""
    target_dir = Path(assets_dir) if assets_dir else SIGN_ANIMATIONS_DIR
    attr_file = target_dir / "ATTRIBUTION.json"
    if not attr_file.is_file():
        return {}
    try:
        data = json.loads(attr_file.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def list_available_sign_assets(assets_dir=None):
    """
    Scan `frontend/assets/sign-animations/` and return a dictionary of real
    sign demonstration assets keyed by normalized word/letter name.
    """
    target_dir = Path(assets_dir) if assets_dir else SIGN_ANIMATIONS_DIR
    assets = {}

    if not target_dir.is_dir():
        return assets

    attribution_map = load_attribution_metadata(target_dir)

    for entry in sorted(target_dir.iterdir()):
        if not entry.is_file():
            continue
        ext = entry.suffix.lower()
        if ext not in SUPPORTED_EXTENSIONS:
            continue

        key = normalize_token_key(entry.stem)
        if not key:
            continue

        media_type = "video" if ext in VIDEO_EXTENSIONS else "image"
        attr = attribution_map.get(entry.name) or attribution_map.get(key) or {}

        # Prefer video over static image if both exist for the same token
        if key not in assets or (assets[key]["media_type"] != "video" and media_type == "video"):
            assets[key] = {
                "key": key,
                "filename": entry.name,
                "media_type": media_type,
                "url": f"assets/sign-animations/{entry.name}",
                "source_name": attr.get("source_name", "Local ISL Asset"),
                "license": attr.get("license", "See dataset attribution"),
                "source_url": attr.get("source_url", ""),
            }

    return assets


def _build_available_step(token, display_label, token_type, asset, message):
    """Build a sequence item backed by an existing media asset."""
    return {
        "token": token,
        "display_label": display_label,
        "token_type": token_type,
        "available": True,
        "media_type": asset["media_type"],
        "url": asset["url"],
        "filename": asset["filename"],
        "source_name": asset.get("source_name", ""),
        "license": asset.get("license", ""),
        "source_url": asset.get("source_url", ""),
        "message": message,
    }


def _resolve_asset_key(raw_key, available_assets):
    """Return matching asset key, checking exact match first and safe spelling aliases."""
    if raw_key in available_assets:
        return raw_key
    aliased = WORD_ALIASES.get(raw_key)
    if aliased and aliased in available_assets:
        return aliased
    return None


def _match_word_or_phrase_tokens(raw_words, available_assets):
    """
    Match multi-word phrases (up to 3 words, then 2 words) and single words
    against available assets first, falling back to letter-by-letter fingerspelling.
    """
    sequence = []
    idx = 0
    total_words = len(raw_words)

    while idx < total_words:
        matched_phrase = False
        for span in (3, 2):
            if idx + span <= total_words:
                phrase_text = " ".join(raw_words[idx : idx + span])
                phrase_key = _resolve_asset_key(
                    normalize_token_key(phrase_text), available_assets
                )
                if phrase_key:
                    asset = available_assets[phrase_key]
                    sequence.append(
                        _build_available_step(
                            token=phrase_text,
                            display_label=phrase_text,
                            token_type="word",
                            asset=asset,
                            message=f"Showing ISL sign demonstration for '{phrase_text}'.",
                        )
                    )
                    idx += span
                    matched_phrase = True
                    break

        if matched_phrase:
            continue

        raw_word = raw_words[idx]
        word_key = _resolve_asset_key(normalize_token_key(raw_word), available_assets)
        if len(raw_word) > 1 and word_key:
            asset = available_assets[word_key]
            sequence.append(
                _build_available_step(
                    token=raw_word,
                    display_label=raw_word,
                    token_type="word",
                    asset=asset,
                    message=f"Showing ISL sign demonstration for word '{raw_word}'.",
                )
            )
            idx += 1
            continue

        # Fall back to letter-by-letter fingerspelling lookup
        letters = [ch for ch in raw_word.upper() if ch.isalnum()]
        for ch in letters:
            letter_key = ch.lower()
            if letter_key in available_assets:
                asset = available_assets[letter_key]
                sequence.append(
                    _build_available_step(
                        token=ch,
                        display_label=f"{ch} (in '{raw_word}')",
                        token_type="letter",
                        asset=asset,
                        message=f"Showing ISL fingerspelling sign for letter '{ch}'.",
                    )
                )
            else:
                sequence.append(
                    {
                        "token": ch,
                        "display_label": f"{ch} (in '{raw_word}')",
                        "token_type": "letter",
                        "available": False,
                        "media_type": None,
                        "url": None,
                        "filename": None,
                        "source_name": "",
                        "license": "",
                        "source_url": "",
                        "message": (
                            f"Sign demonstration unavailable for '{ch}' (word '{raw_word}'): "
                            "no matching asset found in frontend/assets/sign-animations/."
                        ),
                    }
                )
        idx += 1

    return sequence


def convert_text_to_sign_sequence(english_text, assets_dir=None):
    """
    Convert English text into a sequence of word and fingerspelling letter items
    matched strictly against real files in `frontend/assets/sign-animations/`.
    """
    if not isinstance(english_text, str) or not english_text.strip():
        raise ValueError("Please enter English text to convert to sign.")

    available_assets = list_available_sign_assets(assets_dir=assets_dir)
    raw_words = re.findall(r"[A-Za-z0-9']+", english_text)

    if not raw_words:
        raise ValueError("Please enter at least one English word or letter (A-Z, 0-9).")

    sequence = _match_word_or_phrase_tokens(raw_words, available_assets)
    available_count = sum(1 for item in sequence if item["available"])

    return {
        "success": True,
        "input_text": english_text.strip(),
        "total_steps": len(sequence),
        "available_steps": available_count,
        "missing_steps": len(sequence) - available_count,
        "total_asset_files": len(available_assets),
        "sequence": sequence,
        "note": (
            "Demonstrations rely strictly on verified media files inside frontend/assets/sign-animations/. "
            "Word and fingerspelling lookup is not complete ISL sentence grammar translation."
        ),
    }
