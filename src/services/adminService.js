const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { normalizePhone, sanitizePagination } = require('../utils/helpers');
const {
  formatDocumentsForReview,
  parseStoredDocuments,
  normalizeDocumentsInput,
  validateSubmittedDocuments,
} = require('../utils/loanDocuments');
const { rowsToXlsxBuffer } = require('../utils/xlsxExport');
const { sendLoanDecisionSms, sendLoanPaidOutSms } = require('./loanNotificationService');
const { deleteProofOfPaymentFile } = require('../utils/proofOfPayment');
const {
  ADDITIONAL_IMAGE_SLOTS,
  parseAdditionalImages,
  formatAdditionalImages,
  deleteAdditionalImageFile,
} = require('../utils/additionalImages');
const { getPayoutMethodLabel, PAYOUT_METHODS } = require('../utils/payoutMethods');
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
const {
  reserveLoanAmount,
  releaseLoanAmount,
} = require('./lendingPoolService');
const {
  getApplicantTier,
  getTierLabel,
  getPreApprovedLimit,
  getSalaryLoanPercent,
  getLoanTermMonths,
  calculateLoanSummary,
  MIN_LOAN_AMOUNT,
  MAX_LOAN_AMOUNT,
} = require('../utils/loanCalculations');
const dashboardService = require('./dashboardService');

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
  if (status === 'awaiting_acceptance') {
    return 'Awaiting Acceptance';
  }

  if (status === 'submitted') {
    return 'Pending Review';
  }

  if (status === 'approved') {
    return 'Approved';
  }

  if (status === 'active') {
    return 'Active';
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
  if (status === 'awaiting_acceptance' || status === 'submitted') {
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

// Read-only context for the admin affordability calculator. Nothing from the
// calculator itself is stored; these figures come from existing records.
async function getAffordabilityContexts(userIds) {
  const ids = [...new Set(userIds)];
  const contexts = new Map();

  if (ids.length === 0) {
    return contexts;
  }

  const [rows] = await pool.execute(
    `SELECT user_id,
            SUM(status = 'paid') AS paid_count,
            SUM(status = 'late') AS late_count,
            SUM(status = 'missed') AS missed_count
     FROM loan_payments
     WHERE user_id IN (${ids.map(() => '?').join(', ')})
     GROUP BY user_id`,
    ids
  );

  rows.forEach((row) => {
    contexts.set(row.user_id, {
      paidRepaymentCount: Number(row.paid_count) || 0,
      latePaymentCount: Number(row.late_count) || 0,
      missedPaymentCount: Number(row.missed_count) || 0,
    });
  });

  return contexts;
}

function formatAffordabilityContext(counts = {}) {
  const paidRepaymentCount = counts.paidRepaymentCount || 0;
  const applicantTier = getApplicantTier(paidRepaymentCount);

  return {
    paidRepaymentCount,
    latePaymentCount: counts.latePaymentCount || 0,
    missedPaymentCount: counts.missedPaymentCount || 0,
    applicantTier,
    applicantTierLabel: getTierLabel(applicantTier),
    tierMaxLoanAmount: getPreApprovedLimit(paidRepaymentCount),
    salaryLoanPercent: getSalaryLoanPercent(applicantTier),
  };
}

function formatApplication(row, affordabilityCounts) {
  const firstName = row.first_name || '';
  const lastName = row.last_name || '';
  const fullName = `${firstName} ${lastName}`.trim() || row.username || 'Applicant';

  return {
    id: row.id,
    applicant: {
      id: row.user_id,
      name: fullName,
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
    interestAmount: Number(row.interest_amount),
    namfisaFee: Number(row.namfisa_fee),
    totalRepayable: Number(row.total_repayable),
    monthlyPayment: Number(row.monthly_payment),
    interestAmountFormatted: `N$ ${formatCurrency(row.interest_amount)}`,
    namfisaFeeFormatted: `N$ ${formatCurrency(row.namfisa_fee)}`,
    totalRepayableFormatted: `N$ ${formatCurrency(row.total_repayable)}`,
    monthlyPaymentFormatted: `N$ ${formatCurrency(row.monthly_payment)}`,
    affordability: formatAffordabilityContext(affordabilityCounts),
    purpose: getLoanPurpose(row),
    payoutMethodLabel: getPayoutMethodLabel(row.payout_method),
    submissionDate: row.created_at,
    status: row.status,
    displayStatus: getDisplayStatus(row.status),
    actionLabel: getActionLabel(row.status),
    isEmergency: Boolean(row.is_emergency),
    createdByAdmin: Boolean(row.created_by_admin),
    emergencyNote: row.emergency_note || '',
    decisionReason: row.decision_reason || '',
    deductionDates: formatDeductionDatesForResponse(row.deduction_dates),
    proofOfPaymentPath: row.proof_of_payment_path || '',
    proofOfPaymentUrl: row.proof_of_payment_path || null,
    additionalImages: formatAdditionalImages(row.additional_images),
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

  const affordabilityContexts = await getAffordabilityContexts(rows.map((row) => row.user_id));

  return {
    applications: rows.map((row) =>
      formatApplication(row, affordabilityContexts.get(row.user_id))
    ),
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

  if (previousStatus === 'awaiting_acceptance' && status !== 'rejected') {
    const error = new Error('The client must accept this loan before it can be reviewed');
    error.status = 409;
    throw error;
  }

  if (status === 'rejected' && !trimmedReason) {
    const error = new Error('Rejection reason is required');
    error.status = 400;
    throw error;
  }

  let storedDeductionDates = existingApplication.deduction_dates;
  let storedProofOfPaymentPath = existingApplication.proof_of_payment_path || null;

  if (status === 'approved') {
    const validatedDates = validateDeductionDates(
      deductionDates,
      Number(existingApplication.repayment_term_months)
    );
    storedDeductionDates = JSON.stringify(validatedDates);
    // Proof of payment is optional here; it can be attached at any time after approval.
    storedProofOfPaymentPath = proofOfPaymentPath || storedProofOfPaymentPath;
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

  // Admin-created loans wait for the client. No SMS is sent until that loan
  // has been accepted and then approved or rejected in the normal review.
  if (['approved', 'rejected'].includes(status) && previousStatus !== 'awaiting_acceptance') {
    await sendLoanDecisionSms(rows[0], status, trimmedReason);
  }

  if (status === 'approved' || status === 'active') {
    await generatePaymentSchedule(rows[0]);
  }

  if (status === 'closed') {
    await markLoanPaymentsClosed(applicationId);
  }

  const affordabilityContexts = await getAffordabilityContexts([rows[0].user_id]);

  return formatApplication(rows[0], affordabilityContexts.get(rows[0].user_id));
}

async function attachProofOfPayment(applicationId, proofOfPaymentPath) {
  let previousPath;

  try {
    const [existingRows] = await pool.execute(
      'SELECT status, proof_of_payment_path FROM loan_applications WHERE id = ?',
      [applicationId]
    );

    if (existingRows.length === 0) {
      const error = new Error('Application not found');
      error.status = 404;
      throw error;
    }

    if (!['approved', 'active', 'closed'].includes(existingRows[0].status)) {
      const error = new Error('Approve the application before attaching proof of payment');
      error.status = 409;
      throw error;
    }

    previousPath = existingRows[0].proof_of_payment_path || null;

    // Proof of payment means the loan was paid out, so an approved loan becomes active.
    // updated_at records when the status last changed. It must be set before status,
    // because MySQL applies these assignments from left to right.
    await pool.execute(
      `UPDATE loan_applications
       SET proof_of_payment_path = ?,
           updated_at = CASE WHEN status = 'approved' THEN CURRENT_TIMESTAMP ELSE updated_at END,
           status = CASE WHEN status = 'approved' THEN 'active' ELSE status END
       WHERE id = ?`,
      [proofOfPaymentPath, applicationId]
    );
  } catch (error) {
    deleteProofOfPaymentFile(proofOfPaymentPath);
    throw error;
  }

  if (previousPath && previousPath !== proofOfPaymentPath) {
    deleteProofOfPaymentFile(previousPath);
  }

  const [rows] = await pool.execute(
    `SELECT la.*, u.first_name, u.last_name, u.email, u.username, u.phone
     FROM loan_applications la
     INNER JOIN users u ON u.id = la.user_id
     WHERE la.id = ?`,
    [applicationId]
  );

  // Correcting an existing proof should not tell the applicant they were paid again.
  if (!previousPath) {
    await sendLoanPaidOutSms(rows[0]);
  }

  return {
    application: formatApplication(
      rows[0],
      (await getAffordabilityContexts([rows[0].user_id])).get(rows[0].user_id)
    ),
    isReplacement: Boolean(previousPath),
  };
}

async function attachAdditionalImage(applicationId, slot, uploadedImage) {
  const imageSlot = Number(slot);

  if (!ADDITIONAL_IMAGE_SLOTS.includes(imageSlot)) {
    const error = new Error('Choose additional image 1, 2, 3, or 4');
    error.status = 400;
    throw error;
  }

  if (!uploadedImage?.path) {
    const error = new Error('Choose an image to attach');
    error.status = 400;
    throw error;
  }

  const [existingRows] = await pool.execute(
    'SELECT id, user_id, additional_images FROM loan_applications WHERE id = ? LIMIT 1',
    [applicationId]
  );

  if (existingRows.length === 0) {
    deleteAdditionalImageFile(uploadedImage.path);
    const error = new Error('Application not found');
    error.status = 404;
    throw error;
  }

  const currentImages = parseAdditionalImages(existingRows[0].additional_images);
  const previousImage = currentImages.find((image) => image.slot === imageSlot);
  const nextImages = [
    ...currentImages.filter((image) => image.slot !== imageSlot),
    {
      slot: imageSlot,
      name: uploadedImage.name || `Additional image ${imageSlot}`,
      path: uploadedImage.path,
    },
  ].sort((left, right) => left.slot - right.slot);

  try {
    await pool.execute(
      `UPDATE loan_applications
       SET additional_images = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [JSON.stringify(nextImages), applicationId]
    );
  } catch (error) {
    deleteAdditionalImageFile(uploadedImage.path);
    throw error;
  }

  if (previousImage?.path && previousImage.path !== uploadedImage.path) {
    deleteAdditionalImageFile(previousImage.path);
  }

  const [rows] = await pool.execute(
    `SELECT la.*, u.first_name, u.last_name, u.email, u.username, u.phone
     FROM loan_applications la
     INNER JOIN users u ON u.id = la.user_id
     WHERE la.id = ?`,
    [applicationId]
  );

  return formatApplication(
    rows[0],
    (await getAffordabilityContexts([rows[0].user_id])).get(rows[0].user_id)
  );
}

const CLIENT_PASSWORD_SALT_ROUNDS = 12;

// Creates a customer account on the customer's behalf, for example when they
// register at the office. The phone is treated as verified because the admin
// confirmed it in person.
async function createClient({ phone, password, firstName, lastName, age, region, town }) {
  const normalizedPhone = normalizePhone(phone);

  const [existingRows] = await pool.execute(
    'SELECT id FROM users WHERE phone = ? LIMIT 1',
    [normalizedPhone]
  );

  if (existingRows.length > 0) {
    const error = new Error('An account with this phone number already exists');
    error.status = 409;
    throw error;
  }

  const passwordHash = await bcrypt.hash(password, CLIENT_PASSWORD_SALT_ROUNDS);

  const [result] = await pool.execute(
    `INSERT INTO users (
      phone, verified_phone_number, password_hash, first_name, last_name,
      age, region, town, is_phone_verified, is_active, role
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 'user')`,
    [
      normalizedPhone,
      normalizedPhone,
      passwordHash,
      firstName.trim(),
      lastName.trim(),
      Number(age),
      region.trim(),
      town.trim(),
    ]
  );

  return {
    id: result.insertId,
    name: `${firstName.trim()} ${lastName.trim()}`,
    phone: normalizedPhone,
    region: region.trim(),
    town: town.trim(),
    isActive: true,
    isLoanBlocked: false,
    loanBlockReason: '',
    isPhoneVerified: true,
  };
}

async function createLoanForUser({
  userId,
  loanAmount,
  monthlySalary,
  payoutMethod,
  documents,
  firstDeductionDate,
}) {
  const amount = Number(loanAmount);
  const salary = Number(monthlySalary);
  const normalizedDocuments = normalizeDocumentsInput(documents);

  validateSubmittedDocuments(normalizedDocuments);

  if (!Number.isInteger(Number(userId)) || Number(userId) <= 0) {
    const error = new Error('Choose a client for this loan');
    error.status = 400;
    throw error;
  }

  if (!Number.isFinite(amount) || amount < MIN_LOAN_AMOUNT || amount > MAX_LOAN_AMOUNT) {
    const error = new Error(
      `Loan amount must be between N$${MIN_LOAN_AMOUNT} and N$${MAX_LOAN_AMOUNT.toLocaleString('en-NA')}`
    );
    error.status = 400;
    throw error;
  }

  if (!Number.isFinite(salary) || salary <= 0) {
    const error = new Error('Monthly salary is required and must be greater than 0');
    error.status = 400;
    throw error;
  }

  if (!PAYOUT_METHODS.includes(payoutMethod)) {
    const error = new Error('Choose Account Transfer or EFT to receive the funds');
    error.status = 400;
    throw error;
  }

  const [userRows] = await pool.execute(
    `SELECT id, first_name, last_name, phone
     FROM users
     WHERE id = ? AND role = 'user'
     LIMIT 1`,
    [userId]
  );

  if (userRows.length === 0) {
    const error = new Error('Client not found');
    error.status = 404;
    throw error;
  }

  await dashboardService.assertUserCanApply(userId);

  const pricing = await dashboardService.buildLoanPricing(userId);
  await dashboardService.assertLoanAmountAllowed(
    amount,
    pricing.preApprovedLimit,
    salary,
    pricing.applicantTier
  );

  const repaymentTermMonths = getLoanTermMonths(amount);
  const summary = calculateLoanSummary(amount, repaymentTermMonths, {
    interestRate: pricing.interestRate,
    namfisaFeeRate: pricing.namfisaFeeRate,
  });
  const deductionDates = validateDeductionDates([firstDeductionDate], repaymentTermMonths);

  const [result] = await pool.execute(
    `INSERT INTO loan_applications (
      user_id, loan_amount, repayment_term_months,
      interest_amount, namfisa_fee, total_repayable, monthly_payment,
      is_emergency, emergency_note, loan_purpose, payout_method, application_documents,
      created_by_admin, deduction_dates, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?, 1, ?, 'awaiting_acceptance')`,
    [
      userId,
      amount,
      repaymentTermMonths,
      summary.interest,
      summary.namfisaFee,
      summary.totalRepayable,
      summary.monthly,
      'Personal Loan',
      payoutMethod,
      JSON.stringify(normalizedDocuments),
      JSON.stringify(deductionDates),
    ]
  );

  const [rows] = await pool.execute(
    `SELECT la.*, u.first_name, u.last_name, u.email, u.username, u.phone
     FROM loan_applications la
     INNER JOIN users u ON u.id = la.user_id
     WHERE la.id = ?`,
    [result.insertId]
  );

  const affordabilityContexts = await getAffordabilityContexts([rows[0].user_id]);

  return formatApplication(rows[0], affordabilityContexts.get(rows[0].user_id));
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
            is_active, is_loan_blocked, loan_block_reason, is_phone_verified, created_at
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
      isLoanBlocked: Boolean(row.is_loan_blocked),
      loanBlockReason: row.loan_block_reason || '',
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

async function updateUserLoanBlock(userId, { isLoanBlocked, reason = '' }) {
  const trimmedReason = isLoanBlocked ? String(reason || '').trim().slice(0, 500) || null : null;

  const [result] = await pool.execute(
    `UPDATE users
     SET is_loan_blocked = ?,
         loan_block_reason = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND role = 'user'`,
    [isLoanBlocked ? 1 : 0, trimmedReason, userId]
  );

  if (result.affectedRows === 0) {
    const error = new Error('User not found');
    error.status = 404;
    throw error;
  }

  const [rows] = await pool.execute(
    'SELECT id, phone, first_name, last_name, is_active, is_loan_blocked, loan_block_reason FROM users WHERE id = ?',
    [userId]
  );

  return {
    id: rows[0].id,
    name: `${rows[0].first_name || ''} ${rows[0].last_name || ''}`.trim(),
    phone: rows[0].phone,
    isActive: Boolean(rows[0].is_active),
    isLoanBlocked: Boolean(rows[0].is_loan_blocked),
    loanBlockReason: rows[0].loan_block_reason || '',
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

  return {
    'Application ID': row.id,
    'User ID': row.user_id,
    'Applicant Name': fullName,
    Phone: row.phone || '',
    'Loan Amount': Number(row.loan_amount).toFixed(2),
    'Repayment Term (Months)': row.repayment_term_months,
    'Interest Amount': Number(row.interest_amount).toFixed(2),
    'NAMFISA Fee': Number(row.namfisa_fee).toFixed(2),
    'Total Repayable': Number(row.total_repayable).toFixed(2),
    'Monthly Payment': Number(row.monthly_payment).toFixed(2),
    Purpose: getLoanPurpose(row),
    'Payout Method': getPayoutMethodLabel(row.payout_method),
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

async function getLoanProfitSummary({ month } = {}) {
  const isValidMonth = typeof month === 'string' && /^\d{4}-\d{2}$/.test(month);
  const selectedMonth =
    month === 'all'
      ? 'all'
      : isValidMonth
        ? month
        : new Date().toISOString().slice(0, 7);

  const loanWhere =
    selectedMonth === 'all'
      ? "WHERE la.status IN ('approved', 'active', 'closed')"
      : "WHERE la.status IN ('approved', 'active', 'closed') AND DATE_FORMAT(la.created_at, '%Y-%m') = ?";
  const loanParams = selectedMonth === 'all' ? [] : [selectedMonth];

  const [loanRows] = await pool.execute(
    `SELECT la.id, la.user_id, la.loan_amount, la.interest_amount, la.namfisa_fee,
            la.total_repayable, la.repayment_term_months, la.status, la.created_at,
            u.first_name, u.last_name, u.username, u.phone, u.region, u.town, u.age
     FROM loan_applications la
     INNER JOIN users u ON u.id = la.user_id
     ${loanWhere}
     ORDER BY la.created_at DESC`,
    loanParams
  );

  const paymentWhere =
    selectedMonth === 'all'
      ? "WHERE status = 'paid'"
      : "WHERE status = 'paid' AND DATE_FORMAT(COALESCE(paid_at, updated_at, created_at), '%Y-%m') = ?";
  const paymentParams = selectedMonth === 'all' ? [] : [selectedMonth];

  const [paymentRows] = await pool.execute(
    `SELECT COALESCE(SUM(amount), 0) AS total_collected
     FROM loan_payments
     ${paymentWhere}`,
    paymentParams
  );

  const statusBuckets = {
    approved: { status: 'approved', label: 'Approved', count: 0, totalDisbursed: 0, totalInterestProfit: 0, totalNamfisaFees: 0, totalRepayable: 0 },
    active: { status: 'active', label: 'Active', count: 0, totalDisbursed: 0, totalInterestProfit: 0, totalNamfisaFees: 0, totalRepayable: 0 },
    closed: { status: 'closed', label: 'Closed', count: 0, totalDisbursed: 0, totalInterestProfit: 0, totalNamfisaFees: 0, totalRepayable: 0 },
  };

  const regionMap = new Map();
  const ageGroupOrder = ['18-25', '26-35', '36-45', '46-55', '56+', 'Unknown'];
  const ageGroupMap = new Map(
    ageGroupOrder.map((label) => [
      label,
      { ageGroup: label, count: 0, totalDisbursed: 0, totalInterestProfit: 0, totalRepayable: 0 },
    ])
  );

  const getAgeGroup = (age) => {
    const num = Number(age);
    if (!Number.isFinite(num) || num <= 0) return 'Unknown';
    if (num <= 25) return '18-25';
    if (num <= 35) return '26-35';
    if (num <= 45) return '36-45';
    if (num <= 55) return '46-55';
    return '56+';
  };

  let totalDisbursed = 0;
  let totalInterestProfit = 0;
  let totalNamfisaFees = 0;
  let totalRepayable = 0;
  let realizedProfit = 0;
  let projectedProfit = 0;

  const loans = loanRows.map((row) => {
    const loanAmount = Number(row.loan_amount) || 0;
    const interestAmount = Number(row.interest_amount) || 0;
    const namfisaFee = Number(row.namfisa_fee) || 0;
    const repayable = Number(row.total_repayable) || 0;
    const fullName =
      `${row.first_name || ''} ${row.last_name || ''}`.trim() || row.username || 'Applicant';

    totalDisbursed += loanAmount;
    totalInterestProfit += interestAmount;
    totalNamfisaFees += namfisaFee;
    totalRepayable += repayable;

    if (row.status === 'closed') {
      realizedProfit += interestAmount;
    } else {
      projectedProfit += interestAmount;
    }

    if (statusBuckets[row.status]) {
      statusBuckets[row.status].count += 1;
      statusBuckets[row.status].totalDisbursed += loanAmount;
      statusBuckets[row.status].totalInterestProfit += interestAmount;
      statusBuckets[row.status].totalNamfisaFees += namfisaFee;
      statusBuckets[row.status].totalRepayable += repayable;
    }

    const regionKey = (row.region || '').trim() || 'Unknown';
    if (!regionMap.has(regionKey)) {
      regionMap.set(regionKey, {
        region: regionKey,
        count: 0,
        totalDisbursed: 0,
        totalInterestProfit: 0,
        totalRepayable: 0,
      });
    }
    const regionBucket = regionMap.get(regionKey);
    regionBucket.count += 1;
    regionBucket.totalDisbursed += loanAmount;
    regionBucket.totalInterestProfit += interestAmount;
    regionBucket.totalRepayable += repayable;

    const ageKey = getAgeGroup(row.age);
    const ageBucket = ageGroupMap.get(ageKey);
    ageBucket.count += 1;
    ageBucket.totalDisbursed += loanAmount;
    ageBucket.totalInterestProfit += interestAmount;
    ageBucket.totalRepayable += repayable;

    return {
      id: row.id,
      applicantName: fullName,
      phone: row.phone || '',
      loanAmount,
      interestAmount,
      namfisaFee,
      totalRepayable: repayable,
      termMonths: Number(row.repayment_term_months) || 1,
      status: row.status,
      displayStatus: getDisplayStatus(row.status),
      createdAt: row.created_at,
    };
  });

  const round2 = (value) => Math.round(Number(value) * 100) / 100;
  const totalCollected = round2(paymentRows[0]?.total_collected || 0);
  const profitMarginPercent =
    totalDisbursed > 0 ? round2((totalInterestProfit / totalDisbursed) * 100) : 0;

  return {
    selectedMonth,
    summary: {
      totalLoans: loans.length,
      totalDisbursed: round2(totalDisbursed),
      totalInterestProfit: round2(totalInterestProfit),
      totalNamfisaFees: round2(totalNamfisaFees),
      totalRepayable: round2(totalRepayable),
      totalCollected,
      realizedProfit: round2(realizedProfit),
      projectedProfit: round2(projectedProfit),
      profitMarginPercent,
    },
    byStatus: Object.values(statusBuckets).map((bucket) => ({
      ...bucket,
      totalDisbursed: round2(bucket.totalDisbursed),
      totalInterestProfit: round2(bucket.totalInterestProfit),
      totalNamfisaFees: round2(bucket.totalNamfisaFees),
      totalRepayable: round2(bucket.totalRepayable),
    })),
    byRegion: Array.from(regionMap.values())
      .map((bucket) => ({
        ...bucket,
        totalDisbursed: round2(bucket.totalDisbursed),
        totalInterestProfit: round2(bucket.totalInterestProfit),
        totalRepayable: round2(bucket.totalRepayable),
      }))
      .sort((a, b) => b.totalInterestProfit - a.totalInterestProfit),
    byAgeGroup: Array.from(ageGroupMap.values())
      .filter((bucket) => bucket.count > 0)
      .map((bucket) => ({
        ...bucket,
        totalDisbursed: round2(bucket.totalDisbursed),
        totalInterestProfit: round2(bucket.totalInterestProfit),
        totalRepayable: round2(bucket.totalRepayable),
      })),
    loans,
  };
}

async function exportUsers({ search = '' } = {}) {
  const searchTerm = `%${search.trim()}%`;

  const [rows] = await pool.execute(
    `SELECT id, phone, first_name, last_name, username, age, region, town,
            is_active, is_loan_blocked, loan_block_reason, is_phone_verified, created_at
     FROM users
     WHERE role = 'user'
       AND (first_name LIKE ? OR last_name LIKE ? OR phone LIKE ?)
     ORDER BY created_at DESC`,
    [searchTerm, searchTerm, searchTerm]
  );

  const exportRows = rows.map((row) => ({
    'User ID': row.id,
    'Full Name': `${row.first_name || ''} ${row.last_name || ''}`.trim() || row.username || row.phone,
    Phone: row.phone || '',
    Age: row.age || '',
    Region: row.region || '',
    Town: row.town || '',
    'Account Status': row.is_active ? 'Active' : 'Inactive',
    'Loan Access': row.is_loan_blocked ? 'Blocked' : 'Allowed',
    'Loan Block Reason': row.loan_block_reason || '',
    'Phone Verified': row.is_phone_verified ? 'Yes' : 'No',
    'Created At': row.created_at ? new Date(row.created_at).toISOString() : '',
  }));

  const dateStamp = new Date().toISOString().slice(0, 10);

  return {
    filename: `instant-path-users-${dateStamp}.xlsx`,
    buffer: rowsToXlsxBuffer(exportRows),
    total: exportRows.length,
  };
}

module.exports = {
  getOverviewStats,
  getLoanProfitSummary,
  getApplications,
  exportApplications,
  updateApplicationStatus,
  attachProofOfPayment,
  attachAdditionalImage,
  createClient,
  createLoanForUser,
  getUsers,
  exportUsers,
  updateUserStatus,
  updateUserLoanBlock,
  getUserReview,
  updateAdminPhone,
  getIssues,
  updateIssue,
  getSuggestions,
  updateSuggestion,
};
