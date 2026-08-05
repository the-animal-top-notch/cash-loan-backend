USE cash_loan;

ALTER TABLE users
  ADD COLUMN role ENUM('user', 'admin') NOT NULL DEFAULT 'user' AFTER is_active;

ALTER TABLE loan_applications
  ADD COLUMN loan_purpose VARCHAR(100) NULL AFTER emergency_note;
