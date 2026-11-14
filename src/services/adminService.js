const pool = require('../config/db');
const { normalizePhone, sanitizePagination } = require('../utils/helpers');
const { formatDocumentsForReview, parseStoredDocuments } = require('../utils/loanDocuments');
const { rowsToXlsxBuffer } = require('../utils/xlsxExport');
const { sendLoanDecisionSms } = require('./loanNotificationService');
const {
  generatePaymentSchedule,
  markLoanPaymentsClosed,
  getDeactivationAssessment,
  getUserPaymentStats,
} = require('../utils/loanPayments');
const {
  formatDeductionDatesForResponse,
  validateDeductionDates,
} = require('../utils/deductionDates');
const {
  getIssueDisplayStatus,
  getIssueStatusClass,
  ISSUE_STATUSES,
} = require('../utils/issueStatus');
const { reserveLoanAmount, releaseLoanAmount } = require('./lendingPoolService');

function formatCurrency(value) {
  return Number(value || 0).toLocaleString('en-NA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function getLoanPurpose(row) {
  if (row.loan_purpose) {
    return row.loan_purpose;
  }

  if (row.is_emergency) {
    return 'Emergency Loan';
  }

  return 'Personal Loan';
}

function getDisplayStatus(status) {
  if (status === 'submitted') {
    return 'Pending Review';
  }

  if (status === 'approved' || status === 'active') {
    return 'Approved';
  }

  if (status === 'closed') {
    return 'Completed';
  }

  if (status === 'rejected') {
    return 'Rejected';
  }

  return 'Draft';
}

function getActionLabel(status) {
  if (status === 'submitted') {
    return 'Review';
  }

  if (status === 'approved') {
    return 'Activate';
  }

  if (status === 'active' || status === 'closed' || status === 'rejected') {
    return 'Completed';
  }

  return 'Review';
}

function formatApplication(row) {
  const firstName = row.first_name || '';
  const lastName = row.last_name || '';
  const fullName = `${firstName} ${lastName}`.trim() || row.username || 'Applicant';
  const email = row.email || `${row.phone}@instantpath.local`;

  return {
    id: row.id,
    applicant: {
      id: row.user_id,
      name: fullName,
      email,
      phone: row.phone || '',
      initials: fullName
        .split(' ')
        .map((part) => part.charAt(0))
        .join('')
        .slice(0, 2)
        .toUpperCase(),
    },
    loanAmount: Number(row.loan_amount),
    loanAmountFormatted: `N$ ${formatCurrency(row.loan_amount)}`,
    termMonths: row.repayment_term_months,
    termLabel: `${row.repayment_term_months} Month Term`,
    interestAmountFormatted: `N$ ${formatCurrency(row.interest_amount)}`,
    namfisaFeeFormatted: `N$ ${formatCurrency(row.namfisa_fee)}`,
    totalRepayableFormatted: `N$ ${formatCurrency(row.total_repayable)}`,
    monthlyPaymentFormatted: `N$ ${formatCurrency(row.monthly_payment)}`,
    purpose: getLoanPurpose(row),
    submissionDate: row.created_at,
    status: row.status,
    displayStatus: getDisplayStatus(row.status),
    actionLabel: getActionLabel(row.status),
    isEmergency: Boolean(row.is_emergency),
    emergencyNote: row.emergency_note || '',
    decisionReason: row.decision_reason || '',
    deductionDates: formatDeductionDatesForResponse(row.deduction_dates),
    proofOfPaymentPath: row.proof_of_payment_path || '',
    proofOfPaymentUrl: row.proof_of_payment_path || null,
    documents: formatDocumentsForReview(row.application_documents, Boolean(row.is_emergency)),
  };
}

async function getOverviewStats() {
  const [[disbursedRow]] = await pool.execute(
    `SELECT COALESCE(SUM(loan_amount), 0) AS total, COUNT(DISTINCT user_id) AS clients
     FROM loan_applications
     WHERE status IN ('approved', 'active', 'closed')`
  );

  const [[pendingRow]] = await pool.execute(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN is_emergency = 1 THEN 1 ELSE 0 END) AS highPriority
     FROM loan_applications
     WHERE status = 'submitted'`
  );

  const [[revenueRow]] = await pool.execute(
    `SELECT COALESCE(SUM(interest_amount + namfisa_fee), 0) AS total
     FROM loan_applications
     WHERE status IN ('approved', 'active', 'closed')
       AND MONTH(created_at) = MONTH(CURRENT_DATE())
       AND YEAR(created_at) = YEAR(CURRENT_DATE())`
  );

  const [[userCount]] = await pool.execute('SELECT COUNT(*) AS total FROM users WHERE role = "user"');

  const [[adminCount]] = await pool.execute(
    `SELECT
       COALESCE(SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END), 0) AS totalAdmins,
       COALESCE(SUM(CASE WHEN role = 'super_admin' THEN 1 ELSE 0 END), 0) AS totalSuperAdmins
     FROM users
     WHERE role IN ('admin', 'super_admin')`
  );

  return {
    totalLoansDisbursed: Number(disbursedRow.total),
    totalLoansDisbursedFormatted: `$${formatCurrency(disbursedRow.total)}`,
    activeClients: Number(disbursedRow.clients),
    pendingReviews: Number(pendingRow.total),
    highPriorityReviews: Number(pendingRow.highPriority || 0),
    monthlyRevenue: Number(revenueRow.total),
    monthlyRevenueFormatted: `$${formatCurrency(revenueRow.total)}`,
    totalUsers: Number(userCount.total),
    totalAdmins: Number(adminCount.totalAdmins),
    totalSuperAdmins: Number(adminCount.totalSuperAdmins),
    systemLoad: 85,
    systemStatus: 'Optimal',
    portfolioGrowth: 12.5,
    revenueSurplus: 8,
  };
}

async function getApplications({ search = '', page = 1, limit = 20 }) {
  const pagination = sanitizePagination(page, limit);
  const searchTerm = `%${search.trim()}%`;

  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total
     FROM loan_applications la
     INNER JOIN users u ON u.id = la.user_id
     WHERE la.status != 'draft'
       AND (
         u.first_name LIKE ? OR u.last_name LIKE ? OR u.email LIKE ?
         OR u.phone LIKE ? OR la.loan_purpose LIKE ?
       )`,
    [searchTerm, searchTerm, searchTerm, searchTerm, searchTerm]
  );

  const [rows] = await pool.execute(
    `SELECT la.*, u.first_name, u.last_name, u.email, u.username, u.phone
     FROM loan_applications la
     INNER JOIN users u ON u.id = la.user_id
     WHERE la.status != 'draft'
       AND (
         u.first_name LIKE ? OR u.last_name LIKE ? OR u.email LIKE ?
         OR u.phone LIKE ? OR la.loan_purpose LIKE ?
       )
     ORDER BY la.created_at DESC
     ${pagination.clause}`,
    [searchTerm, searchTerm, searchTerm, searchTerm, searchTerm]
  );

  return {
    applications: rows.map(formatApplication),
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total: Number(countRows[0].total),
      totalPages: Math.ceil(Number(countRows[0].total) / pagination.limit) || 1,
    },
  };
}

