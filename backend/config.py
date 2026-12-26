"""Configuration settings for the SignConnect AI Flask backend."""

import os
import secrets
from pathlib import Path

try:
    from dotenv import load_dotenv
except ImportError:  # pragma: no cover - optional fallback if dotenv unavailable
    load_dotenv = None


BASE_DIR = Path(__file__).resolve().parent.parent
ENV_FILE_PATH = (BASE_DIR / ".env").resolve()
PLACEHOLDER_DB_PASSWORDS = {"your_mysql_password", "your_db_password", "<your_mysql_password>"}
PLACEHOLDER_JWT_SECRETS = {"replace_with_a_long_random_secret_key", "your_jwt_secret"}

# Load strictly the project root .env (never search parent dirs or load .env.example)
def _load_project_env():
    """Load C:\\Users\\Asus\\Desktop\\SignConnectAI\\.env strictly with override=True."""
    if load_dotenv is not None and ENV_FILE_PATH.is_file():
        load_dotenv(dotenv_path=ENV_FILE_PATH, override=True, encoding="utf-8-sig")


def _get_env_mtime():
    """Return modification timestamp of project .env, or None if missing."""
    try:
        return ENV_FILE_PATH.stat().st_mtime if ENV_FILE_PATH.is_file() else None
    except OSError:
        return None


_load_project_env()
_LAST_ENV_MTIME = _get_env_mtime()

# Ephemeral per-process fallback if JWT_SECRET_KEY is not configured in environment
_DEFAULT_RUNTIME_JWT_SECRET = secrets.token_urlsafe(32)


def _parse_cors_origins(raw_value):
    """Parse comma-separated CORS origins from environment into a clean list."""
    if not raw_value:
        return []
    origins = []
    for item in str(raw_value).split(","):
        cleaned = item.strip().rstrip("/")
        if cleaned and cleaned != "*":
            origins.append(cleaned)
    return origins


class Config:
    """Application configuration loaded from environment variables with safe defaults."""

    ENV_FILE = str(ENV_FILE_PATH)
    ENV_FILE_FOUND = ENV_FILE_PATH.is_file()

    HOST = os.environ.get("FLASK_HOST", "127.0.0.1")
    PORT = int(os.environ.get("PORT") or os.environ.get("FLASK_PORT", "5001"))
    DEBUG = os.environ.get("FLASK_DEBUG", "false").lower() == "true"
    CORS_ORIGINS = _parse_cors_origins(os.environ.get("CORS_ORIGINS", ""))

    # Limit single uploaded camera frame size to 5 MB
    MAX_CONTENT_LENGTH = 5 * 1024 * 1024

    # MySQL configuration (credentials come strictly from environment / .env)
    DB_HOST = os.environ.get("DB_HOST", "127.0.0.1")
    DB_PORT = int(os.environ.get("DB_PORT", "3306"))
    DB_NAME = os.environ.get("DB_NAME", "signconnect_ai")
    DB_USER = os.environ.get("DB_USER", "root")
    DB_PASSWORD = os.environ.get("DB_PASSWORD", "")
    DB_SSL_MODE = os.environ.get("DB_SSL_MODE", "disabled").strip().lower()
    DB_SSL_CA = os.environ.get("DB_SSL_CA", "").strip()
    DB_USES_PLACEHOLDER_PASSWORD = DB_PASSWORD.strip() in PLACEHOLDER_DB_PASSWORDS
    DB_PASSWORD_CONFIGURED = bool(DB_PASSWORD) and not DB_USES_PLACEHOLDER_PASSWORD
    DB_CONNECT_TIMEOUT = int(os.environ.get("DB_CONNECT_TIMEOUT", "5"))

    # JWT authentication settings (ignore template placeholder secret)
    _env_jwt_secret = os.environ.get("JWT_SECRET_KEY", "").strip()
    JWT_SECRET_KEY = (
        _env_jwt_secret
        if _env_jwt_secret and _env_jwt_secret not in PLACEHOLDER_JWT_SECRETS
        else _DEFAULT_RUNTIME_JWT_SECRET
    )
    JWT_ALGORITHM = "HS256"
    JWT_EXPIRATION_MINUTES = int(os.environ.get("JWT_EXPIRATION_MINUTES", "60"))

    @classmethod
    def sync_env_if_modified(cls):
        """Reload project .env automatically if the file was created or updated on disk."""
        global _LAST_ENV_MTIME
        current_mtime = _get_env_mtime()
        cls.ENV_FILE_FOUND = current_mtime is not None
        if current_mtime is None or current_mtime == _LAST_ENV_MTIME:
            return

        _load_project_env()
        _LAST_ENV_MTIME = current_mtime

        cls.DB_HOST = os.environ.get("DB_HOST", "127.0.0.1")
        cls.DB_PORT = int(os.environ.get("DB_PORT", "3306"))
        cls.DB_NAME = os.environ.get("DB_NAME", "signconnect_ai")
        cls.DB_USER = os.environ.get("DB_USER", "root")
        cls.DB_PASSWORD = os.environ.get("DB_PASSWORD", "")
        cls.DB_SSL_MODE = os.environ.get("DB_SSL_MODE", "disabled").strip().lower()
        cls.DB_SSL_CA = os.environ.get("DB_SSL_CA", "").strip()
        cls.DB_USES_PLACEHOLDER_PASSWORD = cls.DB_PASSWORD.strip() in PLACEHOLDER_DB_PASSWORDS
        cls.DB_PASSWORD_CONFIGURED = bool(cls.DB_PASSWORD) and not cls.DB_USES_PLACEHOLDER_PASSWORD
        cls.CORS_ORIGINS = _parse_cors_origins(os.environ.get("CORS_ORIGINS", ""))

        env_jwt = os.environ.get("JWT_SECRET_KEY", "").strip()
        cls.JWT_SECRET_KEY = (
            env_jwt
            if env_jwt and env_jwt not in PLACEHOLDER_JWT_SECRETS
            else _DEFAULT_RUNTIME_JWT_SECRET
        )

    # Static frontend directory for convenient local serving
    FRONTEND_DIR = BASE_DIR / "frontend"

    # AI model paths
    HAND_LANDMARKER_MODEL = (
        BASE_DIR / "ai" / "trained_models" / "hand_landmarker.task"
    )
    ISL_GESTURE_MODEL = (
        BASE_DIR / "ai" / "trained_models" / "isl_gesture_model.pkl"
    )
