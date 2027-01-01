ALTER TABLE loan_applications
  MODIFY COLUMN status ENUM(
    'draft',
    'awaiting_acceptance',
    'submitted',
    'approved',
    'rejected',
    'active',
    'closed'
  ) NOT NULL DEFAULT 'submitted';
