const pool = require('../config/db');

const MAINTENANCE_SETTING_KEY = 'site_maintenance';
const MAINTENANCE_MESSAGE = "The site is under maintenance. Please contact us on What's App.";

function isEnabledValue(value) {
  return String(value || '').trim() === '1';
}

async function getSiteMaintenance() {
  const [rows] = await pool.execute(
    'SELECT setting_value FROM system_settings WHERE setting_key = ? LIMIT 1',
    [MAINTENANCE_SETTING_KEY]
  );

  const maintenanceMode = rows.length > 0 && isEnabledValue(rows[0].setting_value);

  return {
    maintenanceMode,
    message: maintenanceMode ? MAINTENANCE_MESSAGE : '',
  };
}

async function assertClientSiteOpen() {
  const settings = await getSiteMaintenance();

  if (settings.maintenanceMode) {
    const error = new Error(MAINTENANCE_MESSAGE);
    error.status = 503;
    error.isPublic = true;
    throw error;
  }
}

async function updateSiteMaintenance(enabled) {
  const maintenanceMode = Boolean(enabled);

  await pool.execute(
    `INSERT INTO system_settings (setting_key, setting_value)
     VALUES (?, ?)
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = CURRENT_TIMESTAMP`,
    [MAINTENANCE_SETTING_KEY, maintenanceMode ? '1' : '0']
  );

  return getSiteMaintenance();
}

module.exports = {
  MAINTENANCE_MESSAGE,
  getSiteMaintenance,
  assertClientSiteOpen,
  updateSiteMaintenance,
};
