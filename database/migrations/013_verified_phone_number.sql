ALTER TABLE users
ADD COLUMN verified_phone_number VARCHAR(20) NULL AFTER phone;

UPDATE users
SET verified_phone_number = phone
WHERE verified_phone_number IS NULL AND phone IS NOT NULL;
