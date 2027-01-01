ALTER TABLE loan_applications
  ADD COLUMN created_by_admin TINYINT(1) NOT NULL DEFAULT 0
  AFTER application_documents;

UPDATE loan_applications
SET created_by_admin = 1
WHERE status = 'awaiting_acceptance';
