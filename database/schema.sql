CREATE DATABASE IF NOT EXISTS cash_loan
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE cash_loan;

CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  phone VARCHAR(20) NOT NULL UNIQUE,
  verified_phone_number VARCHAR(20) NULL,
  email VARCHAR(255) NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  first_name VARCHAR(100) NULL,
  last_name VARCHAR(100) NULL,
  username VARCHAR(100) NULL UNIQUE,
  age TINYINT UNSIGNED NULL,
  region VARCHAR(100) NULL,
  town VARCHAR(100) NULL,
  is_phone_verified TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  is_loan_blocked TINYINT(1) NOT NULL DEFAULT 0,
  loan_block_reason VARCHAR(500) NULL,
  role ENUM('user', 'admin', 'super_admin') NOT NULL DEFAULT 'user',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_users_phone (phone)
);

CREATE TABLE IF NOT EXISTS otp_codes (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  phone VARCHAR(20) NOT NULL,
  code VARCHAR(255) NOT NULL,
  purpose ENUM('registration', 'login', 'password_reset') NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  is_used TINYINT(1) NOT NULL DEFAULT 0,
  is_verified TINYINT(1) NOT NULL DEFAULT 0,
  attempt_count TINYINT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_otp_phone_purpose (phone, purpose),
  INDEX idx_otp_expires (expires_at)
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  token_hash VARCHAR(64) NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  revoked_at TIMESTAMP NULL,
  replaced_by_hash VARCHAR(64) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_refresh_token_hash (token_hash),
  INDEX idx_refresh_user (user_id),
  INDEX idx_refresh_expires (expires_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  token_hash VARCHAR(255) NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  is_used TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_reset_user (user_id)
);

CREATE TABLE IF NOT EXISTS loan_applications (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  loan_amount DECIMAL(12, 2) NOT NULL,
  repayment_term_months TINYINT UNSIGNED NOT NULL,
  interest_amount DECIMAL(12, 2) NOT NULL,
  namfisa_fee DECIMAL(12, 2) NOT NULL,
  total_repayable DECIMAL(12, 2) NOT NULL,
  monthly_payment DECIMAL(12, 2) NOT NULL,
  is_emergency TINYINT(1) NOT NULL DEFAULT 0,
  emergency_note TEXT NULL,
  loan_purpose VARCHAR(100) NULL,
  payout_method ENUM('account_transfer', 'eft') NULL,
  application_documents LONGTEXT NULL,
  created_by_admin TINYINT(1) NOT NULL DEFAULT 0,
  decision_reason TEXT NULL,
  deduction_dates JSON NULL,
  proof_of_payment_path VARCHAR(500) NULL,
  additional_images JSON NULL,
  status ENUM('draft', 'awaiting_acceptance', 'submitted', 'approved', 'rejected', 'active', 'closed') NOT NULL DEFAULT 'submitted',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_loans_user (user_id),
  INDEX idx_loans_status (status)
);

CREATE TABLE IF NOT EXISTS community_nominations (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  nominee_name VARCHAR(100) NOT NULL,
  nominee_region VARCHAR(100) NULL,
  nominee_town VARCHAR(100) NOT NULL,
  contact_person VARCHAR(100) NULL,
  contact_person_phone VARCHAR(20) NULL,
  reason TEXT NOT NULL,
  status ENUM('submitted', 'reviewing', 'selected', 'declined') NOT NULL DEFAULT 'submitted',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_nominations_user (user_id)
);

CREATE TABLE IF NOT EXISTS reported_issues (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  issue_type VARCHAR(100) NOT NULL,
  description TEXT NOT NULL,
  image_path VARCHAR(500) NULL,
  status ENUM('pending', 'in_progress', 'completed') NOT NULL DEFAULT 'pending',
  admin_comment TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_issues_user (user_id)
);

CREATE TABLE IF NOT EXISTS system_suggestions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  suggestion TEXT NOT NULL,
  status ENUM('pending', 'reviewed', 'implemented') NOT NULL DEFAULT 'pending',
  admin_comment TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_suggestions_user (user_id),
  INDEX idx_suggestions_status (status)
);

CREATE TABLE IF NOT EXISTS loan_payments (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  loan_application_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  installment_number TINYINT UNSIGNED NOT NULL,
  due_date DATE NOT NULL,
  amount DECIMAL(12, 2) NOT NULL,
  paid_at TIMESTAMP NULL,
  status ENUM('pending', 'paid', 'late', 'missed') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (loan_application_id) REFERENCES loan_applications(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY uniq_loan_installment (loan_application_id, installment_number),
  INDEX idx_payments_user (user_id),
  INDEX idx_payments_status (status),
  INDEX idx_payments_due (due_date)
);

CREATE TABLE IF NOT EXISTS system_settings (
  setting_key VARCHAR(100) PRIMARY KEY,
  setting_value VARCHAR(500) NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

INSERT INTO system_settings (setting_key, setting_value)
VALUES
  ('namfisa_fee_rate', '0.01'),
  ('available_to_loan', '500000'),
  ('site_maintenance', '0')
ON DUPLICATE KEY UPDATE setting_key = setting_key;
