const dashboardService = require('../services/dashboardService');
const authService = require('../services/authService');
const { getUploadedIssueImagePath } = require('../middleware/issueUpload');
const { buildDocumentsFromFiles } = require('../utils/loanDocuments');

async function getDashboard(req, res) {
  const data = await dashboardService.getDashboardSummary(req.user.userId);

  res.json({
    success: true,
    data,
  });
}

async function getFinancialInsights(req, res) {
  const data = await dashboardService.getFinancialInsights(req.user.userId);

  res.json({
    success: true,
    data,
  });
}

async function applyForLoan(req, res) {
  const documents = buildDocumentsFromFiles(req.files);

  const application = await dashboardService.submitApplication(req.user.userId, {
    loanAmount: req.body.loanAmount,
    monthlySalary: req.body.monthlySalary,
    repaymentTermMonths: req.body.repaymentTermMonths,
    payoutMethod: req.body.payoutMethod,
    status: req.body.status || 'submitted',
    documents,
  });

  res.status(201).json({
    success: true,
    message: 'Loan application submitted successfully',
    data: application,
  });
}

async function acceptLoanOffer(req, res) {
  const applicationId = Number(req.params.id);

  if (!Number.isInteger(applicationId) || applicationId <= 0) {
    const error = new Error('Invalid application id');
    error.status = 400;
    throw error;
  }

  const documents = buildDocumentsFromFiles(req.files);
  const application = await dashboardService.acceptLoanOffer(req.user.userId, applicationId, {
    monthlySalary: req.body.monthlySalary,
    documents,
  });

  res.json({
    success: true,
    message: 'Loan accepted and approved',
    data: application,
  });
}

async function declineLoanOffer(req, res) {
  const applicationId = Number(req.params.id);

  if (!Number.isInteger(applicationId) || applicationId <= 0) {
    const error = new Error('Invalid application id');
    error.status = 400;
    throw error;
  }

  const application = await dashboardService.declineLoanOffer(req.user.userId, applicationId);

  res.json({
    success: true,
    message: 'Loan offer declined',
    data: application,
  });
}

async function updateLoanApplication(req, res) {
  const applicationId = Number(req.params.id);

  if (!Number.isInteger(applicationId) || applicationId <= 0) {
    const error = new Error('Invalid application id');
    error.status = 400;
    throw error;
  }

  const documents = buildDocumentsFromFiles(req.files);

  const result = await dashboardService.updateApplication(req.user.userId, applicationId, {
    loanAmount: req.body.loanAmount,
    monthlySalary: req.body.monthlySalary,
    repaymentTermMonths: req.body.repaymentTermMonths,
    payoutMethod: req.body.payoutMethod,
    documents,
  });

  res.json({
    success: true,
    updated: result.updated,
    message: result.message,
    data: result.application,
  });
}

async function deleteLoanApplication(req, res) {
  const applicationId = Number(req.params.id);

  if (!Number.isInteger(applicationId) || applicationId <= 0) {
    const error = new Error('Invalid application id');
    error.status = 400;
    throw error;
  }

  await dashboardService.deleteApplication(req.user.userId, applicationId);

  res.json({
    success: true,
    message: 'Loan application deleted successfully',
  });
}

async function getLoanApplications(req, res) {
  const applications = await dashboardService.getApplications(req.user.userId);

  res.json({
    success: true,
    data: applications,
  });
}

async function submitNomination(req, res) {
  const nomination = await dashboardService.submitNomination(req.user.userId, req.body);

  res.status(201).json({
    success: true,
    message: 'Nomination submitted successfully',
    data: nomination,
  });
}

async function updateNomination(req, res) {
  const nominationId = Number(req.params.id);

  if (!Number.isInteger(nominationId) || nominationId <= 0) {
    const error = new Error('Invalid nomination id');
    error.status = 400;
    throw error;
  }

  const nomination = await dashboardService.updateNomination(
    req.user.userId,
    nominationId,
    req.body
  );

  res.json({
    success: true,
    message: 'Nomination updated successfully',
    data: nomination,
  });
}

async function getNominations(req, res) {
  const nominations = await dashboardService.getNominations(req.user.userId);

  res.json({
    success: true,
    data: nominations,
  });
}

async function submitIssue(req, res) {
  const uploadedImage = getUploadedIssueImagePath(req.file);

  const issue = await dashboardService.submitIssue(req.user.userId, {
    issueType: req.body.issueType,
    description: req.body.description,
    imagePath: uploadedImage?.path || null,
  });

  res.status(201).json({
    success: true,
    message: 'Issue reported successfully',
    data: issue,
  });
}

async function getIssues(req, res) {
  const issues = await dashboardService.getIssues(req.user.userId);

  res.json({
    success: true,
    data: issues,
  });
}

async function submitSuggestion(req, res) {
  const suggestion = await dashboardService.submitSuggestion(req.user.userId, {
    suggestion: req.body.suggestion,
  });

  res.status(201).json({
    success: true,
    message: 'Suggestion submitted successfully',
    data: suggestion,
  });
}

async function getSuggestions(req, res) {
  const suggestions = await dashboardService.getSuggestions(req.user.userId);

  res.json({
    success: true,
    data: suggestions,
  });
}

async function getProfile(req, res) {
  const profile = await authService.getProfile(req.user.userId);

  res.json({
    success: true,
    data: profile,
  });
}

async function updateProfile(req, res) {
  const profile = await authService.updateProfile(req.user.userId, req.body);

  res.json({
    success: true,
    message: 'Profile updated successfully',
    data: profile,
  });
}

async function changePassword(req, res) {
  const result = await authService.changeUserPassword(req.user.userId, req.body);

  res.json({
    success: true,
    message: result.message,
  });
}

module.exports = {
  getDashboard,
  getFinancialInsights,
  applyForLoan,
  acceptLoanOffer,
  declineLoanOffer,
  updateLoanApplication,
  deleteLoanApplication,
  getLoanApplications,
  submitNomination,
  updateNomination,
  getNominations,
  submitIssue,
  getIssues,
  submitSuggestion,
  getSuggestions,
  getProfile,
  updateProfile,
  changePassword,
};
