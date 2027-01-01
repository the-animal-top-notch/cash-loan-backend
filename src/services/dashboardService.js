const pool = require('../config/db');
const {
  MIN_LOAN_AMOUNT,
  getLoanTermMonths,
  getPreApprovedLimit,
  getApplicantTier,
  getInterestRateForApplicant,
  getSalaryLoanRatio,
  getSalaryLoanPercent,
  getTierLabel,
  calculateLoanSummary,
  roundMoney,
} = require('../utils/loanCalculations');
const { getPaidRepaymentCount, generatePaymentSchedule } = require('../utils/loanPayments');
const {
  getPortfolioPosition,
  getCreditUsedPercent,
  buildFinancialInsights,
} = require('../utils/financialInsights');
const {
  normalizeDocumentsInput,
  validateSubmittedDocuments,
  parseStoredDocuments,
  deleteStoredDocuments,
  deleteReplacedDocuments,
} = require('../utils/loanDocuments');
const {
  getIssueDisplayStatus,
  getIssueStatusClass,
} = require('../utils/issueStatus');
const {
  getLendingPoolSummary,
  getEffectiveMaxLoanAmount,
  getPoolExhaustedMessage,
  reserveLoanAmount,
  releaseLoanAmount,
} = require('./lendingPoolService');
const { getNamfisaFeeRate } = require('./loanFeeSettingsService');
const { getSiteMaintenance, MAINTENANCE_MESSAGE } = require('./maintenanceSettingsService');
const { formatAdditionalImages } = require('../utils/additionalImages');
const {
  formatDeductionDatesForResponse,
  formatDeductionDateLabel,
  parseDeductionDates,
  validateDeductionDates,
} = require('../utils/deductionDates');

const ACTIVE_LOAN_STATUSES = ['approved', 'active'];
const AWAITING_ACCEPTANCE_STATUS = 'awaiting_acceptance';
const PENDING_APPLICATION_STATUSES = [AWAITING_ACCEPTANCE_STATUS, 'submitted'];
const BLOCKING_APPLICATION_STATUSES = [...PENDING_APPLICATION_STATUSES, ...ACTIVE_LOAN_STATUSES];
// Rejected applications do not advance the applicant tier (limit / interest).
const PRIOR_LOAN_STATUSES = ['approved', 'active', 'closed'];

