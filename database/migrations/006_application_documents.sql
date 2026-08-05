ALTER TABLE loan_applications
  ADD COLUMN application_documents LONGTEXT NULL AFTER loan_purpose;
