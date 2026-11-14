INSERT INTO system_settings (setting_key, setting_value)
VALUES ('namfisa_fee_rate', '0.01')
ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value);
