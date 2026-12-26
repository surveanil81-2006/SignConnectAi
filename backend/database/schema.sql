-- Database schema definition for SignConnect AI (MySQL 8+)
-- Safe idempotent setup: creates database and tables only if absent.

CREATE DATABASE IF NOT EXISTS `signconnect_ai`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `signconnect_ai`;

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `learning_progress` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `sign_id` VARCHAR(64) NOT NULL,
  `learned_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_learning_progress_user_sign` (`user_id`, `sign_id`),
  CONSTRAINT `fk_learning_progress_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `translation_history` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `translation_type` VARCHAR(40) NOT NULL,
  `original_input` TEXT NOT NULL,
  `translated_output` TEXT NOT NULL,
  `language` VARCHAR(64) NOT NULL DEFAULT 'English (India) (en-IN)',
  `status` VARCHAR(32) NOT NULL DEFAULT 'Completed',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_translation_history_user_created` (`user_id`, `created_at`),
  KEY `idx_translation_history_user_type` (`user_id`, `translation_type`),
  CONSTRAINT `fk_translation_history_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
