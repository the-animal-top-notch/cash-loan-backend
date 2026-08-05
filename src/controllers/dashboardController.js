const dashboardService = require('../services/dashboardService');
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
    repaymentTermMonths: req.body.repaymentTermMonths,
    isEmergency: req.body.isEmergency,
    emergencyNote: req.body.emergencyNote,
    status: req.body.status || 'submitted',
    documents,
  });

  res.status(201).json({
    success: true,
    message: 'Loan application submitted successfully',
    data: application,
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

module.exports = {
  getDashboard,
  getFinancialInsights,
  applyForLoan,
  getLoanApplications,
  submitNomination,
  getNominations,
  submitIssue,
  getIssues,
};
