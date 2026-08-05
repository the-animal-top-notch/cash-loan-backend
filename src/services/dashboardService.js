const pool = require('../config/db');
const {
  MIN_LOAN_AMOUNT,
  LIMIT_THIRD_PLUS,
  getPreApprovedLimit,
  getApplicantTier,
  calculateLoanSummary,
} = require('../utils/loanCalculations');
const {
  normalizeDocumentsInput,
  validateSubmittedDocuments,
} = require('../utils/loanDocuments');
const {
  getIssueDisplayStatus,
  getIssueStatusClass,
} = require('../utils/issueStatus');
const {
  getLendingPoolSummary,
  getEffectiveMaxLoanAmount,
  getPoolExhaustedMessage,
  assertLoanAmountWithinPool,
} = require('./lendingPoolService');
const {
  formatDeductionDatesForResponse,
  formatDeductionDateLabel,
  parseDeductionDates,
} = require('../utils/deductionDates');

const ACTIVE_LOAN_STATUSES = ['approved', 'active'];
const PENDING_APPLICATION_STATUSES = ['submitted'];
const BLOCKING_APPLICATION_STATUSES = [...PENDING_APPLICATION_STATUSES, ...ACTIVE_LOAN_STATUSES];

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

function getPendingApplicationBlockMessage() {
  return 'You already have a loan application under review. Please wait for a decision before submitting another.';
}

