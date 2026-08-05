UPDATE system_settings
SET setting_key = 'available_to_loan'
WHERE setting_key = 'total_lending_pool';

INSERT INTO system_settings (setting_key, setting_value)
SELECT 'available_to_loan', '500000'
WHERE NOT EXISTS (
  SELECT 1 FROM system_settings WHERE setting_key = 'available_to_loan'
);
