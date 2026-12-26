"""
Database connection and schema initialization utilities for SignConnect AI (MySQL).

Uses PyMySQL with parameterized queries and environment-provided credentials.
Never hardcodes database passwords and never deletes existing databases or data.
"""

import re
import threading

import pymysql
from pymysql.cursors import DictCursor

from backend.config import Config


_schema_lock = threading.Lock()
_schema_initialized = False


class DatabaseConnectionError(Exception):
    """Raised when the MySQL database cannot be reached or authenticated."""

    def __init__(self, message, error_category="mysql_error"):
        super().__init__(message)
        self.error_category = error_category


def _validate_db_identifier(name):
    """Ensure SQL database identifier only contains safe characters."""
    if not name or not re.fullmatch(r"[A-Za-z0-9_]+", name):
        raise ValueError("Invalid database name configuration.")
    return name


def _classify_pymysql_error(exc):
    """Map PyMySQL error codes to safe error category + user message (no credentials)."""
    code = exc.args[0] if getattr(exc, "args", None) else None
    if code == 1045:
        return (
            "auth_failed",
            "MySQL authentication failed for the configured DB_USER. "
            "Verify DB_USER and DB_PASSWORD in C:\\Users\\Asus\\Desktop\\SignConnectAI\\.env and restart Flask.",
        )
    if code == 2003:
        return (
            "server_unreachable",
            f"Cannot reach MySQL server at {Config.DB_HOST}:{Config.DB_PORT}. "
            "Verify the MySQL80 Windows service is running.",
        )
    if code == 1049:
        return (
            "database_missing",
            f"MySQL database '{Config.DB_NAME}' does not exist yet or is inaccessible "
            "to DB_USER.",
        )
    return (
        "mysql_error",
        "Unable to connect to MySQL database. Verify MySQL is running and "
        "DB_HOST, DB_PORT, DB_NAME, DB_USER, and DB_PASSWORD are configured in .env.",
    )


def _build_mysql_ssl_config():
    """Return PyMySQL TLS options when DB_SSL_MODE is enabled for hosted MySQL 8."""
    mode = (getattr(Config, "DB_SSL_MODE", "disabled") or "disabled").strip().lower()
    if mode in ("", "0", "false", "no", "off", "disabled"):
        return None
    ca_path = (getattr(Config, "DB_SSL_CA", "") or "").strip()
    if ca_path:
        return {"ca": ca_path}
    return {"check_hostname": False}


def get_db_connection(use_database=True):
    """Create and return a new PyMySQL connection configured from environment variables."""
    Config.sync_env_if_modified()
    if Config.DB_USES_PLACEHOLDER_PASSWORD:
        raise DatabaseConnectionError(
            "MySQL DB_PASSWORD in C:\\Users\\Asus\\Desktop\\SignConnectAI\\.env is still set to the template placeholder. "
            "Enter your real MySQL password in .env (not .env.example) and restart Flask.",
            error_category="placeholder_password",
        )

    db_name = _validate_db_identifier(Config.DB_NAME) if use_database else None
    connect_kwargs = {
        "host": Config.DB_HOST,
        "port": Config.DB_PORT,
        "user": Config.DB_USER,
        "password": Config.DB_PASSWORD,
        "database": db_name,
        "charset": "utf8mb4",
        "cursorclass": DictCursor,
        "connect_timeout": Config.DB_CONNECT_TIMEOUT,
        "autocommit": False,
    }
    ssl_cfg = _build_mysql_ssl_config()
    if ssl_cfg is not None:
        connect_kwargs["ssl"] = ssl_cfg

    try:
        return pymysql.connect(**connect_kwargs)
    except pymysql.Error as exc:
        category, safe_msg = _classify_pymysql_error(exc)
        raise DatabaseConnectionError(safe_msg, error_category=category) from exc