async function updateApplicationStatus(
  applicationId,
  status,
  reason = '',
  deductionDates = null,
  proofOfPaymentPath = null
) {
  const allowed = ['submitted', 'approved', 'rejected', 'active', 'closed'];

  if (!allowed.includes(status)) {
    const error = new Error('Invalid application status');
    error.status = 400;
    throw error;
  }

  const [existingRows] = await pool.execute(
    `SELECT id, user_id, status, repayment_term_months, deduction_dates, loan_amount,
            proof_of_payment_path
     FROM loan_applications
     WHERE id = ?`,
    [applicationId]
  );

  if (existingRows.length === 0) {
    const error = new Error('Application not found');
    error.status = 404;
    throw error;
  }

  const existingApplication = existingRows[0];
  const previousStatus = existingApplication.status;
  const trimmedReason = reason?.trim() || '';

  if (status === 'rejected' && !trimmedReason) {
    const error = new Error('Rejection reason is required');
    error.status = 400;
    throw error;
  }

  let storedDeductionDates = existingApplication.deduction_dates;
  let storedProofOfPaymentPath = existingApplication.proof_of_payment_path || null;

  if (status === 'approved') {
    if (!proofOfPaymentPath) {
      const error = new Error('Proof of payment image is required to approve this application');
      error.status = 400;
      throw error;
    }

    const validatedDates = validateDeductionDates(
      deductionDates,
      Number(existingApplication.repayment_term_months)
    );
    storedDeductionDates = JSON.stringify(validatedDates);
    storedProofOfPaymentPath = proofOfPaymentPath;
  } else if (status === 'rejected') {
    storedDeductionDates = null;
  }

  const decisionReason = status === 'rejected' ? trimmedReason : null;
  let reservedFromPool = false;

  if (status === 'approved' && previousStatus !== 'approved') {
    await reserveLoanAmount(existingApplication.loan_amount);
    reservedFromPool = true;
  }

  let result;

  try {
    [result] = await pool.execute(
      `UPDATE loan_applications
       SET status = ?,
           decision_reason = ?,
           deduction_dates = ?,
           proof_of_payment_path = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        status,
        decisionReason,
        storedDeductionDates,
        storedProofOfPaymentPath,
        applicationId,
      ]
    );
  } catch (error) {
    if (reservedFromPool) {
      await releaseLoanAmount(existingApplication.loan_amount);
    }
    throw error;
  }

  if (result.affectedRows === 0) {
    if (reservedFromPool) {
      await releaseLoanAmount(existingApplication.loan_amount);
    }
    const error = new Error('Application not found');
    error.status = 404;
    throw error;
  }

  const [rows] = await pool.execute(
    `SELECT la.*, u.first_name, u.last_name, u.email, u.username, u.phone
     FROM loan_applications la
     INNER JOIN users u ON u.id = la.user_id
     WHERE la.id = ?`,
    [applicationId]
  );

  if (['approved', 'rejected'].includes(status)) {
    await sendLoanDecisionSms(rows[0], status, trimmedReason);
  }

  if (status === 'approved' || status === 'active') {
    await generatePaymentSchedule(rows[0]);
  }

  if (status === 'closed') {
    await markLoanPaymentsClosed(applicationId);
  }

  return formatApplication(rows[0]);
}

async function getUsers({ search = '', page = 1, limit = 20 }) {
  const pagination = sanitizePagination(page, limit);
  const searchTerm = `%${search.trim()}%`;

  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total
     FROM users
     WHERE role = 'user'
       AND (first_name LIKE ? OR last_name LIKE ? OR email LIKE ? OR phone LIKE ?)`,
    [searchTerm, searchTerm, searchTerm, searchTerm]
  );

  const [rows] = await pool.execute(
    `SELECT id, phone, email, first_name, last_name, username, region, town,
            is_active, is_phone_verified, created_at
     FROM users
     WHERE role = 'user'
       AND (first_name LIKE ? OR last_name LIKE ? OR email LIKE ? OR phone LIKE ?)
     ORDER BY created_at DESC
     ${pagination.clause}`,
    [searchTerm, searchTerm, searchTerm, searchTerm]
  );

  return {
    users: rows.map((row) => ({
      id: row.id,
      name: `${row.first_name || ''} ${row.last_name || ''}`.trim() || row.username || row.phone,
      email: row.email,
      phone: row.phone,
      region: row.region,
      town: row.town,
      isActive: Boolean(row.is_active),
      isPhoneVerified: Boolean(row.is_phone_verified),
      createdAt: row.created_at,
    })),
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total: Number(countRows[0].total),
      totalPages: Math.ceil(Number(countRows[0].total) / pagination.limit) || 1,
    },
  };
}