function formatPaidAtLabel(value) {
  if (!value) {
    return '';
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return date.toLocaleDateString('en-NA', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function mergeDeductionDatesWithPayments(deductionDatesValue, paymentRows = []) {
  const deductionDates = formatDeductionDatesForResponse(deductionDatesValue);
  const paymentsByInstallment = new Map(
    paymentRows.map((payment) => [Number(payment.installment_number), payment])
  );

  if (deductionDates.length === 0 && paymentRows.length > 0) {
    return paymentRows
      .sort((a, b) => Number(a.installment_number) - Number(b.installment_number))
      .map((payment) => {
        const dueDate = payment.due_date
          ? String(payment.due_date).slice(0, 10)
          : '';

        return {
          installmentNumber: Number(payment.installment_number),
          dueDate,
          dueDateFormatted: formatDeductionDateLabel(dueDate),
          isCollected: payment.status === 'paid',
          paidAt: payment.paid_at || null,
          paidAtFormatted: formatPaidAtLabel(payment.paid_at),
        };
      });
  }

  return deductionDates.map((deductionDate) => {
    const payment = paymentsByInstallment.get(deductionDate.installmentNumber);

    return {
      ...deductionDate,
      isCollected: payment?.status === 'paid',
      paidAt: payment?.paid_at || null,
      paidAtFormatted: formatPaidAtLabel(payment?.paid_at),
    };
  });
}

async function getActiveLoanApplication(userId) {
  const placeholders = ACTIVE_LOAN_STATUSES.map(() => '?').join(', ');
  const query = `
    SELECT id, status, loan_amount, created_at
    FROM loan_applications
    WHERE user_id = ? AND status IN (${placeholders})
    ORDER BY created_at DESC
    LIMIT 1
  `;

  const [rows] = await pool.execute(query, [userId, ...ACTIVE_LOAN_STATUSES]);
  return rows[0] || null;
}

function getActiveLoanBlockMessage() {
  return 'You already have an active loan. You can apply again once your current loan is closed.';
}

function getPendingApplicationBlockMessage(status) {
  if (status === AWAITING_ACCEPTANCE_STATUS) {
    return 'You already have a loan offer waiting for your acceptance. Accept or decline it from your applications list.';
  }

  return 'You already have a loan application under review. You can update or delete it from your applications list.';
}

async function getPendingLoanApplication(userId) {
  const placeholders = PENDING_APPLICATION_STATUSES.map(() => '?').join(', ');
  const [rows] = await pool.execute(
    `SELECT id, status, loan_amount, created_at
     FROM loan_applications
     WHERE user_id = ? AND status IN (${placeholders})
     ORDER BY created_at DESC
     LIMIT 1`,
    [userId, ...PENDING_APPLICATION_STATUSES]
  );

  return rows[0] || null;
}

function getAccountDeactivatedMessage() {
  return 'Your account has been deactivated. You cannot apply for a new loan until your account is reactivated.';
}

async function getUserIsActive(userId) {
  const [rows] = await pool.execute(
    `SELECT is_active FROM users WHERE id = ? AND role = 'user'`,
    [userId]
  );

  if (rows.length === 0) {
    return false;
  }

  return Boolean(rows[0].is_active);
}

async function getUserLoanBlockStatus(userId) {
  const [rows] = await pool.execute(
    'SELECT is_loan_blocked, loan_block_reason FROM users WHERE id = ? LIMIT 1',
    [userId]
  );

  return {
    isLoanBlocked: Boolean(rows[0]?.is_loan_blocked),
    loanBlockReason: rows[0]?.loan_block_reason || '',
  };
}

function getLoanBlockedMessage(reason) {
  return reason
    ? `You are blocked from applying for loans: ${reason}`
    : 'You are currently blocked from applying for loans. Please contact support.';
}

async function assertUserCanApply(userId) {
  const isAccountActive = await getUserIsActive(userId);

  if (!isAccountActive) {
    const error = new Error(getAccountDeactivatedMessage());
    error.status = 403;
    throw error;
  }

  const { isLoanBlocked, loanBlockReason } = await getUserLoanBlockStatus(userId);

  if (isLoanBlocked) {
    const error = new Error(getLoanBlockedMessage(loanBlockReason));
    error.status = 403;
    throw error;
  }

  const pendingApplication = await getPendingLoanApplication(userId);

  if (pendingApplication) {
    const error = new Error(getPendingApplicationBlockMessage(pendingApplication.status));
    error.status = 409;
    throw error;
  }

  const activeLoan = await getActiveLoanApplication(userId);

  if (activeLoan) {
    const error = new Error(getActiveLoanBlockMessage());
    error.status = 409;
    throw error;
  }
}

async function getPriorApplicationCount(userId, excludeApplicationId = null) {
  const placeholders = PRIOR_LOAN_STATUSES.map(() => '?').join(', ');
  const params = [userId, ...PRIOR_LOAN_STATUSES];
  let query = `
    SELECT COUNT(*) AS total
    FROM loan_applications
    WHERE user_id = ? AND status IN (${placeholders})
  `;

  if (excludeApplicationId) {
    query += ' AND id != ?';
    params.push(excludeApplicationId);
  }

  const [rows] = await pool.execute(query, params);

  return Number(rows[0].total) || 0;
}

async function buildLoanPricing(userId, excludeApplicationId = null) {
  const priorApplicationCount = await getPriorApplicationCount(userId, excludeApplicationId);
  const paidRepaymentCount = await getPaidRepaymentCount(userId);
  const limitMeta = buildLimitMeta(paidRepaymentCount);
  const interestRate = getInterestRateForApplicant();
  const namfisaFeeRate = await getNamfisaFeeRate();

  return {
    ...limitMeta,
    priorApplicationCount,
    paidRepaymentCount,
    interestRate,
    interestPercent: Math.round(interestRate * 100),
    namfisaFeeRate,
    namfisaFeePercent: Math.round(namfisaFeeRate * 10000) / 100,
  };
}

function buildLimitMeta(paidRepaymentCount) {
  const preApprovedLimit = getPreApprovedLimit(paidRepaymentCount);
  const applicantTier = getApplicantTier(paidRepaymentCount);
  const salaryLoanPercent = getSalaryLoanPercent(applicantTier);
  const tierNotes = {
    1: 'Tier 1: up to N$9,999 (fewer than 5 repayments)',
    2: 'Tier 2: up to N$19,999 (5–10 repayments)',
    3: 'Tier 3: up to N$100,000 (more than 10 repayments)',
  };

  return {
    preApprovedLimit,
    applicantTier,
    applicantTierLabel: getTierLabel(applicantTier),
    paidRepaymentCount: Number(paidRepaymentCount) || 0,
    salaryLoanRatio: getSalaryLoanRatio(applicantTier),
    salaryLoanPercent,
    limitNote: `${tierNotes[applicantTier]}. Up to ${salaryLoanPercent}% of monthly salary.`,
  };
}

function formatCurrency(value) {
  return `N$ ${Number(value || 0).toLocaleString('en-NA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatPercent(value) {
  return `${Math.round(value)}%`;
}

function getUserDisplayStatus(status) {
  if (status === AWAITING_ACCEPTANCE_STATUS) {
    return 'Awaiting your acceptance';
  }

  if (status === 'submitted') {
    return 'Submitted (pending review)';
  }

  if (status === 'rejected') {
    return 'Rejected';
  }

  if (status === 'closed') {
    return 'Completed';
  }

  if (['approved', 'active'].includes(status)) {
    return 'Approved';
  }

  return 'Draft';
}

function pickCurrentApplication(applications) {
  const priority = [AWAITING_ACCEPTANCE_STATUS, 'submitted', 'active', 'approved', 'closed'];

  for (const status of priority) {
    const match = applications.find((application) => application.status === status);

    if (match) {
      return match;
    }
  }

  return applications[0] || null;
}

async function getPaymentsByApplicationIds(applicationIds) {
  if (applicationIds.length === 0) {
    return {};
  }

  const placeholders = applicationIds.map(() => '?').join(', ');
  const [paymentRows] = await pool.execute(
    `SELECT loan_application_id, installment_number, due_date, amount, status, paid_at, created_at
     FROM loan_payments
     WHERE loan_application_id IN (${placeholders})
     ORDER BY installment_number ASC`,
    applicationIds
  );

  return paymentRows.reduce((acc, payment) => {
    const key = payment.loan_application_id;

    if (!acc[key]) {
      acc[key] = [];
    }

    acc[key].push(payment);
    return acc;
  }, {});
}

async function getDashboardSummary(userId) {
  const isAccountActive = await getUserIsActive(userId);
  const { isLoanBlocked, loanBlockReason } = await getUserLoanBlockStatus(userId);

  const [applications] = await pool.execute(
    `SELECT *
     FROM loan_applications
     WHERE user_id = ? AND status != 'draft'
     ORDER BY created_at DESC`,
    [userId]
  );

  const applicationIds = applications.map((application) => application.id);
  const paymentsByApplication = await getPaymentsByApplicationIds(applicationIds);
  const formattedApplications = applications.map((application) =>
    formatApplication(application, paymentsByApplication[application.id] || [])
  );
  const currentApplication = pickCurrentApplication(applications);

  const yearStart = new Date(new Date().getFullYear(), 0, 1);
  const applicationsThisYear = applications.filter(
    (app) => new Date(app.created_at) >= yearStart
  ).length;

  const approvedApps = applications.filter((app) =>
    ['approved', 'active', 'closed'].includes(app.status)
  );
  const approvalRate =
    applications.length > 0
      ? (approvedApps.length / applications.length) * 100
      : 100;

  const activeLoan = applications.find((app) => app.status === 'active')
    || applications.find((app) => app.status === 'approved');
  const awaitingAcceptance = applications.find((app) => app.status === AWAITING_ACCEPTANCE_STATUS);
  const pendingApplication = applications.find((app) => app.status === 'submitted');
  const loanForSchedule = activeLoan || pendingApplication;
  const blockingApplication = applications.find((app) =>
    BLOCKING_APPLICATION_STATUSES.includes(app.status)
  );
  const blockingActiveLoan = applications.find((app) =>
    ACTIVE_LOAN_STATUSES.includes(app.status)
  );

  const loanPosition = getPortfolioPosition(approvedApps, paymentsByApplication);
  const activeLoanBalance = loanPosition.outstanding;
  const nextPayment = activeLoan ? Number(activeLoan.monthly_payment) : 0;

  const pendingId = pendingApplication?.id || null;
  const priorApplicationCount = applications.filter(
    (app) => PRIOR_LOAN_STATUSES.includes(app.status) && app.id !== pendingId
  ).length;
  const paidRepaymentCount = await getPaidRepaymentCount(userId);
  const {
    preApprovedLimit,
    applicantTier,
    applicantTierLabel,
    salaryLoanRatio,
    salaryLoanPercent,
    limitNote,
  } = buildLimitMeta(paidRepaymentCount);
  const interestRate = getInterestRateForApplicant();
  const namfisaFeeRate = await getNamfisaFeeRate();
  const lendingPool = await getLendingPoolSummary();
  const siteMaintenance = await getSiteMaintenance();
  const effectiveMaxLoanAmount = getEffectiveMaxLoanAmount(
    preApprovedLimit,
    lendingPool.remainingAmount
  );
  const isPoolLimited = effectiveMaxLoanAmount < preApprovedLimit;

  const creditUsedPercent = getCreditUsedPercent(loanPosition.principal, preApprovedLimit);

  const lastApproved = approvedApps[0];
  const lastApprovalMinutes = lastApproved
    ? Math.max(1, Math.round((Date.now() - new Date(lastApproved.created_at).getTime()) / 60000))
    : null;

  const deductionDates = loanForSchedule ? parseDeductionDates(loanForSchedule.deduction_dates) : [];
  const nextPaymentDate = deductionDates[0]
    ? new Date(`${deductionDates[0]}T00:00:00`)
    : loanForSchedule
      ? new Date(new Date(loanForSchedule.updated_at || loanForSchedule.created_at).getTime() + 30 * 86400000)
      : null;

  return {
    preApprovedLimit,
    effectiveMaxLoanAmount,
    isPoolLimited,
    lendingPoolRemaining: lendingPool.remainingAmount,
    lendingPoolRemainingFormatted: lendingPool.remainingAmountFormatted,
    applicantTier,
    applicantTierLabel,
    paidRepaymentCount,
    priorApplicationCount,
    salaryLoanRatio,
    salaryLoanPercent,
    limitNote,
    interestRate,
    interestPercent: Math.round(interestRate * 100),
    namfisaFeeRate,
    namfisaFeePercent: Math.round(namfisaFeeRate * 10000) / 100,
    canEditPendingApplication: Boolean(pendingApplication),
    activeLoanBalance,
    nextPayment,
    totalRepaid: loanPosition.repaid,
    applicationsThisYear,
    approvalRate,
    currentStatus: activeLoan
      ? 'Active Loan'
      : awaitingAcceptance
        ? 'Awaiting your acceptance'
        : pendingApplication
          ? 'Submitted (pending review)'
          : 'No Active Loan',
    isAccountActive,
    isLoanBlocked,
    canApplyForLoan:
      !siteMaintenance.maintenanceMode
      && isAccountActive
      && !isLoanBlocked
      && !blockingApplication
      && lendingPool.canAcceptApplications,
    activeLoanStatus: blockingActiveLoan?.status || awaitingAcceptance?.status || pendingApplication?.status || null,
    applyBlockMessage: siteMaintenance.maintenanceMode
      ? MAINTENANCE_MESSAGE
      : !isAccountActive
      ? getAccountDeactivatedMessage()
      : isLoanBlocked
        ? getLoanBlockedMessage(loanBlockReason)
        : awaitingAcceptance
          ? getPendingApplicationBlockMessage(AWAITING_ACCEPTANCE_STATUS)
          : pendingApplication
            ? getPendingApplicationBlockMessage(pendingApplication.status)
            : !lendingPool.canAcceptApplications
            ? getPoolExhaustedMessage()
            : blockingActiveLoan
              ? getActiveLoanBlockMessage()
              : null,
    creditUsedPercent,
    lastApprovalMinutes,
    nextPaymentDate: nextPaymentDate ? nextPaymentDate.toISOString() : null,
    currentApplication: currentApplication
      ? formatApplication(
        currentApplication,
        paymentsByApplication[currentApplication.id] || []
      )
      : null,
    stats: [
      {
        label: 'Pre-approved Limit',
        value: formatCurrency(preApprovedLimit),
        note: limitNote,
      },
      {
        label: 'Active Loan Balance',
        value: formatCurrency(activeLoanBalance),
        note: 'Currently outstanding',
      },
      {
        label: 'Next Payment',
        value: formatCurrency(nextPayment),
        note: nextPaymentDate
          ? `Due ${nextPaymentDate.toLocaleDateString('en-NA', { month: 'short', day: 'numeric', year: 'numeric' })}`
          : 'No payment due',
      },
      {
        label: 'Total Repaid',
        value: formatCurrency(loanPosition.repaid),
        note: 'Lifetime repayments',
      },
      {
        label: 'Applications',
        value: String(applicationsThisYear),
        note: 'Submitted this year',
      },
      {
        label: 'Approval Rate',
        value: formatPercent(approvalRate),
        note: 'Last 12 months',
      },
    ],
    recentApplications: formattedApplications.slice(0, 5),
  };
}

async function getFinancialInsights(userId) {
  const placeholders = PRIOR_LOAN_STATUSES.map(() => '?').join(', ');
  const [loans] = await pool.execute(
    `SELECT id, status, loan_amount, interest_amount, namfisa_fee, total_repayable,
            created_at, updated_at
     FROM loan_applications
     WHERE user_id = ? AND status IN (${placeholders})
     ORDER BY created_at ASC`,
    [userId, ...PRIOR_LOAN_STATUSES]
  );
  const paymentsByLoan = await getPaymentsByApplicationIds(loans.map((loan) => loan.id));
  const paidRepaymentCount = await getPaidRepaymentCount(userId);

  return buildFinancialInsights({
    loans,
    paymentsByLoan,
    creditLimit: getPreApprovedLimit(paidRepaymentCount),
  });
}

function formatApplication(row, paymentRows = []) {
  return {
    id: row.id,
    loanAmount: Number(row.loan_amount),
    loanAmountFormatted: formatCurrency(row.loan_amount),
    repaymentTermMonths: row.repayment_term_months,
    interestAmount: Number(row.interest_amount),
    interestAmountFormatted: formatCurrency(row.interest_amount),
    namfisaFee: Number(row.namfisa_fee),
    namfisaFeeFormatted: formatCurrency(row.namfisa_fee),
    totalRepayable: Number(row.total_repayable),
    totalRepayableFormatted: formatCurrency(row.total_repayable),
    monthlyPayment: Number(row.monthly_payment),
    monthlyPaymentFormatted: formatCurrency(row.monthly_payment),
    loanPurpose: row.loan_purpose || 'Personal Loan',
    payoutMethod: row.payout_method || '',
    documents: parseStoredDocuments(row.application_documents),
    additionalImages: formatAdditionalImages(row.additional_images),
    status: row.status,
    displayStatus: getUserDisplayStatus(row.status),
    decisionReason: row.decision_reason || '',
    deductionDates: mergeDeductionDatesWithPayments(row.deduction_dates, paymentRows),
    createdAt: row.created_at,
    canUpdate: row.status === 'submitted',
    canDelete: row.status === 'submitted',
    canAccept: row.status === AWAITING_ACCEPTANCE_STATUS,
    canDecline: row.status === AWAITING_ACCEPTANCE_STATUS,
  };
}

async function assertLoanAmountAllowed(loanAmount, preApprovedLimit, monthlySalary, applicantTier = 1) {
  if (Number(loanAmount) < MIN_LOAN_AMOUNT) {
    const error = new Error(`Loan amount must be at least N$${MIN_LOAN_AMOUNT}`);
    error.status = 400;
    throw error;
  }

  const salary = Number(monthlySalary);
  if (!Number.isFinite(salary) || salary <= 0) {
    const error = new Error('Monthly salary is required and must be greater than 0');
    error.status = 400;
    throw error;
  }

  const lendingPool = await getLendingPoolSummary();

  if (lendingPool.remainingAmount < MIN_LOAN_AMOUNT) {
    const error = new Error(getPoolExhaustedMessage());
    error.status = 409;
    throw error;
  }

  const salaryLoanRatio = getSalaryLoanRatio(applicantTier);
  const salaryLoanPercent = getSalaryLoanPercent(applicantTier);
  const maxFromSalary = roundMoney(salary * salaryLoanRatio);
  const tierOrPoolMax = getEffectiveMaxLoanAmount(
    preApprovedLimit,
    lendingPool.remainingAmount
  );
  const effectiveMaxLoanAmount = Math.min(tierOrPoolMax, maxFromSalary);

  if (Number(loanAmount) > effectiveMaxLoanAmount) {
    let reason = 'your current tier limit';

    if (maxFromSalary <= preApprovedLimit && maxFromSalary <= lendingPool.remainingAmount) {
      reason = `${salaryLoanPercent}% of your salary`;
    } else if (lendingPool.remainingAmount < preApprovedLimit && lendingPool.remainingAmount <= maxFromSalary) {
      reason = 'the available lending pool';
    }

    const error = new Error(
      `Application declined: you can borrow up to N$${effectiveMaxLoanAmount.toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (limited by ${reason}).`
    );
    error.status = 400;
    throw error;
  }

  return { lendingPool, effectiveMaxLoanAmount, maxFromSalary, tierOrPoolMax, salaryLoanPercent };
}

async function submitApplication(userId, payload) {
  const {
    loanAmount,
    monthlySalary,
    payoutMethod = null,
    status = 'submitted',
    documents,
  } = payload;
  const repaymentTermMonths = getLoanTermMonths(loanAmount);

  const normalizedDocuments = normalizeDocumentsInput(documents);

  if (status === 'submitted') {
    validateSubmittedDocuments(normalizedDocuments);
  }

  await assertUserCanApply(userId);

  const pricing = await buildLoanPricing(userId);
  await assertLoanAmountAllowed(
    loanAmount,
    pricing.preApprovedLimit,
    monthlySalary,
    pricing.applicantTier
  );

  const summary = calculateLoanSummary(loanAmount, repaymentTermMonths, {
    interestRate: pricing.interestRate,
    namfisaFeeRate: pricing.namfisaFeeRate,
  });

  const [result] = await pool.execute(
    `INSERT INTO loan_applications (
      user_id, loan_amount, repayment_term_months,
      interest_amount, namfisa_fee, total_repayable, monthly_payment,
      is_emergency, emergency_note, loan_purpose, payout_method, application_documents, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?, ?)`,
    [
      userId,
      loanAmount,
      repaymentTermMonths,
      summary.interest,
      summary.namfisaFee,
      summary.totalRepayable,
      summary.monthly,
      'Personal Loan',
      payoutMethod,
      normalizedDocuments ? JSON.stringify(normalizedDocuments) : null,
      status,
    ]
  );

  const [rows] = await pool.execute(
    'SELECT * FROM loan_applications WHERE id = ?',
    [result.insertId]
  );

  return formatApplication(rows[0]);
}

async function getOwnedPendingApplication(userId, applicationId) {
  const [rows] = await pool.execute(
    `SELECT * FROM loan_applications
     WHERE id = ? AND user_id = ?
     LIMIT 1`,
    [applicationId, userId]
  );

  if (!rows[0]) {
    const error = new Error('Application not found');
    error.status = 404;
    throw error;
  }

  if (rows[0].status !== 'submitted') {
    const error = new Error('Only pending applications can be updated or deleted');
    error.status = 400;
    throw error;
  }

  return rows[0];
}

async function updateApplication(userId, applicationId, payload) {
  const existing = await getOwnedPendingApplication(userId, applicationId);
  const {
    loanAmount,
    monthlySalary,
    documents,
  } = payload;
  const repaymentTermMonths = getLoanTermMonths(loanAmount);

  const payoutMethod = payload.payoutMethod || existing.payout_method || null;
  const existingDocuments = parseStoredDocuments(existing.application_documents);
  const uploadedDocuments = normalizeDocumentsInput(documents) || {};
  const hasNewDocuments = Object.keys(uploadedDocuments).length > 0;
  const mergedDocuments = {
    ...existingDocuments,
    ...uploadedDocuments,
  };

  validateSubmittedDocuments(mergedDocuments);

  const nextLoanAmount = Number(loanAmount);
  const nextTermMonths = Number(repaymentTermMonths);
  const amountUnchanged = Number(existing.loan_amount) === nextLoanAmount;
  const termUnchanged = Number(existing.repayment_term_months) === nextTermMonths;
  const payoutUnchanged = payoutMethod === (existing.payout_method || null);

  if (amountUnchanged && termUnchanged && payoutUnchanged && !hasNewDocuments) {
    return {
      updated: false,
      application: formatApplication(existing),
      message: 'No changes were made. Update the amount, payout method, or documents before saving.',
    };
  }

  const pricing = await buildLoanPricing(userId, applicationId);
  await assertLoanAmountAllowed(
    loanAmount,
    pricing.preApprovedLimit,
    monthlySalary,
    pricing.applicantTier
  );

  const summary = calculateLoanSummary(loanAmount, repaymentTermMonths, {
    interestRate: pricing.interestRate,
    namfisaFeeRate: pricing.namfisaFeeRate,
  });

  await pool.execute(
    `UPDATE loan_applications
     SET loan_amount = ?,
         repayment_term_months = ?,
         interest_amount = ?,
         namfisa_fee = ?,
         total_repayable = ?,
         monthly_payment = ?,
         is_emergency = 0,
         emergency_note = NULL,
         loan_purpose = 'Personal Loan',
         payout_method = ?,
         application_documents = ?,
         status = 'submitted'
     WHERE id = ? AND user_id = ?`,
    [
      loanAmount,
      repaymentTermMonths,
      summary.interest,
      summary.namfisaFee,
      summary.totalRepayable,
      summary.monthly,
      payoutMethod,
      JSON.stringify(mergedDocuments),
      applicationId,
      userId,
    ]
  );

  if (hasNewDocuments) {
    deleteReplacedDocuments(existingDocuments, uploadedDocuments);
  }

  const [rows] = await pool.execute(
    'SELECT * FROM loan_applications WHERE id = ?',
    [applicationId]
  );

  return {
    updated: true,
    application: formatApplication(rows[0]),
    message: 'Loan application updated successfully',
  };
}

async function getOwnedAwaitingApplication(userId, applicationId) {
  const [rows] = await pool.execute(
    `SELECT * FROM loan_applications
     WHERE id = ? AND user_id = ?
     LIMIT 1`,
    [applicationId, userId]
  );

  if (!rows[0]) {
    const error = new Error('Loan offer not found');
    error.status = 404;
    throw error;
  }

  if (rows[0].status !== AWAITING_ACCEPTANCE_STATUS) {
    const error = new Error('Only a loan waiting for your acceptance can be accepted or declined');
    error.status = 400;
    throw error;
  }

  return rows[0];
}

async function acceptLoanOffer(userId, applicationId, payload) {
  const existing = await getOwnedAwaitingApplication(userId, applicationId);
  const isAccountActive = await getUserIsActive(userId);

  if (!isAccountActive) {
    const error = new Error(getAccountDeactivatedMessage());
    error.status = 403;
    throw error;
  }

  const { isLoanBlocked, loanBlockReason } = await getUserLoanBlockStatus(userId);

  if (isLoanBlocked) {
    const error = new Error(getLoanBlockedMessage(loanBlockReason));
    error.status = 403;
    throw error;
  }

  const existingDocuments = parseStoredDocuments(existing.application_documents);
  const uploadedDocuments = normalizeDocumentsInput(payload.documents) || {};
  const normalizedDocuments = {
    ...existingDocuments,
    ...uploadedDocuments,
  };
  validateSubmittedDocuments(normalizedDocuments);

  const salary = Number(payload.monthlySalary);
  if (Number.isFinite(salary) && salary > 0) {
    const pricing = await buildLoanPricing(userId, applicationId);
    await assertLoanAmountAllowed(
      existing.loan_amount,
      pricing.preApprovedLimit,
      salary,
      pricing.applicantTier
    );
  } else if (!existingDocuments.certifiedId || !existingDocuments.bankStatement || !existingDocuments.payslip) {
    const error = new Error('Monthly salary is required and must be greater than 0');
    error.status = 400;
    throw error;
  }

  // Admin-created loans are approved by the client's acceptance. The deduction
  // dates were set when the admin created the loan, so no second review is needed.
  let deductionDates;
  try {
    deductionDates = validateDeductionDates(
      parseDeductionDates(existing.deduction_dates),
      Number(existing.repayment_term_months)
    );
  } catch (error) {
    const missingDates = new Error(
      'This loan is missing deduction dates. Ask the office to cancel it and create it again.'
    );
    missingDates.status = 400;
    throw missingDates;
  }

  await reserveLoanAmount(existing.loan_amount);

  try {
    const [updateResult] = await pool.execute(
      `UPDATE loan_applications
       SET application_documents = ?,
           deduction_dates = ?,
           status = 'approved',
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND user_id = ? AND status = ?`,
      [
        JSON.stringify(normalizedDocuments),
        JSON.stringify(deductionDates),
        applicationId,
        userId,
        AWAITING_ACCEPTANCE_STATUS,
      ]
    );

    if (updateResult.affectedRows === 0) {
      const error = new Error('Only a loan waiting for your acceptance can be accepted or declined');
      error.status = 400;
      throw error;
    }
  } catch (error) {
    await releaseLoanAmount(existing.loan_amount);
    throw error;
  }

  const [rows] = await pool.execute(
    'SELECT * FROM loan_applications WHERE id = ?',
    [applicationId]
  );

  await generatePaymentSchedule(rows[0]);

  return formatApplication(rows[0]);
}

async function declineLoanOffer(userId, applicationId) {
  await getOwnedAwaitingApplication(userId, applicationId);

  await pool.execute(
    `UPDATE loan_applications
     SET status = 'rejected',
         decision_reason = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND user_id = ? AND status = ?`,
    ['Declined by the client.', applicationId, userId, AWAITING_ACCEPTANCE_STATUS]
  );

  const [rows] = await pool.execute(
    'SELECT * FROM loan_applications WHERE id = ?',
    [applicationId]
  );

  return formatApplication(rows[0]);
}

async function deleteApplication(userId, applicationId) {
  const existing = await getOwnedPendingApplication(userId, applicationId);
  const existingDocuments = parseStoredDocuments(existing.application_documents);

  await pool.execute(
    'DELETE FROM loan_applications WHERE id = ? AND user_id = ? AND status = ?',
    [applicationId, userId, 'submitted']
  );

  deleteStoredDocuments(existingDocuments);

  return { id: applicationId };
}

async function getApplications(userId) {
  const [rows] = await pool.execute(
    `SELECT * FROM loan_applications
     WHERE user_id = ? AND status != 'draft'
     ORDER BY created_at DESC`,
    [userId]
  );

  if (rows.length === 0) {
    return [];
  }

  const applicationIds = rows.map((row) => row.id);
  const paymentsByApplication = await getPaymentsByApplicationIds(applicationIds);

  return rows.map((row) => formatApplication(row, paymentsByApplication[row.id] || []));
}

const MAX_NOMINATIONS_PER_YEAR = 2;

function formatNomination(row) {
  return {
    id: row.id,
    name: row.nominee_name,
    region: row.nominee_region || '',
    town: row.nominee_town,
    contactPerson: row.contact_person || '',
    contactPersonPhone: row.contact_person_phone || '',
    reason: row.reason,
    status: row.status,
    nominatedAt: row.created_at,
  };
}

async function countNominationsForYear(userId, year = new Date().getFullYear()) {
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS total
     FROM community_nominations
     WHERE user_id = ?
       AND YEAR(created_at) = ?`,
    [userId, year]
  );

  return Number(rows[0].total);
}

async function submitNomination(
  userId,
  { nomineeName, nomineeRegion, nomineeTown, contactPerson, contactPersonPhone, reason }
) {
  const yearCount = await countNominationsForYear(userId);

  if (yearCount >= MAX_NOMINATIONS_PER_YEAR) {
    const error = new Error(
      `You can submit up to ${MAX_NOMINATIONS_PER_YEAR} nominations per year. You can update your existing nominations instead.`
    );
    error.status = 409;
    throw error;
  }

  const [result] = await pool.execute(
    `INSERT INTO community_nominations
      (user_id, nominee_name, nominee_region, nominee_town, contact_person, contact_person_phone, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      userId,
      nomineeName.trim(),
      nomineeRegion.trim(),
      nomineeTown.trim(),
      contactPerson.trim(),
      contactPersonPhone.trim(),
      reason.trim(),
    ]
  );

  const [rows] = await pool.execute(
    'SELECT * FROM community_nominations WHERE id = ?',
    [result.insertId]
  );

  return formatNomination(rows[0]);
}

async function updateNomination(
  userId,
  nominationId,
  { nomineeName, nomineeRegion, nomineeTown, contactPerson, contactPersonPhone, reason }
) {
  const [existingRows] = await pool.execute(
    `SELECT * FROM community_nominations
     WHERE id = ? AND user_id = ?
     LIMIT 1`,
    [nominationId, userId]
  );

  if (!existingRows[0]) {
    const error = new Error('Nomination not found');
    error.status = 404;
    throw error;
  }

  const nominationYear = new Date(existingRows[0].created_at).getFullYear();
  const currentYear = new Date().getFullYear();

  if (nominationYear !== currentYear) {
    const error = new Error('You can only update nominations from the current year');
    error.status = 400;
    throw error;
  }

  await pool.execute(
    `UPDATE community_nominations
     SET nominee_name = ?,
         nominee_region = ?,
         nominee_town = ?,
         contact_person = ?,
         contact_person_phone = ?,
         reason = ?
     WHERE id = ? AND user_id = ?`,
    [
      nomineeName.trim(),
      nomineeRegion.trim(),
      nomineeTown.trim(),
      contactPerson.trim(),
      contactPersonPhone.trim(),
      reason.trim(),
      nominationId,
      userId,
    ]
  );

  const [rows] = await pool.execute(
    'SELECT * FROM community_nominations WHERE id = ?',
    [nominationId]
  );

  return formatNomination(rows[0]);
}

async function getNominations(userId) {
  const [rows] = await pool.execute(
    `SELECT * FROM community_nominations
     WHERE user_id = ?
     ORDER BY created_at DESC`,
    [userId]
  );

  const yearCount = await countNominationsForYear(userId);

  return {
    nominations: rows.map(formatNomination),
    yearLimit: MAX_NOMINATIONS_PER_YEAR,
    yearCount,
    remaining: Math.max(0, MAX_NOMINATIONS_PER_YEAR - yearCount),
    year: new Date().getFullYear(),
  };
}

function formatIssue(row) {
  const displayStatus = getIssueDisplayStatus(row.status);

  return {
    id: row.id,
    issueType: row.issue_type,
    description: row.description,
    imageUrl: row.image_path || null,
    status: row.status,
    displayStatus,
    statusClass: getIssueStatusClass(displayStatus),
    adminComment: row.admin_comment || null,
    reportedAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function submitIssue(userId, { issueType, description, imagePath }) {
  const [result] = await pool.execute(
    `INSERT INTO reported_issues (user_id, issue_type, description, image_path, status)
     VALUES (?, ?, ?, ?, 'pending')`,
    [userId, issueType, description.trim(), imagePath || null]
  );

  const [rows] = await pool.execute(
    'SELECT * FROM reported_issues WHERE id = ?',
    [result.insertId]
  );

  return formatIssue(rows[0]);
}

async function getIssues(userId) {
  const [rows] = await pool.execute(
    `SELECT * FROM reported_issues
     WHERE user_id = ?
     ORDER BY created_at DESC`,
    [userId]
  );

  return rows.map(formatIssue);
}

function getSuggestionDisplayStatus(status) {
  if (status === 'reviewed') {
    return 'Reviewed';
  }

  if (status === 'implemented') {
    return 'Implemented';
  }

  return 'Pending Review';
}

function formatSuggestion(row) {
  return {
    id: row.id,
    suggestion: row.suggestion,
    status: row.status,
    displayStatus: getSuggestionDisplayStatus(row.status),
    adminComment: row.admin_comment || '',
    submittedAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function submitSuggestion(userId, { suggestion }) {
  const trimmed = suggestion?.trim();

  if (!trimmed) {
    const error = new Error('Suggestion is required');
    error.status = 400;
    throw error;
  }

  const [result] = await pool.execute(
    `INSERT INTO system_suggestions (user_id, suggestion, status)
     VALUES (?, ?, 'pending')`,
    [userId, trimmed]
  );

  const [rows] = await pool.execute(
    'SELECT * FROM system_suggestions WHERE id = ?',
    [result.insertId]
  );

  return formatSuggestion(rows[0]);
}

async function getSuggestions(userId) {
  const [rows] = await pool.execute(
    `SELECT * FROM system_suggestions
     WHERE user_id = ?
     ORDER BY created_at DESC`,
    [userId]
  );

  return rows.map(formatSuggestion);
}

module.exports = {
  ACTIVE_LOAN_STATUSES,
  PENDING_APPLICATION_STATUSES,
  BLOCKING_APPLICATION_STATUSES,
  getActiveLoanApplication,
  getPendingLoanApplication,
  getActiveLoanBlockMessage,
  getPendingApplicationBlockMessage,
  assertUserCanApply,
  buildLoanPricing,
  assertLoanAmountAllowed,
  acceptLoanOffer,
  declineLoanOffer,
  getDashboardSummary,
  getFinancialInsights,
  submitApplication,
  updateApplication,
  deleteApplication,
  getApplications,
  submitNomination,
  updateNomination,
  getNominations,
  MAX_NOMINATIONS_PER_YEAR,
  submitIssue,
  getIssues,
  submitSuggestion,
  getSuggestions,
  calculateLoanSummary,
};
