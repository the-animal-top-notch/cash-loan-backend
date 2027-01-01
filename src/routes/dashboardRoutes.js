const express = require('express');
const dashboardController = require('../controllers/dashboardController');
const {
  applyRules,
  acceptLoanOfferRules,
  nominationRules,
  issueRules,
  updateProfileRules,
  changePasswordRules,
  suggestionRules,
} = require('../validators/dashboardValidators');
const { authMiddleware, requireUserMiddleware } = require('../middleware/auth');
const {
  loanDocumentUpload,
  validateUploadedLoanDocuments,
  normalizeApplyBody,
  handleLoanUploadError,
} = require('../middleware/loanUpload');
const {
  issueImageUpload,
  validateUploadedIssueImage,
  handleIssueUploadError,
} = require('../middleware/issueUpload');
const { validateRequest, asyncHandler } = require('../middleware/validate');
const { blockClientMaintenance } = require('../middleware/maintenance');

const router = express.Router();

router.use(authMiddleware);
router.use(requireUserMiddleware);

router.get('/', asyncHandler(dashboardController.getDashboard));
router.get('/financial-insights', asyncHandler(dashboardController.getFinancialInsights));

router.post(
  '/apply',
  blockClientMaintenance,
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
  applyRules,
  validateRequest,
  asyncHandler(dashboardController.applyForLoan)
);

router.get('/applications', asyncHandler(dashboardController.getLoanApplications));

router.post(
  '/applications/:id/accept',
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
  acceptLoanOfferRules,
  validateRequest,
  asyncHandler(dashboardController.acceptLoanOffer)
);

router.post(
  '/applications/:id/decline',
  asyncHandler(dashboardController.declineLoanOffer)
);

router.patch(
  '/applications/:id',
  blockClientMaintenance,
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
  applyRules,
  validateRequest,
  asyncHandler(dashboardController.updateLoanApplication)
);

router.delete(
  '/applications/:id',
  asyncHandler(dashboardController.deleteLoanApplication)
);

router.post(
  '/community/nominations',
  nominationRules,
  validateRequest,
  asyncHandler(dashboardController.submitNomination)
);

router.patch(
  '/community/nominations/:id',
  nominationRules,
  validateRequest,
  asyncHandler(dashboardController.updateNomination)
);

router.get('/community/nominations', asyncHandler(dashboardController.getNominations));

router.post(
  '/issues',
  (req, res, next) => {
    issueImageUpload(req, res, (error) => {
      if (error) {
        handleIssueUploadError(error, req, res, next);
        return;
      }

      next();
    });
  },
  validateUploadedIssueImage,
  issueRules,
  validateRequest,
  asyncHandler(dashboardController.submitIssue)
);

router.get('/issues', asyncHandler(dashboardController.getIssues));

router.post(
  '/suggestions',
  suggestionRules,
  validateRequest,
  asyncHandler(dashboardController.submitSuggestion)
);

router.get('/suggestions', asyncHandler(dashboardController.getSuggestions));

router.get('/profile', asyncHandler(dashboardController.getProfile));

router.patch(
  '/profile',
  updateProfileRules,
  validateRequest,
  asyncHandler(dashboardController.updateProfile)
);

router.patch(
  '/profile/password',
  changePasswordRules,
  validateRequest,
  asyncHandler(dashboardController.changePassword)
);

module.exports = router;
