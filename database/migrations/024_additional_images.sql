ALTER TABLE loan_applications
  ADD COLUMN additional_images JSON NULL
  AFTER proof_of_payment_path;