async function updateUserStatus(userId, isActive) {
  const [result] = await pool.execute(
    `UPDATE users SET is_active = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND role = 'user'`,
    [isActive ? 1 : 0, userId]
  );

  if (result.affectedRows === 0) {
    const error = new Error('User not found');
    error.status = 404;
    throw error;
  }

  const [rows] = await pool.execute(
    'SELECT id, phone, email, first_name, last_name, is_active FROM users WHERE id = ?',
    [userId]
  );

  return {
    id: rows[0].id,
    name: `${rows[0].first_name || ''} ${rows[0].last_name || ''}`.trim(),
    email: rows[0].email,
    phone: rows[0].phone,
    isActive: Boolean(rows[0].is_active),
  };
}

async function getUserReview(userId) {
  const [userRows] = await pool.execute(
    `SELECT id, phone, email, first_name, last_name, username, region, town,
            is_active, is_phone_verified, created_at
     FROM users
     WHERE id = ? AND role = 'user'`,
    [userId]
  );

  if (userRows.length === 0) {
    const error = new Error('User not found');
    error.status = 404;
    throw error;
  }

  const user = userRows[0];
  const fullName =
    `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.username || user.phone;

  const [applicationRows] = await pool.execute(
    `SELECT id, loan_amount, total_repayable, monthly_payment, status, created_at, updated_at
     FROM loan_applications
     WHERE user_id = ?
     ORDER BY created_at DESC`,
    [userId]
  );

  const [issueCountRows] = await pool.execute(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status IN ('pending', 'in_progress') THEN 1 ELSE 0 END) AS open_count
     FROM reported_issues
     WHERE user_id = ?`,
    [userId]
  );

  const paymentStats = await getUserPaymentStats(userId);

  const totalApplications = applicationRows.filter((row) => row.status !== 'draft').length;
  const approvedApplications = applicationRows.filter((row) =>
    ['approved', 'active', 'closed'].includes(row.status)
  ).length;
  const rejectedApplications = applicationRows.filter((row) => row.status === 'rejected').length;
  const activeLoans = applicationRows.filter((row) =>
    ['approved', 'active'].includes(row.status)
  ).length;
  const closedLoans = applicationRows.filter((row) => row.status === 'closed').length;
  const totalBorrowed = applicationRows
    .filter((row) => ['approved', 'active', 'closed'].includes(row.status))
    .reduce((sum, row) => sum + Number(row.loan_amount), 0);
  const approvalRate =
    totalApplications > 0
      ? Math.round((approvedApplications / totalApplications) * 100)
      : 100;

  const stats = {
    totalApplications,
    approvedApplications,
    rejectedApplications,
    activeLoans,
    closedLoans,
    totalBorrowed,
    totalBorrowedFormatted: `N$ ${formatCurrency(totalBorrowed)}`,
    approvalRate,
    openIssues: Number(issueCountRows[0].open_count || 0),
    reportedIssues: Number(issueCountRows[0].total || 0),
    latePayments: paymentStats.latePayments,
    missedPayments: paymentStats.missedPayments,
    onTimePayments: paymentStats.onTimePayments,
    pendingPayments: paymentStats.pendingPayments,
    overdueAmount: paymentStats.overdueAmount,
    overdueAmountFormatted: paymentStats.overdueAmountFormatted,
  };

  const assessment = getDeactivationAssessment(stats);

  return {
    user: {
      id: user.id,
      name: fullName,
      email: user.email || '',
      phone: user.phone,
      region: user.region || '',
      town: user.town || '',
      isActive: Boolean(user.is_active),
      isPhoneVerified: Boolean(user.is_phone_verified),
      memberSince: user.created_at,
      initials: fullName
        .split(' ')
        .map((part) => part.charAt(0))
        .join('')
        .slice(0, 2)
        .toUpperCase(),
    },
    stats,
    assessment,
    nextDuePayment: paymentStats.nextDuePayment,
    paymentHistory: paymentStats.payments.slice(0, 12),
    recentApplications: applicationRows.slice(0, 5).map((row) => ({
      id: row.id,
      loanAmountFormatted: `N$ ${formatCurrency(row.loan_amount)}`,
      status: row.status,
      displayStatus:
        row.status === 'submitted'
          ? 'Pending Review'
          : row.status === 'rejected'
            ? 'Rejected'
            : row.status === 'active'
              ? 'Active'
              : row.status === 'closed'
                ? 'Completed'
                : row.status === 'approved'
                  ? 'Approved'
                  : row.status,
      submittedAt: row.created_at,
    })),
  };
}

