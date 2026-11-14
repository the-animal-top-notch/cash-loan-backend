ALTER TABLE loan_applications
ADD COLUMN proof_of_payment_path VARCHAR(500) NULL AFTER deduction_dates;
