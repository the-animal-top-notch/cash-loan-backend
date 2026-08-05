USE cash_loan;

ALTER TABLE otp_codes
  ADD COLUMN is_verified TINYINT(1) NOT NULL DEFAULT 0 AFTER is_used;