async function updateAdminPhone(userId, phone) {
  const normalizedPhone = normalizePhone(phone);

  const [existingRows] = await pool.execute(
    'SELECT id FROM users WHERE phone = ? AND id != ? LIMIT 1',
    [normalizedPhone, userId]
  );

  if (existingRows.length > 0) {
    const error = new Error('Phone number is already in use');
    error.status = 409;
    throw error;
  }

  const [result] = await pool.execute(
    `UPDATE users
     SET phone = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND role IN ('admin', 'super_admin')`,
    [normalizedPhone, userId]
  );

  if (result.affectedRows === 0) {
    const error = new Error('Admin account not found');
    error.status = 404;
    throw error;
  }

  const [rows] = await pool.execute(
    `SELECT id, phone, email, first_name, last_name, role, is_active, created_at
     FROM users WHERE id = ?`,
    [userId]
  );

  const row = rows[0];

  return {
    id: row.id,
    phone: row.phone,
    email: row.email,
    firstName: row.first_name,
    lastName: row.last_name,
    role: row.role,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
  };
}

function formatIssue(row) {
  const firstName = row.first_name || '';
  const lastName = row.last_name || '';
  const fullName = `${firstName} ${lastName}`.trim() || row.username || row.phone || 'User';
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
    reporter: {
      id: row.user_id,
      name: fullName,
      email: row.email || '',
      phone: row.phone || '',
      initials: fullName
        .split(' ')
        .map((part) => part.charAt(0))
        .join('')
        .slice(0, 2)
        .toUpperCase(),
    },
  };
}

