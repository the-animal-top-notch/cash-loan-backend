const pool = require('../config/db');
const {
  sendPaymentReceivedSms,
  sendTierUnlockSms,
} = require('../services/loanNotificationService');
const { parseDeductionDates } = require('./deductionDates');
const {
  getApplicantTier,
  getTierUnlockMessage,
} = require('./loanCalculations');

function formatCurrency(value) {
  return Number(value || 0).toLocaleString('en-NA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function addMonths(date, months) {
  const result = new Date(date);
  result.setMonth(result.getMonth() + months);
  return result;
}

function toDateString(date) {
  return date.toISOString().slice(0, 10);
}

async function generatePaymentSchedule(loan) {
  if (!['approved', 'active', 'closed'].includes(loan.status)) {
    return;
  }

  const [existingRows] = await pool.execute(
    'SELECT id FROM loan_payments WHERE loan_application_id = ? LIMIT 1',
    [loan.id]
  );

  if (existingRows.length > 0) {
    return;
  }

  const startDate = new Date(loan.updated_at || loan.created_at);
  const installments = Number(loan.repayment_term_months) || 1;
  const amount = Number(loan.monthly_payment);
  const deductionDates = parseDeductionDates(loan.deduction_dates);

  for (let installment = 1; installment <= installments; installment += 1) {
    const dueDate = deductionDates[installment - 1]
      || toDateString(addMonths(startDate, installment));
    let status = 'pending';
    let paidAt = null;

    if (loan.status === 'closed') {
      status = 'paid';
      paidAt = loan.updated_at || loan.created_at;
    }

    await pool.execute(
      `INSERT INTO loan_payments
       (loan_application_id, user_id, installment_number, due_date, amount, paid_at, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [loan.id, loan.user_id, installment, dueDate, amount, paidAt, status]
    );
  }
}

async function ensureUserPaymentSchedules(userId) {
  const [loans] = await pool.execute(
    `SELECT id, user_id, repayment_term_months, monthly_payment, status, created_at, updated_at, deduction_dates
     FROM loan_applications
     WHERE user_id = ? AND status IN ('approved', 'active', 'closed')`,
    [userId]
  );

  for (const loan of loans) {
    await generatePaymentSchedule(loan);
  }
}

async function syncPaymentStatuses(userId) {
  await pool.execute(
    `UPDATE loan_payments
     SET status = 'late', updated_at = CURRENT_TIMESTAMP
     WHERE user_id = ?
       AND status = 'pending'
       AND due_date < CURDATE()`,
    [userId]
  );

  await pool.execute(
    `UPDATE loan_payments
     SET status = 'missed', updated_at = CURRENT_TIMESTAMP
     WHERE user_id = ?
       AND status = 'late'
       AND due_date < DATE_SUB(CURDATE(), INTERVAL 7 DAY)`,
    [userId]
  );
}

async function markLoanPaymentsClosed(loanApplicationId) {
  await pool.execute(
    `UPDATE loan_payments
     SET status = 'paid',
         paid_at = COALESCE(paid_at, CURRENT_TIMESTAMP),
         updated_at = CURRENT_TIMESTAMP
     WHERE loan_application_id = ?
       AND status IN ('pending', 'late', 'missed')`,
    [loanApplicationId]
  );
}

function getDeactivationAssessment(stats) {
  let score = 0;
  const factors = [];

  if (stats.missedPayments >= 1) {
    score += 4;
    factors.push(`${stats.missedPayments} missed payment${stats.missedPayments === 1 ? '' : 's'}`);
  }

  if (stats.latePayments >= 2) {
    score += 3;
    factors.push(`${stats.latePayments} late payments`);
  } else if (stats.latePayments === 1) {
    score += 1;
    factors.push('1 late payment');
  }

  if (stats.overdueAmount > 0) {
    score += 2;
    factors.push(`N$ ${formatCurrency(stats.overdueAmount)} overdue`);
  }

  if (stats.rejectedApplications >= 2) {
    score += 1;
    factors.push(`${stats.rejectedApplications} rejected loan applications`);
  }

  if (stats.openIssues >= 2) {
    score += 1;
    factors.push(`${stats.openIssues} open support issues`);
  } else if (stats.openIssues === 1) {
    score += 0.5;
    factors.push('1 open support issue');
  }

  if (stats.activeLoans > 0 && stats.latePayments > 0) {
    score += 1;
    factors.push('Late on an active loan');
  }

  if (stats.onTimePayments >= 3 && stats.latePayments === 0 && stats.missedPayments === 0) {
    factors.push(`${stats.onTimePayments} on-time payments`);
  }

  if (stats.approvalRate >= 75 && stats.totalApplications > 0) {
    factors.push(`Strong approval rate (${stats.approvalRate}%)`);
  }

  let level = 'low';
  let recommendation = 'User appears to be in good standing. Deactivation is not recommended.';
  let actionLabel = 'Keep Active';

  if (score >= 5) {
    level = 'high';
    recommendation = 'High-risk profile based on payment history and account activity. Deactivation is recommended.';
    actionLabel = 'Recommend Deactivation';
  } else if (score >= 2) {
    level = 'medium';
    recommendation = 'Some payment or conduct concerns found. Review the details below before deciding.';
    actionLabel = 'Review Carefully';
  }

  return {
    level,
    score: Math.round(score * 10) / 10,
    recommendation,
    actionLabel,
    factors,
  };
}

function formatPaymentRow(row) {
  return {
    id: row.id,
    installmentNumber: row.installment_number,
    dueDate: row.due_date,
    amount: Number(row.amount),
    amountFormatted: `N$ ${formatCurrency(row.amount)}`,
    status: row.status,
    displayStatus:
      row.status === 'paid'
        ? 'Paid'
        : row.status === 'late'
          ? 'Late'
          : row.status === 'missed'
            ? 'Missed'
            : 'Pending',
    paidAt: row.paid_at,
    loanApplicationId: row.loan_application_id,
    canMarkReceived: ['pending', 'late', 'missed'].includes(row.status),
    isCollected: row.status === 'paid',
  };
}

function buildPaymentSummary(loan, paymentRows) {
  const totalToCollect = Number(loan.total_repayable || 0);
  const totalCollected = paymentRows
    .filter((payment) => payment.status === 'paid')
    .reduce((sum, payment) => sum + Number(payment.amount), 0);
  const outstanding = Math.max(0, totalToCollect - totalCollected);

  return {
    totalToCollect,
    totalToCollectFormatted: `N$ ${formatCurrency(totalToCollect)}`,
    totalCollected,
    totalCollectedFormatted: `N$ ${formatCurrency(totalCollected)}`,
    outstanding,
    outstandingFormatted: `N$ ${formatCurrency(outstanding)}`,
  };
}

async function getLoanPayments(loanApplicationId) {
  const [loanRows] = await pool.execute(
    `SELECT id, user_id, repayment_term_months, monthly_payment, total_repayable, status, created_at, updated_at, deduction_dates
     FROM loan_applications
     WHERE id = ?`,
    [loanApplicationId]
  );

  if (loanRows.length === 0) {
    const error = new Error('Application not found');
    error.status = 404;
    throw error;
  }

  const loan = loanRows[0];

  if (['approved', 'active', 'closed'].includes(loan.status)) {
    await generatePaymentSchedule(loan);
    await syncPaymentStatuses(loan.user_id);
  }

  const [paymentRows] = await pool.execute(
    `SELECT *
     FROM loan_payments
     WHERE loan_application_id = ?
     ORDER BY installment_number ASC`,
    [loanApplicationId]
  );

  const payments = paymentRows.map(formatPaymentRow);

  return {
    payments,
    summary: buildPaymentSummary(loan, paymentRows),
  };
}

async function getPaidRepaymentCount(userId) {
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS total
     FROM loan_payments
     WHERE user_id = ? AND status = 'paid'`,
    [userId]
  );

  return Number(rows[0]?.total) || 0;
}

async function markPaymentReceived(paymentId) {
  const [rows] = await pool.execute(
    `SELECT lp.*,
            la.status AS loan_status,
            la.loan_amount,
            la.repayment_term_months,
            u.phone,
            u.first_name,
            u.last_name
     FROM loan_payments lp
     INNER JOIN loan_applications la ON la.id = lp.loan_application_id
     INNER JOIN users u ON u.id = lp.user_id
     WHERE lp.id = ?
     LIMIT 1`,
    [paymentId]
  );

  if (rows.length === 0) {
    const error = new Error('Payment not found');
    error.status = 404;
    throw error;
  }

  const payment = rows[0];

  if (payment.status === 'paid') {
    const error = new Error('This payment has already been marked as received');
    error.status = 400;
    throw error;
  }

  if (!['approved', 'active', 'closed'].includes(payment.loan_status)) {
    const error = new Error('Payments can only be recorded for approved or active loans');
    error.status = 400;
    throw error;
  }

  const previousPaidCount = await getPaidRepaymentCount(payment.user_id);

  await pool.execute(
    `UPDATE loan_payments
     SET status = 'paid',
         paid_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [paymentId]
  );

  const [remainingRows] = await pool.execute(
    `SELECT COUNT(*) AS unpaid
     FROM loan_payments
     WHERE loan_application_id = ?
       AND status IN ('pending', 'late', 'missed')`,
    [payment.loan_application_id]
  );

  let loanClosed = false;

  if (
    Number(remainingRows[0].unpaid) === 0
    && ['approved', 'active'].includes(payment.loan_status)
  ) {
    await pool.execute(
      `UPDATE loan_applications
       SET status = 'closed', updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [payment.loan_application_id]
    );
    loanClosed = true;
  }

  await sendPaymentReceivedSms({
    phone: payment.phone,
    amount: payment.amount,
    installmentNumber: payment.installment_number,
    totalInstallments: Number(payment.repayment_term_months) || 1,
  });

  const nextPaidCount = previousPaidCount + 1;
  const previousTier = getApplicantTier(previousPaidCount);
  const nextTier = getApplicantTier(nextPaidCount);
  let unlockedTier = null;

  if (nextTier > previousTier && nextTier >= 2) {
    unlockedTier = nextTier;
    await sendTierUnlockSms({
      phone: payment.phone,
      message: getTierUnlockMessage(nextTier),
    });
  }

  const [updatedRows] = await pool.execute(
    'SELECT * FROM loan_payments WHERE id = ? LIMIT 1',
    [paymentId]
  );

  return {
    payment: formatPaymentRow(updatedRows[0]),
    loanClosed,
    unlockedTier,
    message: loanClosed
      ? 'Payment marked as collected. All installments paid — loan marked as completed.'
      : unlockedTier
        ? `Payment marked as collected. Tier ${unlockedTier} unlock SMS sent to the user.`
        : 'Payment marked as collected. Acknowledgement SMS sent to the user.',
  };
}

async function getUserPaymentStats(userId) {
  await ensureUserPaymentSchedules(userId);
  await syncPaymentStatuses(userId);

  const [paymentRows] = await pool.execute(
    `SELECT lp.*, la.loan_amount
     FROM loan_payments lp
     INNER JOIN loan_applications la ON la.id = lp.loan_application_id
     WHERE lp.user_id = ?
     ORDER BY lp.due_date DESC, lp.installment_number DESC`,
    [userId]
  );

  const payments = paymentRows.map(formatPaymentRow);
  const latePayments = payments.filter((payment) => payment.status === 'late').length;
  const missedPayments = payments.filter((payment) => payment.status === 'missed').length;
  const onTimePayments = payments.filter((payment) => payment.status === 'paid').length;
  const pendingPayments = payments.filter((payment) => payment.status === 'pending').length;
  const overdueAmount = payments
    .filter((payment) => ['late', 'missed'].includes(payment.status))
    .reduce((sum, payment) => sum + payment.amount, 0);

  const nextDuePayment = payments
    .filter((payment) => payment.status === 'pending')
    .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate))[0] || null;

  return {
    payments,
    latePayments,
    missedPayments,
    onTimePayments,
    pendingPayments,
    overdueAmount,
    overdueAmountFormatted: `N$ ${formatCurrency(overdueAmount)}`,
    nextDuePayment,
  };
}

module.exports = {
  generatePaymentSchedule,
  ensureUserPaymentSchedules,
  syncPaymentStatuses,
  markLoanPaymentsClosed,
  getDeactivationAssessment,
  getUserPaymentStats,
  getPaidRepaymentCount,
  getLoanPayments,
  markPaymentReceived,
};
