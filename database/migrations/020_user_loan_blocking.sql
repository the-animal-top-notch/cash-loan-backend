ALTER TABLE users
  ADD COLUMN is_loan_blocked TINYINT(1) NOT NULL DEFAULT 0 AFTER is_active,
  ADD COLUMN loan_block_reason VARCHAR(500) NULL AFTER is_loan_blocked;