async function getIssues({ search = '', page = 1, limit = 20, status = '' }) {
  const pagination = sanitizePagination(page, limit);
  const searchTerm = `%${search.trim()}%`;
  const filters = [];
  const params = [searchTerm, searchTerm, searchTerm, searchTerm];

  if (status && ISSUE_STATUSES.includes(status)) {
    filters.push('ri.status = ?');
    params.push(status);
  }

  const whereClause = `
    WHERE (
      ri.issue_type LIKE ?
      OR ri.description LIKE ?
      OR u.first_name LIKE ?
      OR u.last_name LIKE ?
    )
    ${filters.length ? `AND ${filters.join(' AND ')}` : ''}
  `;

  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total
     FROM reported_issues ri
     JOIN users u ON u.id = ri.user_id
     ${whereClause}`,
    params
  );

  const [rows] = await pool.execute(
    `SELECT ri.*, u.first_name, u.last_name, u.username, u.email, u.phone
     FROM reported_issues ri
     JOIN users u ON u.id = ri.user_id
     ${whereClause}
     ORDER BY ri.created_at DESC
     ${pagination.clause}`,
    params
  );

  return {
    issues: rows.map(formatIssue),
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total: Number(countRows[0].total),
      totalPages: Math.ceil(Number(countRows[0].total) / pagination.limit) || 1,
    },
  };
}

async function updateIssue(issueId, { status, adminComment }) {
  const [existingRows] = await pool.execute(
    'SELECT id FROM reported_issues WHERE id = ?',
    [issueId]
  );

  if (existingRows.length === 0) {
    const error = new Error('Issue not found');
    error.status = 404;
    throw error;
  }

  await pool.execute(
    `UPDATE reported_issues
     SET status = ?, admin_comment = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [status, adminComment?.trim() || null, issueId]
  );

  const [rows] = await pool.execute(
    `SELECT ri.*, u.first_name, u.last_name, u.username, u.email, u.phone
     FROM reported_issues ri
     JOIN users u ON u.id = ri.user_id
     WHERE ri.id = ?`,
    [issueId]
  );

  return formatIssue(rows[0]);
}

