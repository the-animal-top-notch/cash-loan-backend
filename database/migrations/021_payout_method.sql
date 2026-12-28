ALTER TABLE loan_applications
  ADD COLUMN payout_method ENUM('account_transfer', 'eft') NULL AFTER loan_purpose;
