USE cash_loan;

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
  status ENUM('draft', 'submitted', 'approved', 'rejected', 'active', 'closed') NOT NULL DEFAULT 'submitted',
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
  nominee_town VARCHAR(100) NOT NULL,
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
  image_data LONGTEXT NULL,
  image_name VARCHAR(255) NULL,
  status ENUM('submitted', 'in_progress', 'resolved', 'closed') NOT NULL DEFAULT 'submitted',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_issues_user (user_id)
);