const SUGGESTION_STATUSES = ['pending', 'reviewed', 'implemented'];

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
  const firstName = row.first_name || '';
  const lastName = row.last_name || '';
  const fullName = `${firstName} ${lastName}`.trim() || row.username || row.phone || 'User';

  return {
    id: row.id,
    suggestion: row.suggestion,
    status: row.status,
    displayStatus: getSuggestionDisplayStatus(row.status),
    adminComment: row.admin_comment || '',
    submittedAt: row.created_at,
    updatedAt: row.updated_at,
    submitter: {
      id: row.user_id,
      name: fullName,
      email: row.email || '',
      phone: row.phone || '',
      initials: fullName
        .split(' ')
        .map((part) => part.charAt(0))
        .join('')
        .slice(0, 2)
        .toUpperCase(),
    },
  };
}

async function getSuggestions({ search = '', page = 1, limit = 20, status = '' }) {
  const pagination = sanitizePagination(page, limit);
  const searchTerm = `%${search.trim()}%`;
  const filters = [];
  const params = [searchTerm, searchTerm, searchTerm, searchTerm];

  if (status && SUGGESTION_STATUSES.includes(status)) {
    filters.push('ss.status = ?');
    params.push(status);
  }

  const whereClause = `
    WHERE (
      ss.suggestion LIKE ?
      OR u.first_name LIKE ?
      OR u.last_name LIKE ?
      OR u.phone LIKE ?
    )
    ${filters.length ? `AND ${filters.join(' AND ')}` : ''}
  `;

  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total
     FROM system_suggestions ss
     JOIN users u ON u.id = ss.user_id
     ${whereClause}`,
    params
  );

  const [rows] = await pool.execute(
    `SELECT ss.*, u.first_name, u.last_name, u.username, u.email, u.phone
     FROM system_suggestions ss
     JOIN users u ON u.id = ss.user_id
     ${whereClause}
     ORDER BY ss.created_at DESC
     ${pagination.clause}`,
    params
  );

  return {
    suggestions: rows.map(formatSuggestion),
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total: Number(countRows[0].total),
      totalPages: Math.ceil(Number(countRows[0].total) / pagination.limit) || 1,
    },
  };
}

async function updateSuggestion(suggestionId, { status, adminComment }) {
  if (!SUGGESTION_STATUSES.includes(status)) {
    const error = new Error('Invalid suggestion status');
    error.status = 400;
    throw error;
  }

  const [existingRows] = await pool.execute(
    'SELECT id FROM system_suggestions WHERE id = ?',
    [suggestionId]
  );

  if (existingRows.length === 0) {
    const error = new Error('Suggestion not found');
    error.status = 404;
    throw error;
  }

  await pool.execute(
    `UPDATE system_suggestions
     SET status = ?, admin_comment = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [status, adminComment?.trim() || null, suggestionId]
  );

  const [rows] = await pool.execute(
    `SELECT ss.*, u.first_name, u.last_name, u.username, u.email, u.phone
     FROM system_suggestions ss
     JOIN users u ON u.id = ss.user_id
     WHERE ss.id = ?`,
    [suggestionId]
  );

  return formatSuggestion(rows[0]);
}

