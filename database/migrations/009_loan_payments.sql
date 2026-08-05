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
