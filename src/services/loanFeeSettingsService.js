const pool = require('../config/db');
const { NAMFISA_FEE_RATE, roundMoney } = require('../utils/loanCalculations');

const NAMFISA_SETTING_KEY = 'namfisa_fee_rate';

function toPercent(rate) {
  return roundMoney(Number(rate) * 100);
}

function fromPercent(percent) {
  return Number(percent) / 100;
}

async function getNamfisaFeeRate() {
  const [rows] = await pool.execute(
    'SELECT setting_value FROM system_settings WHERE setting_key = ? LIMIT 1',
    [NAMFISA_SETTING_KEY]
  );

  if (rows.length === 0) {
    return NAMFISA_FEE_RATE;
  }

  const rate = Number(rows[0].setting_value);

  if (!Number.isFinite(rate) || rate < 0) {
    return NAMFISA_FEE_RATE;
  }

  return rate;
}

function sanitizeNamfisaFeeRate(rate) {
  const numericRate = Number(rate);

  if (!Number.isFinite(numericRate) || numericRate < 0) {
    return NAMFISA_FEE_RATE;
  }

  // Public/admin reads never expose more than 100%.
  return Math.min(numericRate, 1);
}

async function getLoanFeeSettings() {
  const namfisaFeeRate = sanitizeNamfisaFeeRate(await getNamfisaFeeRate());
  const namfisaFeePercent = toPercent(namfisaFeeRate);

  return {
    namfisaFeeRate,
    namfisaFeePercent,
    namfisaFeePercentFormatted: `${namfisaFeePercent}%`,
  };
}

async function getPublicLoanFeeSettings() {
  const settings = await getLoanFeeSettings();

  // Minimal public payload only — no internal setting keys or admin metadata.
  return {
    namfisaFeeRate: settings.namfisaFeeRate,
    namfisaFeePercent: settings.namfisaFeePercent,
    namfisaFeePercentFormatted: settings.namfisaFeePercentFormatted,
  };
}

async function updateNamfisaFeePercent(percentInput) {
  const percent = Number(percentInput);

  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    const error = new Error('NAMFISA fee must be between 0% and 100%');
    error.status = 400;
    throw error;
  }

  const rate = fromPercent(percent);

  await pool.execute(
    `INSERT INTO system_settings (setting_key, setting_value)
     VALUES (?, ?)
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = CURRENT_TIMESTAMP`,
    [NAMFISA_SETTING_KEY, String(rate)]
  );

  return getLoanFeeSettings();
}

module.exports = {
  NAMFISA_SETTING_KEY,
  getNamfisaFeeRate,
  getLoanFeeSettings,
  getPublicLoanFeeSettings,
  updateNamfisaFeePercent,
};
