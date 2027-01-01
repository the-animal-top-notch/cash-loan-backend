const adminService = require('../services/adminService');
const lendingPoolService = require('../services/lendingPoolService');
const loanFeeSettingsService = require('../services/loanFeeSettingsService');
const maintenanceSettingsService = require('../services/maintenanceSettingsService');
const adminManagementService = require('../services/adminManagementService');
const adminActivityService = require('../services/adminActivityService');
const authService = require('../services/authService');
const { getUploadedProofOfPaymentPath } = require('../middleware/proofOfPaymentUpload');
const { getUploadedAdditionalImage } = require('../middleware/additionalImageUpload');
const { relocateUploadedLoanDocuments } = require('../middleware/loanUpload');
const { buildDocumentsFromFiles, deleteStoredDocuments } = require('../utils/loanDocuments');

async function getOverview(req, res) {
  const stats = await adminService.getOverviewStats();

  res.json({
    success: true,
    data: stats,
  });
}

async function getProfitSummary(req, res) {
  const month = typeof req.query.month === 'string' ? req.query.month.trim() : '';
  const data = await adminService.getLoanProfitSummary({ month });

  res.json({
    success: true,
    data,
  });
}

async function getApplications(req, res) {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 20;
  const search = req.query.search || '';

  const data = await adminService.getApplications({ search, page, limit });

  res.json({
    success: true,
    data,
  });
}

async function exportApplications(req, res) {
  const search = req.query.search || '';
  const userId = req.query.userId ? parseInt(req.query.userId, 10) : undefined;

  const data = await adminService.exportApplications({ search, userId });

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${data.filename}"`);
  res.send(data.buffer);
}

async function exportApplicationById(req, res) {
  const applicationId = parseInt(req.params.id, 10);

  const data = await adminService.exportApplications({ applicationId });

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${data.filename}"`);
  res.send(data.buffer);
}

async function createLoan(req, res) {
  const userId = Number(req.body.userId);
  relocateUploadedLoanDocuments(req.files, userId);
  const documents = buildDocumentsFromFiles(req.files);

  let application;
  try {
    application = await adminService.createLoanForUser({
      userId,
      loanAmount: req.body.loanAmount,
      monthlySalary: req.body.monthlySalary,
      payoutMethod: req.body.payoutMethod,
      documents,
      firstDeductionDate: req.body.firstDeductionDate,
    });
  } catch (error) {
    deleteStoredDocuments(documents);
    throw error;
  }

  res.status(201).json({
    success: true,
    message: 'Loan created. The client must accept it. No SMS was sent.',
    data: application,
  });
}

async function updateApplicationStatus(req, res) {
  const uploadedProof = getUploadedProofOfPaymentPath(req.file);

  const application = await adminService.updateApplicationStatus(
    req.params.id,
    req.body.status,
    req.body.reason,
    req.body.deductionDates,
    uploadedProof?.path || null
  );

  res.json({
    success: true,
    message: 'Application status updated',
    data: application,
  });
}

async function attachProofOfPayment(req, res) {
  const uploadedProof = getUploadedProofOfPaymentPath(req.file);
  const { application, isReplacement } = await adminService.attachProofOfPayment(
    req.params.id,
    uploadedProof.path
  );

  res.json({
    success: true,
    message: isReplacement
      ? 'Proof of payment replaced'
      : 'Proof of payment saved and SMS sent to the applicant',
    data: application,
  });
}

async function attachAdditionalImage(req, res) {
  const uploadedImage = getUploadedAdditionalImage(req.file);
  const application = await adminService.attachAdditionalImage(
    req.params.id,
    req.params.slot,
    uploadedImage
  );

  res.json({
    success: true,
    message: 'Additional image saved',
    data: application,
  });
}

async function createClient(req, res) {
  const client = await adminService.createClient(req.body);

  res.status(201).json({
    success: true,
    message: 'Client account created',
    data: client,
  });
}

async function getUsers(req, res) {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 20;
  const search = req.query.search || '';

  const data = await adminService.getUsers({ search, page, limit });

  res.json({
    success: true,
    data,
  });
}

async function exportUsers(req, res) {
  const search = req.query.search || '';
  const data = await adminService.exportUsers({ search });

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${data.filename}"`);
  res.send(data.buffer);
}

async function updateUserStatus(req, res) {
  const user = await adminService.updateUserStatus(req.params.id, req.body.isActive);

  res.json({
    success: true,
    message: 'User status updated',
    data: user,
  });
}

async function updateUserLoanBlock(req, res) {
  const user = await adminService.updateUserLoanBlock(req.params.id, {
    isLoanBlocked: req.body.isLoanBlocked,
    reason: req.body.reason,
  });

  res.json({
    success: true,
    message: user.isLoanBlocked
      ? 'User blocked from applying for loans'
      : 'User unblocked from applying for loans',
    data: user,
  });
}

async function getUserReview(req, res) {
  const review = await adminService.getUserReview(req.params.id);

  res.json({
    success: true,
    data: review,
  });
}

