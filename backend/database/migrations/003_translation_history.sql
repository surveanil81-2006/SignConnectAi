-- Additive Translation History table migration for SignConnect AI (MySQL 8+)
-- Preserves all existing tables and user records.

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