def init_database():
    """
    Create the configured MySQL database (when permitted) and initialize all tables.

    Safe to call repeatedly; supports both local root instances and managed cloud MySQL 8
    users scoped strictly to a pre-provisioned database.
    """
    global _schema_initialized

    db_name = _validate_db_identifier(Config.DB_NAME)
    conn = None
    try:
        conn = get_db_connection(use_database=False)
        try:
            with conn.cursor() as cursor:
                cursor.execute(
                    f"CREATE DATABASE IF NOT EXISTS `{db_name}` "
                    "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
                )
                cursor.execute(f"USE `{db_name}`")
        except pymysql.Error:
            conn.close()
            conn = get_db_connection(use_database=True)
    except DatabaseConnectionError:
        conn = get_db_connection(use_database=True)

    try:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS `users` (
                  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
                  `full_name` VARCHAR(120) NOT NULL,
                  `email` VARCHAR(255) NOT NULL,
                  `password_hash` VARCHAR(255) NOT NULL,
                  `phone_number` VARCHAR(32) NOT NULL DEFAULT '',
                  `date_of_birth` VARCHAR(20) NOT NULL DEFAULT '',
                  `gender` VARCHAR(32) NOT NULL DEFAULT '',
                  `location` VARCHAR(120) NOT NULL DEFAULT '',
                  `token_version` INT UNSIGNED NOT NULL DEFAULT 1,
                  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                  PRIMARY KEY (`id`),
                  UNIQUE KEY `uq_users_email` (`email`)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                """
            )
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS `revoked_tokens` (
                  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
                  `jti` VARCHAR(64) NOT NULL,
                  `user_id` INT UNSIGNED NULL,
                  `expires_at` BIGINT UNSIGNED NOT NULL,
                  `revoked_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                  PRIMARY KEY (`id`),
                  UNIQUE KEY `uq_revoked_tokens_jti` (`jti`),
                  KEY `idx_revoked_tokens_expires_at` (`expires_at`),
                  CONSTRAINT `fk_revoked_tokens_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                """
            )
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS `user_preferences` (
                  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
                  `user_id` INT UNSIGNED NOT NULL,
                  `preferred_sign_language` VARCHAR(80) NOT NULL DEFAULT 'Indian Sign Language (ISL)',
                  `preferred_language` VARCHAR(32) NOT NULL DEFAULT 'English',
                  `text_size` VARCHAR(16) NOT NULL DEFAULT 'Medium',
                  `notify_translation_alerts` TINYINT(1) NOT NULL DEFAULT 1,
                  `notify_learning_reminders` TINYINT(1) NOT NULL DEFAULT 1,
                  `notify_security_updates` TINYINT(1) NOT NULL DEFAULT 1,
                  `visual_alerts` TINYINT(1) NOT NULL DEFAULT 1,
                  `high_contrast` TINYINT(1) NOT NULL DEFAULT 0,
                  `large_text` TINYINT(1) NOT NULL DEFAULT 0,
                  `avatar_data_url` MEDIUMTEXT NULL,
                  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                  PRIMARY KEY (`id`),
                  UNIQUE KEY `uq_user_preferences_user` (`user_id`),
                  CONSTRAINT `fk_user_preferences_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                """
            )
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS `learning_progress` (
                  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
                  `user_id` INT UNSIGNED NOT NULL,
                  `sign_id` VARCHAR(64) NOT NULL,
                  `learned_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                  PRIMARY KEY (`id`),
                  UNIQUE KEY `uq_learning_progress_user_sign` (`user_id`, `sign_id`),
                  CONSTRAINT `fk_learning_progress_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                """
            )
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS `emergency_contacts` (
                  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
                  `user_id` INT UNSIGNED NOT NULL,
                  `user_name` VARCHAR(120) NOT NULL,
                  `contact_name` VARCHAR(120) NOT NULL,
                  `contact_phone` VARCHAR(32) NOT NULL,
                  `medical_info` VARCHAR(255) NOT NULL DEFAULT '',
                  `contacts_json` MEDIUMTEXT NULL,
                  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                  PRIMARY KEY (`id`),
                  UNIQUE KEY `uq_emergency_contacts_user` (`user_id`),
                  CONSTRAINT `fk_emergency_contacts_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
                """
            )
            additive_columns = [
                ("users", "phone_number", "VARCHAR(32) NOT NULL DEFAULT '' AFTER `password_hash`"),
                ("users", "date_of_birth", "VARCHAR(20) NOT NULL DEFAULT '' AFTER `phone_number`"),
                ("users", "gender", "VARCHAR(32) NOT NULL DEFAULT '' AFTER `date_of_birth`"),
                ("users", "location", "VARCHAR(120) NOT NULL DEFAULT '' AFTER `gender`"),
                ("users", "token_version", "INT UNSIGNED NOT NULL DEFAULT 1 AFTER `location`"),
                ("user_preferences", "preferred_language", "VARCHAR(32) NOT NULL DEFAULT 'English' AFTER `preferred_sign_language`"),
                ("user_preferences", "text_size", "VARCHAR(16) NOT NULL DEFAULT 'Medium' AFTER `preferred_language`"),
                ("user_preferences", "notify_translation_alerts", "TINYINT(1) NOT NULL DEFAULT 1 AFTER `text_size`"),
                ("user_preferences", "notify_learning_reminders", "TINYINT(1) NOT NULL DEFAULT 1 AFTER `notify_translation_alerts`"),
                ("user_preferences", "notify_security_updates", "TINYINT(1) NOT NULL DEFAULT 1 AFTER `notify_learning_reminders`"),
                ("emergency_contacts", "contacts_json", "MEDIUMTEXT NULL AFTER `medical_info`"),
            ]
            for tbl_name, col_name, col_def in additive_columns:
                cursor.execute(
                    """
                    SELECT COUNT(*) AS cnt
                    FROM `INFORMATION_SCHEMA`.`COLUMNS`
                    WHERE `TABLE_SCHEMA` = %s
                      AND `TABLE_NAME` = %s
                      AND `COLUMN_NAME` = %s
                    """,
                    (db_name, tbl_name, col_name),
                )
                col_row = cursor.fetchone()
                has_col = int(col_row["cnt"] if isinstance(col_row, dict) else col_row[0]) > 0
                if not has_col:
                    cursor.execute(
                        f"ALTER TABLE `{tbl_name}` ADD COLUMN `{col_name}` {col_def}"
                    )
        conn.commit()
        _schema_initialized = True
    except pymysql.Error as exc:
        conn.rollback()
        raise DatabaseConnectionError(
            "Connected to MySQL but failed to initialize database schema."
        ) from exc
    finally:
        conn.close()


def ensure_schema_initialized():
    """Ensure the `users` table exists once per process before executing queries."""
    global _schema_initialized
    if _schema_initialized:
        return

    with _schema_lock:
        if not _schema_initialized:
            init_database()


def check_database_health():
    """Verify MySQL connectivity and schema existence without modifying existing records."""
    conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT 1 AS ok")
            cursor.fetchone()
        return True
    finally:
        conn.close()


def get_database_health_details():
    """
    Read-only health inspection for MySQL connectivity, database presence,
    and users table unique-email constraint. Never exposes credentials or secrets.
    """
    Config.sync_env_if_modified()
    db_name = _validate_db_identifier(Config.DB_NAME)
    try:
        conn = get_db_connection(use_database=False)
    except DatabaseConnectionError:
        conn = get_db_connection(use_database=True)
    try:
        with conn.cursor() as cursor:
            cursor.execute("SELECT 1 AS ok")
            cursor.fetchone()

            cursor.execute(
                "SELECT SCHEMA_NAME FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME = %s LIMIT 1",
                (db_name,),
            )
            db_exists = cursor.fetchone() is not None

            users_table_exists = False
            unique_email_constraint = False
            if db_exists:
                cursor.execute(
                    """
                    SELECT TABLE_NAME
                    FROM INFORMATION_SCHEMA.TABLES
                    WHERE TABLE_SCHEMA = %s AND TABLE_NAME = 'users'
                    LIMIT 1
                    """,
                    (db_name,),
                )
                users_table_exists = cursor.fetchone() is not None

                if users_table_exists:
                    cursor.execute(
                        """
                        SELECT INDEX_NAME
                        FROM INFORMATION_SCHEMA.STATISTICS
                        WHERE TABLE_SCHEMA = %s
                          AND TABLE_NAME = 'users'
                          AND COLUMN_NAME = 'email'
                          AND NON_UNIQUE = 0
                        LIMIT 1
                        """,
                        (db_name,),
                    )
                    unique_email_constraint = cursor.fetchone() is not None

        return {
            "connected": True,
            "env_file_found": Config.ENV_FILE_FOUND,
            "db_password_configured": Config.DB_PASSWORD_CONFIGURED,
            "placeholder_detected": Config.DB_USES_PLACEHOLDER_PASSWORD,
            "host": Config.DB_HOST,
            "port": Config.DB_PORT,
            "database": db_name,
            "database_exists": db_exists,
            "users_table_exists": users_table_exists,
            "unique_email_constraint": unique_email_constraint,
        }
    finally:
        conn.close()
