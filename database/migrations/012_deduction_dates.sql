ALTER TABLE loan_applications
ADD COLUMN deduction_dates JSON NULL AFTER decision_reason;
