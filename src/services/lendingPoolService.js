const pool = require('../config/db');
const { MIN_LOAN_AMOUNT } = require('../utils/loanCalculations');

const AVAILABLE_SETTING_KEY = 'available_to_loan';
const DEFAULT_AVAILABLE_AMOUNT = 500000;

function formatCurrency(value) {
  return Number(value || 0).toLocaleString('en-NA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

async function getAvailableToLoanAmount() {
  const [rows] = await pool.execute(
    'SELECT setting_value FROM system_settings WHERE setting_key = ? LIMIT 1',
    [AVAILABLE_SETTING_KEY]
  );

  if (rows.length === 0) {
    const [legacyRows] = await pool.execute(
      'SELECT setting_value FROM system_settings WHERE setting_key = ? LIMIT 1',
      ['total_lending_pool']
    );

    if (legacyRows.length > 0) {
      return Number(legacyRows[0].setting_value) || DEFAULT_AVAILABLE_AMOUNT;
    }

    return DEFAULT_AVAILABLE_AMOUNT;
  }

  return Number(rows[0].setting_value) || DEFAULT_AVAILABLE_AMOUNT;
}

async function getLendingPoolSummary() {
  const availableAmount = await getAvailableToLoanAmount();

  return {
    availableAmount,
    availableAmountFormatted: `N$ ${formatCurrency(availableAmount)}`,
    remainingAmount: availableAmount,
    remainingAmountFormatted: `N$ ${formatCurrency(availableAmount)}`,
    canAcceptApplications: availableAmount >= MIN_LOAN_AMOUNT,
  };
}

function getEffectiveMaxLoanAmount(preApprovedLimit, availableAmount) {
  return Math.min(Number(preApprovedLimit) || 0, Math.max(0, Number(availableAmount) || 0));
}

function getPoolLimitedMessage(availableAmount) {
  return `Only N$ ${formatCurrency(availableAmount)} is available to loan. Please apply for this amount or less.`;
}

function getPoolExhaustedMessage() {
  return 'No lending funds are currently available. New applications are temporarily unavailable.';
}

async function assertLoanAmountWithinPool(loanAmount) {
  const summary = await getLendingPoolSummary();

  if (summary.availableAmount < MIN_LOAN_AMOUNT) {
    const error = new Error(getPoolExhaustedMessage());
    error.status = 409;
    throw error;
  }

  if (Number(loanAmount) > summary.availableAmount) {
    const error = new Error(getPoolLimitedMessage(summary.availableAmount));
    error.status = 400;
    throw error;
  }

  return summary;
}

async function updateAvailableToLoan(availableAmount) {
  const amount = Number(availableAmount);

  if (!Number.isFinite(amount) || amount < 0) {
    const error = new Error('Available to loan must be a valid amount');
    error.status = 400;
    throw error;
  }

  await pool.execute(
    `INSERT INTO system_settings (setting_key, setting_value)
     VALUES (?, ?)
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = CURRENT_TIMESTAMP`,
    [AVAILABLE_SETTING_KEY, String(amount)]
  );

  await pool.execute(
    'DELETE FROM system_settings WHERE setting_key = ?',
    ['total_lending_pool']
  );

  return getLendingPoolSummary();
}

async function reserveLoanAmount(loanAmount) {
  const amount = Number(loanAmount);
  const summary = await getLendingPoolSummary();

  if (!Number.isFinite(amount) || amount <= 0) {
    const error = new Error('Invalid loan amount for lending pool update');
    error.status = 400;
    throw error;
  }

  if (amount > summary.availableAmount) {
    const error = new Error(
      `Cannot approve this loan. Only N$ ${formatCurrency(summary.availableAmount)} is available to loan.`
    );
    error.status = 400;
    throw error;
  }

  const nextAvailable = Math.max(0, Number((summary.availableAmount - amount).toFixed(2)));
  return updateAvailableToLoan(nextAvailable);
}

async function releaseLoanAmount(loanAmount) {
  const amount = Number(loanAmount);
  const summary = await getLendingPoolSummary();

  if (!Number.isFinite(amount) || amount <= 0) {
    return summary;
  }

  const nextAvailable = Number((summary.availableAmount + amount).toFixed(2));
  return updateAvailableToLoan(nextAvailable);
}

module.exports = {
  getLendingPoolSummary,
  getEffectiveMaxLoanAmount,
  getPoolLimitedMessage,
  getPoolExhaustedMessage,
  assertLoanAmountWithinPool,
  updateAvailableToLoan,
  reserveLoanAmount,
  releaseLoanAmount,
};
