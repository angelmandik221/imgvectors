-- StockLine AI - Complete MySQL 8+ Database Schema
-- Charset: utf8mb4 for full Unicode support

CREATE DATABASE IF NOT EXISTS `stockline_ai` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `stockline_ai`;

CREATE TABLE IF NOT EXISTS `pricing_plans` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `slug` VARCHAR(64) NOT NULL UNIQUE,
  `name` VARCHAR(100) NOT NULL,
  `tagline` VARCHAR(255) DEFAULT '',
  `price_monthly` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `price_yearly` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `monthly_conversions` INT NOT NULL DEFAULT 25,
  `max_file_size_mb` INT NOT NULL DEFAULT 10,
  `max_batch_size` INT NOT NULL DEFAULT 3,
  `allowed_formats` VARCHAR(120) NOT NULL DEFAULT 'SVG,EPS,PDF,DXF',
  `ultra_hd_enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `api_access` TINYINT(1) NOT NULL DEFAULT 0,
  `priority_queue` TINYINT(1) NOT NULL DEFAULT 0,
  `features_json` TEXT NOT NULL,
  `is_popular` TINYINT(1) NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `users` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(120) NOT NULL,
  `email` VARCHAR(190) NOT NULL UNIQUE,
  `password_hash` VARCHAR(255) NOT NULL,
  `role` ENUM('user', 'admin') NOT NULL DEFAULT 'user',
  `status` ENUM('active', 'suspended') NOT NULL DEFAULT 'active',
  `plan_id` INT NOT NULL DEFAULT 1,
  `credits_used_month` INT NOT NULL DEFAULT 0,
  `total_conversions` INT NOT NULL DEFAULT 0,
  `total_downloads` INT NOT NULL DEFAULT 0,
  `api_token` VARCHAR(128) DEFAULT NULL,
  `last_login_at` TIMESTAMP NULL DEFAULT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `fk_users_plan` FOREIGN KEY (`plan_id`) REFERENCES `pricing_plans`(`id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `uploads` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `uuid` VARCHAR(64) NOT NULL UNIQUE,
  `user_id` INT NULL,
  `session_key` VARCHAR(128) NULL,
  `original_name` VARCHAR(255) NOT NULL,
  `stored_name` VARCHAR(255) NOT NULL,
  `mime_type` VARCHAR(80) NOT NULL,
  `file_size` BIGINT NOT NULL,
  `width` INT NOT NULL DEFAULT 0,
  `height` INT NOT NULL DEFAULT 0,
  `is_demo` TINYINT(1) NOT NULL DEFAULT 0,
  `expires_at` TIMESTAMP NULL DEFAULT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_uploads_user` (`user_id`),
  INDEX `idx_uploads_expires` (`expires_at`),
  CONSTRAINT `fk_uploads_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `conversions` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `uuid` VARCHAR(64) NOT NULL UNIQUE,
  `batch_id` VARCHAR(64) NULL,
  `user_id` INT NULL,
  `session_key` VARCHAR(128) NULL,
  `upload_id` INT NOT NULL,
  `project_title` VARCHAR(190) DEFAULT '',
  `vector_mode` VARCHAR(32) NOT NULL DEFAULT 'stock_stroke_only',
  `no_fill` TINYINT(1) NOT NULL DEFAULT 1,
  `color_count` INT NOT NULL DEFAULT 8,
  `style` VARCHAR(64) NOT NULL DEFAULT 'stock_line',
  `line_thickness` VARCHAR(32) NOT NULL DEFAULT 'medium',
  `detail_level` VARCHAR(32) NOT NULL DEFAULT 'high',
  `background` VARCHAR(32) NOT NULL DEFAULT 'transparent',
  `line_color` VARCHAR(32) NOT NULL DEFAULT '#000000',
  `vector_quality` VARCHAR(32) NOT NULL DEFAULT 'high',
  `smoothing` VARCHAR(32) NOT NULL DEFAULT 'medium',
  `corner_style` VARCHAR(32) NOT NULL DEFAULT 'balanced',
  `artboard_mode` VARCHAR(32) NOT NULL DEFAULT 'automatic',
  `bg_removal` TINYINT(1) NOT NULL DEFAULT 1,
  `status` ENUM('queued', 'processing', 'completed', 'failed') NOT NULL DEFAULT 'queued',
  `progress` INT NOT NULL DEFAULT 0,
  `error_message` TEXT NULL,
  `svg_path` VARCHAR(255) NULL,
  `path_count` INT NOT NULL DEFAULT 0,
  `node_count` INT NOT NULL DEFAULT 0,
  `processing_ms` INT NOT NULL DEFAULT 0,
  `is_saved` TINYINT(1) NOT NULL DEFAULT 0,
  `download_count` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `completed_at` TIMESTAMP NULL DEFAULT NULL,
  INDEX `idx_conv_user` (`user_id`),
  INDEX `idx_conv_batch` (`batch_id`),
  INDEX `idx_conv_status` (`status`),
  CONSTRAINT `fk_conv_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_conv_upload` FOREIGN KEY (`upload_id`) REFERENCES `uploads`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `downloads` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `conversion_id` INT NULL,
  `batch_id` VARCHAR(64) NULL,
  `user_id` INT NULL,
  `format` VARCHAR(16) NOT NULL,
  `ip_address` VARCHAR(64) DEFAULT '',
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX `idx_dl_conv` (`conversion_id`),
  INDEX `idx_dl_user` (`user_id`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `site_settings` (
  `setting_key` VARCHAR(100) PRIMARY KEY,
  `setting_value` TEXT NOT NULL,
  `category` VARCHAR(64) NOT NULL DEFAULT 'general',
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `ai_api_configs` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `provider` VARCHAR(64) NOT NULL UNIQUE,
  `display_name` VARCHAR(120) NOT NULL,
  `api_endpoint` VARCHAR(255) DEFAULT '',
  `api_key_encrypted` TEXT DEFAULT '',
  `model_name` VARCHAR(120) DEFAULT '',
  `is_enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `priority` INT NOT NULL DEFAULT 1,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `payment_gateways` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `gateway_key` VARCHAR(64) NOT NULL UNIQUE,
  `display_name` VARCHAR(120) NOT NULL,
  `mode` ENUM('sandbox', 'live') NOT NULL DEFAULT 'sandbox',
  `account_number` VARCHAR(80) DEFAULT '',
  `account_type` VARCHAR(40) DEFAULT 'merchant',
  `instructions` TEXT NULL,
  `public_key` VARCHAR(255) DEFAULT '',
  `secret_key` VARCHAR(255) DEFAULT '',
  `webhook_secret` VARCHAR(255) DEFAULT '',
  `is_enabled` TINYINT(1) NOT NULL DEFAULT 0,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `advertisements` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `title` VARCHAR(160) NOT NULL,
  `placement` ENUM('homepage_banner', 'workspace_sidebar', 'download_modal', 'dashboard_card') NOT NULL DEFAULT 'homepage_banner',
  `badge_text` VARCHAR(60) DEFAULT 'Sponsored',
  `headline` VARCHAR(200) NOT NULL,
  `description` VARCHAR(350) DEFAULT '',
  `cta_text` VARCHAR(80) DEFAULT 'Learn More',
  `target_url` VARCHAR(500) NOT NULL,
  `impressions` INT NOT NULL DEFAULT 0,
  `clicks` INT NOT NULL DEFAULT 0,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `payment_transactions` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `invoice_number` VARCHAR(64) NOT NULL UNIQUE,
  `user_id` INT NULL,
  `user_email` VARCHAR(190) DEFAULT '',
  `plan_id` INT NULL,
  `plan_name` VARCHAR(120) DEFAULT '',
  `gateway_key` VARCHAR(64) NOT NULL DEFAULT 'manual',
  `amount` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `currency` VARCHAR(12) NOT NULL DEFAULT 'USD',
  `billing_cycle` ENUM('monthly', 'yearly', 'one_time') NOT NULL DEFAULT 'monthly',
  `status` ENUM('paid', 'pending', 'failed', 'refunded') NOT NULL DEFAULT 'paid',
  `transaction_ref` VARCHAR(190) DEFAULT '',
  `notes` TEXT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `idx_pay_user` (`user_id`),
  INDEX `idx_pay_status` (`status`),
  CONSTRAINT `fk_pay_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_pay_plan` FOREIGN KEY (`plan_id`) REFERENCES `pricing_plans`(`id`) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `support_requests` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `ticket_code` VARCHAR(64) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `email` VARCHAR(190) NOT NULL,
  `topic` VARCHAR(80) DEFAULT 'general',
  `subject` VARCHAR(200) DEFAULT '',
  `message` TEXT NOT NULL,
  `status` ENUM('open', 'in_progress', 'resolved', 'closed') NOT NULL DEFAULT 'open',
  `admin_note` TEXT NULL,
  `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