async function getLendingPool(req, res) {
  const summary = await lendingPoolService.getLendingPoolSummary();

  res.json({
    success: true,
    data: summary,
  });
}

async function updateLendingPool(req, res) {
  const summary = await lendingPoolService.updateAvailableToLoan(req.body.availableToLoan);

  res.json({
    success: true,
    message: 'Available to loan updated successfully',
    data: summary,
  });
}

async function getSiteMaintenance(req, res) {
  const settings = await maintenanceSettingsService.getSiteMaintenance();

  res.json({
    success: true,
    data: settings,
  });
}

async function updateSiteMaintenance(req, res) {
  const settings = await maintenanceSettingsService.updateSiteMaintenance(req.body.maintenanceMode);

  res.json({
    success: true,
    message: settings.maintenanceMode
      ? maintenanceSettingsService.MAINTENANCE_MESSAGE
      : 'Client registration, password reset, and loan applications are open.',
    data: settings,
  });
}

async function getLoanFees(req, res) {
  const settings = await loanFeeSettingsService.getLoanFeeSettings();

  res.json({
    success: true,
    data: settings,
  });
}

async function updateLoanFees(req, res) {
  const settings = await loanFeeSettingsService.updateNamfisaFeePercent(req.body.namfisaFeePercent);

  res.json({
    success: true,
    message: 'NAMFISA fee updated successfully',
    data: settings,
  });
}

async function getAdmins(req, res) {
  const [admins, stats] = await Promise.all([
    adminManagementService.listAdmins(),
    adminManagementService.getAdminStats(),
  ]);

  res.json({
    success: true,
    data: { admins, stats },
  });
}

async function createAdmin(req, res) {
  const admin = await adminManagementService.createAdmin(req.body);

  res.status(201).json({
    success: true,
    message: 'Admin account created and login details emailed successfully',
    data: admin,
  });
}

async function updateAdmin(req, res) {
  const admin = await adminManagementService.updateAdmin(
    req.params.id,
    req.body,
    req.user.userId
  );

  res.json({
    success: true,
    message: 'Admin account updated successfully',
    data: admin,
  });
}

async function deleteAdmin(req, res) {
  const result = await adminManagementService.deleteAdmin(
    req.params.id,
    req.user.userId
  );

  res.json({
    success: true,
    message: result.message,
  });
}

async function changePassword(req, res) {
  const result = await authService.changeAdminPassword(req.user.userId, req.body);

  res.json({
    success: true,
    message: result.message,
  });
}

async function updatePhone(req, res) {
  const profile = await adminService.updateAdminPhone(req.user.userId, req.body.phone);

  res.json({
    success: true,
    message: 'Phone number updated successfully',
    data: profile,
  });
}

async function getActivityStats(req, res) {
  const stats = await adminActivityService.getActivityStats();

  res.json({
    success: true,
    data: stats,
  });
}

async function getIssues(req, res) {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 20;
  const search = req.query.search || '';
  const status = req.query.status || '';

  const data = await adminService.getIssues({ search, page, limit, status });

  res.json({
    success: true,
    data,
  });
}

async function updateIssue(req, res) {
  const issue = await adminService.updateIssue(req.params.id, req.body);

  res.json({
    success: true,
    message: 'Issue updated successfully',
    data: issue,
  });
}

async function getSuggestions(req, res) {
  const page = parseInt(req.query.page, 10) || 1;
  const limit = parseInt(req.query.limit, 10) || 20;
  const search = req.query.search || '';
  const status = req.query.status || '';

  const data = await adminService.getSuggestions({ search, page, limit, status });

  res.json({
    success: true,
    data,
  });
}

async function updateSuggestion(req, res) {
  const suggestion = await adminService.updateSuggestion(req.params.id, req.body);

  res.json({
    success: true,
    message: 'Suggestion updated successfully',
    data: suggestion,
  });
}

async function getApplicationPayments(req, res) {
  const { getLoanPayments } = require('../utils/loanPayments');
  const { payments, summary } = await getLoanPayments(req.params.id);

  res.json({
    success: true,
    data: { payments, summary },
  });
}

async function markPaymentReceived(req, res) {
  const { markPaymentReceived: markReceived } = require('../utils/loanPayments');
  const result = await markReceived(req.params.id);

  res.json({
    success: true,
    message: result.message,
    data: result,
  });
}

module.exports = {
  getOverview,
  getProfitSummary,
  getApplications,
  createLoan,
  exportApplications,
  exportApplicationById,
  updateApplicationStatus,
  attachProofOfPayment,
  attachAdditionalImage,
  createClient,
  getUsers,
  exportUsers,
  updateUserStatus,
  updateUserLoanBlock,
  getUserReview,
  getLendingPool,
  updateLendingPool,
  getLoanFees,
  updateLoanFees,
  getSiteMaintenance,
  updateSiteMaintenance,
  getAdmins,
  createAdmin,
  updateAdmin,
  deleteAdmin,
  changePassword,
  updatePhone,
  getActivityStats,
  getIssues,
  updateIssue,
  getSuggestions,
  updateSuggestion,
  getApplicationPayments,
  markPaymentReceived,
};
