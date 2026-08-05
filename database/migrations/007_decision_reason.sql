ALTER TABLE loan_applications
  ADD COLUMN decision_reason TEXT NULL AFTER application_documents;
