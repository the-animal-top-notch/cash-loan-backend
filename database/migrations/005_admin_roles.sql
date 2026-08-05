USE cash_loan;

ALTER TABLE users
  MODIFY COLUMN role ENUM('user', 'admin', 'super_admin') NOT NULL DEFAULT 'user';

UPDATE users
SET role = 'super_admin'
WHERE email = 'admin@gmail.com' AND role = 'admin';