async function getPendingLoanApplication(userId) {
  const [rows] = await pool.execute(
    `SELECT id, status, loan_amount, created_at
     FROM loan_applications
     WHERE user_id = ? AND status = 'submitted'
     ORDER BY created_at DESC
     LIMIT 1`,
    [userId]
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

async function assertUserCanApply(userId) {
  const isAccountActive = await getUserIsActive(userId);

  if (!isAccountActive) {
    const error = new Error(getAccountDeactivatedMessage());
    error.status = 403;
    throw error;
  }

  const pendingApplication = await getPendingLoanApplication(userId);

  if (pendingApplication) {
    const error = new Error(getPendingApplicationBlockMessage());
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

async function getPriorApplicationCount(userId) {
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS total
     FROM loan_applications
     WHERE user_id = ? AND status != 'draft'`,
    [userId]
  );

  return Number(rows[0].total) || 0;
}

function buildLimitMeta(priorApplicationCount) {
  const preApprovedLimit = getPreApprovedLimit(priorApplicationCount);
  const applicantTier = getApplicantTier(priorApplicationCount);
  const tierNotes = {
    1: 'First-time applicant limit',
    2: 'Second-time applicant limit',
    3: 'Returning applicant limit',
  };

  return {
    preApprovedLimit,
    applicantTier,
    priorApplicationCount,
    limitNote: tierNotes[applicantTier],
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
  const priority = ['submitted', 'active', 'approved', 'closed'];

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
    `SELECT loan_application_id, installment_number, due_date, status, paid_at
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
  const pendingApplication = applications.find((app) => app.status === 'submitted');
  const loanForSchedule = activeLoan || pendingApplication;
  const blockingApplication = applications.find((app) =>
    BLOCKING_APPLICATION_STATUSES.includes(app.status)
  );
  const blockingActiveLoan = applications.find((app) =>
    ACTIVE_LOAN_STATUSES.includes(app.status)
  );

  const activeLoanBalance = activeLoan
    ? Number(activeLoan.total_repayable)
    : 0;
  const nextPayment = activeLoan ? Number(activeLoan.monthly_payment) : 0;

  const closedTotal = applications
    .filter((app) => app.status === 'closed')
    .reduce((sum, app) => sum + Number(app.total_repayable), 0);

  const priorApplicationCount = applications.filter((app) => app.status !== 'draft').length;
  const { preApprovedLimit, applicantTier, limitNote } = buildLimitMeta(priorApplicationCount);
  const lendingPool = await getLendingPoolSummary();
  const effectiveMaxLoanAmount = getEffectiveMaxLoanAmount(
    preApprovedLimit,
    lendingPool.remainingAmount
  );
  const isPoolLimited = effectiveMaxLoanAmount < preApprovedLimit;

  const creditUsedPercent = preApprovedLimit
    ? Math.min(100, Math.round((activeLoanBalance / preApprovedLimit) * 100))
    : 0;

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
    limitNote,
    activeLoanBalance,
    nextPayment,
    totalRepaid: closedTotal,
    applicationsThisYear,
    approvalRate,
    currentStatus: activeLoan
      ? 'Active Loan'
      : pendingApplication
        ? 'Submitted (pending review)'
        : 'No Active Loan',
    isAccountActive,
    canApplyForLoan:
      isAccountActive
      && !blockingApplication
      && lendingPool.canAcceptApplications,
    activeLoanStatus: blockingActiveLoan?.status || pendingApplication?.status || null,
    applyBlockMessage: !isAccountActive
      ? getAccountDeactivatedMessage()
      : pendingApplication
        ? getPendingApplicationBlockMessage()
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
        value: formatCurrency(closedTotal),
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
  const [rows] = await pool.execute(
    `SELECT loan_amount, total_repayable, status, created_at
     FROM loan_applications
     WHERE user_id = ?
     ORDER BY created_at ASC`,
    [userId]
  );

  const totalBorrowed = rows.reduce((sum, row) => sum + Number(row.loan_amount), 0);
  const totalRepayable = rows.reduce((sum, row) => sum + Number(row.total_repayable), 0);
  const totalInterestAndFees = totalRepayable - totalBorrowed;
  const approvedOrActiveCount = rows.filter((row) =>
    ['approved', 'active', 'closed'].includes(row.status)
  ).length;
  const applicationCount = rows.length;
  const approvalRate = applicationCount
    ? Math.round((approvedOrActiveCount / applicationCount) * 100)
    : 0;
  const limitMeta = buildLimitMeta(applicationCount);

  return {
    ...limitMeta,
    totals: {
      borrowed: Number(totalBorrowed.toFixed(2)),
      repayable: Number(totalRepayable.toFixed(2)),
      interestAndFees: Number(totalInterestAndFees.toFixed(2)),
    },
    metrics: {
      applications: applicationCount,
      approvedOrActive: approvedOrActiveCount,
      approvalRate,
    },
    trend: rows.map((row) => ({
      date: row.created_at,
      loanAmount: Number(row.loan_amount),
      repayableAmount: Number(row.total_repayable),
      status: row.status,
    })),
  };
}

function formatApplication(row, paymentRows = []) {
  return {
    id: row.id,
    loanAmount: Number(row.loan_amount),
    loanAmountFormatted: formatCurrency(row.loan_amount),
    repaymentTermMonths: row.repayment_term_months,
    interestAmount: Number(row.interest_amount),
    namfisaFee: Number(row.namfisa_fee),
    totalRepayable: Number(row.total_repayable),
    totalRepayableFormatted: formatCurrency(row.total_repayable),
    monthlyPayment: Number(row.monthly_payment),
    monthlyPaymentFormatted: formatCurrency(row.monthly_payment),
    loanPurpose: row.loan_purpose || (row.is_emergency ? 'Emergency Loan' : 'Personal Loan'),
    isEmergency: Boolean(row.is_emergency),
    emergencyNote: row.emergency_note,
    status: row.status,
    displayStatus: getUserDisplayStatus(row.status),
    decisionReason: row.decision_reason || '',
    deductionDates: mergeDeductionDatesWithPayments(row.deduction_dates, paymentRows),
    createdAt: row.created_at,
  };
}

async function submitApplication(userId, payload) {
  const {
    loanAmount,
    repaymentTermMonths,
    isEmergency,
    emergencyNote,
    status = 'submitted',
    documents,
  } = payload;

  if (isEmergency && !emergencyNote?.trim()) {
    const error = new Error('Emergency description is required for emergency requests');
    error.status = 400;
    throw error;
  }

  const normalizedDocuments = normalizeDocumentsInput(documents);

  if (status === 'submitted') {
    validateSubmittedDocuments(normalizedDocuments, Boolean(isEmergency));
  }

  await assertUserCanApply(userId);

  const priorApplicationCount = await getPriorApplicationCount(userId);
  const { preApprovedLimit } = buildLimitMeta(priorApplicationCount);

  if (Number(loanAmount) < MIN_LOAN_AMOUNT) {
    const error = new Error(`Loan amount must be at least N$${MIN_LOAN_AMOUNT}`);
    error.status = 400;
    throw error;
  }

  if (Number(loanAmount) > preApprovedLimit) {
    const error = new Error(
      `Loan amount exceeds your pre-approved limit of N$${preApprovedLimit.toLocaleString('en-NA')}`
    );
    error.status = 400;
    throw error;
  }

  const lendingPool = await assertLoanAmountWithinPool(loanAmount);
  const effectiveMaxLoanAmount = getEffectiveMaxLoanAmount(
    preApprovedLimit,
    lendingPool.remainingAmount
  );

  if (Number(loanAmount) > effectiveMaxLoanAmount) {
    const error = new Error(
      `Loan amount exceeds the available lending pool. You can apply for up to N$${effectiveMaxLoanAmount.toLocaleString('en-NA')}.`
    );
    error.status = 400;
    throw error;
  }

  const summary = calculateLoanSummary(loanAmount, repaymentTermMonths);

  const loanPurpose = isEmergency ? 'Emergency Loan' : 'Personal Loan';

  const [result] = await pool.execute(
    `INSERT INTO loan_applications (
      user_id, loan_amount, repayment_term_months,
      interest_amount, namfisa_fee, total_repayable, monthly_payment,
      is_emergency, emergency_note, loan_purpose, application_documents, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      userId,
      loanAmount,
      repaymentTermMonths,
      summary.interest,
      summary.namfisaFee,
      summary.totalRepayable,
      summary.monthly,
      isEmergency ? 1 : 0,
      emergencyNote?.trim() || null,
      loanPurpose,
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

function formatNomination(row) {
  return {
    id: row.id,
    name: row.nominee_name,
    town: row.nominee_town,
    reason: row.reason,
    status: row.status,
    nominatedAt: row.created_at,
  };
}

async function submitNomination(userId, { nomineeName, nomineeTown, reason }) {
  const [result] = await pool.execute(
    `INSERT INTO community_nominations (user_id, nominee_name, nominee_town, reason)
     VALUES (?, ?, ?, ?)`,
    [userId, nomineeName.trim(), nomineeTown.trim(), reason.trim()]
  );

  const [rows] = await pool.execute(
    'SELECT * FROM community_nominations WHERE id = ?',
    [result.insertId]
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

  return rows.map(formatNomination);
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

module.exports = {
  ACTIVE_LOAN_STATUSES,
  PENDING_APPLICATION_STATUSES,
  BLOCKING_APPLICATION_STATUSES,
  getActiveLoanApplication,
  getPendingLoanApplication,
  getActiveLoanBlockMessage,
  getPendingApplicationBlockMessage,
  getDashboardSummary,
  getFinancialInsights,
  submitApplication,
  getApplications,
  submitNomination,
  getNominations,
  submitIssue,
  getIssues,
  calculateLoanSummary,
};