function slugifyFilename(value) {
  return String(value || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
}

function formatDateForExport(value) {
  if (!value) {
    return '';
  }

  return new Date(value).toISOString();
}

function getDocumentExportValue(documents, key) {
  const doc = documents[key];

  if (!doc) {
    return '';
  }

  const parts = [];

  if (doc.name) {
    parts.push(doc.name);
  }

  if (doc.path) {
    parts.push(doc.path);
  }

  return parts.join(' | ');
}

function buildApplicationExportRow(row) {
  const documents = parseStoredDocuments(row.application_documents);
  const firstName = row.first_name || '';
  const lastName = row.last_name || '';
  const fullName = `${firstName} ${lastName}`.trim() || row.username || 'Applicant';
  const email = row.email || `${row.phone}@instantpath.local`;

  return {
    'Application ID': row.id,
    'User ID': row.user_id,
    'Applicant Name': fullName,
    Email: email,
    Phone: row.phone || '',
    'Loan Amount': Number(row.loan_amount).toFixed(2),
    'Repayment Term (Months)': row.repayment_term_months,
    'Interest Amount': Number(row.interest_amount).toFixed(2),
    'NAMFISA Fee': Number(row.namfisa_fee).toFixed(2),
    'Total Repayable': Number(row.total_repayable).toFixed(2),
    'Monthly Payment': Number(row.monthly_payment).toFixed(2),
    Purpose: getLoanPurpose(row),
    Emergency: row.is_emergency ? 'Yes' : 'No',
    'Emergency Note': row.emergency_note || '',
    Status: row.status,
    'Display Status': getDisplayStatus(row.status),
    'Decision Reason': row.decision_reason || '',
    'Certified ID': getDocumentExportValue(documents, 'certifiedId'),
    'Bank Statement': getDocumentExportValue(documents, 'bankStatement'),
    Payslip: getDocumentExportValue(documents, 'payslip'),
    'Emergency Document': getDocumentExportValue(documents, 'emergencyDoc'),
    'Submitted At': formatDateForExport(row.created_at),
    'Updated At': formatDateForExport(row.updated_at),
  };
}

async function fetchApplicationsForExport({ search = '', userId, applicationId }) {
  const conditions = ["la.status != 'draft'"];
  const params = [];

  if (applicationId) {
    conditions.push('la.id = ?');
    params.push(applicationId);
  }

  if (userId) {
    conditions.push('la.user_id = ?');
    params.push(userId);
  }

  if (search.trim()) {
    const searchTerm = `%${search.trim()}%`;
    conditions.push(`(
      u.first_name LIKE ? OR u.last_name LIKE ? OR u.email LIKE ?
      OR u.phone LIKE ? OR la.loan_purpose LIKE ?
    )`);
    params.push(searchTerm, searchTerm, searchTerm, searchTerm, searchTerm);
  }

  const [rows] = await pool.execute(
    `SELECT la.*, u.first_name, u.last_name, u.email, u.username, u.phone
     FROM loan_applications la
     INNER JOIN users u ON u.id = la.user_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY la.created_at DESC`,
    params
  );

  return rows;
}

function buildExportFilename({ scope, userName, applicationId }) {
  const dateStamp = new Date().toISOString().slice(0, 10);

  if (applicationId) {
    return `loan-application-${applicationId}-${dateStamp}.xlsx`;
  }

  if (userName) {
    return `loan-applications-${slugifyFilename(userName)}-${dateStamp}.xlsx`;
  }

  return `loan-applications-all-${dateStamp}.xlsx`;
}

async function exportApplications({ search = '', userId, applicationId }) {
  const rows = await fetchApplicationsForExport({ search, userId, applicationId });

  if (rows.length === 0) {
    const error = new Error('No loan records found to export');
    error.status = 404;
    throw error;
  }

  const exportRows = rows.map(buildApplicationExportRow);
  const firstRow = rows[0];
  const userName =
    userId && firstRow
      ? `${firstRow.first_name || ''} ${firstRow.last_name || ''}`.trim() || firstRow.username
      : null;

  return {
    filename: buildExportFilename({
      scope: applicationId ? 'application' : userId ? 'user' : 'all',
      userName,
      applicationId,
    }),
    buffer: rowsToXlsxBuffer(exportRows),
    total: exportRows.length,
  };
}

module.exports = {
  getOverviewStats,
  getApplications,
  exportApplications,
  updateApplicationStatus,
  getUsers,
  updateUserStatus,
  getUserReview,
  updateAdminPhone,
  getIssues,
  updateIssue,
  getSuggestions,
  updateSuggestion,
};
