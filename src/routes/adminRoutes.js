const express = require('express');
const adminController = require('../controllers/adminController');
const {
  updateApplicationStatusRules,
  updateUserStatusRules,
  updateUserLoanBlockRules,
  createClientRules,
  createLoanRules,
  updateIssueRules,
  updateSuggestionRules,
  updateLendingPoolRules,
  updateLoanFeeRules,
  updateSiteMaintenanceRules,
  createAdminRules,
  updateAdminRules,
  changePasswordRules,
  updateAdminPhoneRules,
} = require('../validators/adminValidators');
const { authMiddleware } = require('../middleware/auth');
const { adminMiddleware, superAdminMiddleware } = require('../middleware/adminAuth');
const { validateRequest, asyncHandler } = require('../middleware/validate');
const {
  proofOfPaymentUpload,
  requireProofOfPayment,
  validateUploadedProofOfPayment,
  normalizeApplicationStatusBody,
  handleProofOfPaymentUploadError,
} = require('../middleware/proofOfPaymentUpload');
const {
  loadAdditionalImageOwner,
  additionalImageUpload,
  requireAdditionalImage,
  validateUploadedAdditionalImage,
  handleAdditionalImageUploadError,
} = require('../middleware/additionalImageUpload');
const {
  loanDocumentUpload,
  validateUploadedLoanDocuments,
  normalizeApplyBody,
  handleLoanUploadError,
} = require('../middleware/loanUpload');

const router = express.Router();

function receiveProofOfPayment(req, res, next) {
  proofOfPaymentUpload(req, res, (error) => {
    if (error) {
      handleProofOfPaymentUploadError(error, req, res, next);
      return;
    }

    next();
  });
}

router.use(authMiddleware, adminMiddleware);

router.get('/overview', asyncHandler(adminController.getOverview));
router.get('/activity-stats', asyncHandler(adminController.getActivityStats));
router.get('/profit-summary', asyncHandler(adminController.getProfitSummary));
router.get('/applications/export', asyncHandler(adminController.exportApplications));
router.get('/applications/:id/export', asyncHandler(adminController.exportApplicationById));
router.get('/applications', asyncHandler(adminController.getApplications));
router.post(
  '/applications',
  (req, res, next) => {
    loanDocumentUpload(req, res, (error) => {
      if (error) {
        handleLoanUploadError(error, req, res, next);
        return;
      }

      next();
    });
  },
  validateUploadedLoanDocuments,
  normalizeApplyBody,
  createLoanRules,
  validateRequest,
  asyncHandler(adminController.createLoan)
);
router.get('/lending-pool', asyncHandler(adminController.getLendingPool));
router.patch(
  '/lending-pool',
  superAdminMiddleware,
  updateLendingPoolRules,
  validateRequest,
  asyncHandler(adminController.updateLendingPool)
);
router.get('/site-maintenance', superAdminMiddleware, asyncHandler(adminController.getSiteMaintenance));
router.patch(
  '/site-maintenance',
  superAdminMiddleware,
  updateSiteMaintenanceRules,
  validateRequest,
  asyncHandler(adminController.updateSiteMaintenance)
);
router.get('/loan-fees', asyncHandler(adminController.getLoanFees));
router.patch(
  '/loan-fees',
  superAdminMiddleware,
  updateLoanFeeRules,
  validateRequest,
  asyncHandler(adminController.updateLoanFees)
);
router.patch(
  '/applications/:id/status',
  receiveProofOfPayment,
  normalizeApplicationStatusBody,
  validateUploadedProofOfPayment,
  updateApplicationStatusRules,
  validateRequest,
  asyncHandler(adminController.updateApplicationStatus)
);
router.patch(
  '/applications/:id/proof-of-payment',
  receiveProofOfPayment,
  requireProofOfPayment,
  validateUploadedProofOfPayment,
  asyncHandler(adminController.attachProofOfPayment)
);

function receiveAdditionalImage(req, res, next) {
  additionalImageUpload(req, res, (error) => {
    if (error) {
      handleAdditionalImageUploadError(error, req, res, next);
      return;
    }

    next();
  });
}

router.patch(
  '/applications/:id/additional-images/:slot',
  loadAdditionalImageOwner,
  receiveAdditionalImage,
  requireAdditionalImage,
  validateUploadedAdditionalImage,
  asyncHandler(adminController.attachAdditionalImage)
);
router.get('/applications/:id/payments', asyncHandler(adminController.getApplicationPayments));
router.patch('/payments/:id/receive', asyncHandler(adminController.markPaymentReceived));
router.get('/users/export', asyncHandler(adminController.exportUsers));
router.get('/users', asyncHandler(adminController.getUsers));
router.post(
  '/users',
  createClientRules,
  validateRequest,
  asyncHandler(adminController.createClient)
);
router.get('/users/:id/review', asyncHandler(adminController.getUserReview));
router.patch(
  '/users/:id/status',
  updateUserStatusRules,
  validateRequest,
  asyncHandler(adminController.updateUserStatus)
);
router.patch(
  '/users/:id/loan-block',
  updateUserLoanBlockRules,
  validateRequest,
  asyncHandler(adminController.updateUserLoanBlock)
);
router.get('/issues', asyncHandler(adminController.getIssues));
router.patch(
  '/issues/:id',
  updateIssueRules,
  validateRequest,
  asyncHandler(adminController.updateIssue)
);
router.get('/suggestions', asyncHandler(adminController.getSuggestions));
router.patch(
  '/suggestions/:id',
  updateSuggestionRules,
  validateRequest,
  asyncHandler(adminController.updateSuggestion)
);
router.post(
  '/change-password',
  changePasswordRules,
  validateRequest,
  asyncHandler(adminController.changePassword)
);
router.patch(
  '/profile/phone',
  updateAdminPhoneRules,
  validateRequest,
  asyncHandler(adminController.updatePhone)
);

router.get('/admins', superAdminMiddleware, asyncHandler(adminController.getAdmins));
router.post(
  '/admins',
  superAdminMiddleware,
  createAdminRules,
  validateRequest,
  asyncHandler(adminController.createAdmin)
);
router.patch(
  '/admins/:id',
  superAdminMiddleware,
  updateAdminRules,
  validateRequest,
  asyncHandler(adminController.updateAdmin)
);
router.delete(
  '/admins/:id',
  superAdminMiddleware,
  asyncHandler(adminController.deleteAdmin)
);

module.exports = router;
