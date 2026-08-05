ALTER TABLE reported_issues
  ADD COLUMN image_path VARCHAR(500) NULL AFTER description,
  ADD COLUMN admin_comment TEXT NULL AFTER status;

UPDATE reported_issues SET status = 'pending' WHERE status = 'submitted';
UPDATE reported_issues SET status = 'completed' WHERE status IN ('resolved', 'closed');

ALTER TABLE reported_issues
  MODIFY status ENUM('pending', 'in_progress', 'completed') NOT NULL DEFAULT 'pending';

ALTER TABLE reported_issues
  DROP COLUMN image_data,
  DROP COLUMN image_name;
