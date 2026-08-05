const express = require('express');
const dashboardController = require('../controllers/dashboardController');
const {
  applyRules,
  nominationRules,
  issueRules,
} = require('../validators/dashboardValidators');
const { authMiddleware, requireUserMiddleware } = require('../middleware/auth');
const {
  loanDocumentUpload,
  normalizeApplyBody,
  handleLoanUploadError,
} = require('../middleware/loanUpload');
const {
  issueImageUpload,
  handleIssueUploadError,
} = require('../middleware/issueUpload');
const { validateRequest, asyncHandler } = require('../middleware/validate');

const router = express.Router();

router.use(authMiddleware);
router.use(requireUserMiddleware);

router.get('/', asyncHandler(dashboardController.getDashboard));
router.get('/financial-insights', asyncHandler(dashboardController.getFinancialInsights));

router.post(
  '/apply',
  (req, res, next) => {
    loanDocumentUpload(req, res, (error) => {
      if (error) {
        handleLoanUploadError(error, req, res, next);
        return;
      }

      next();
    });
  },
  normalizeApplyBody,
  applyRules,
  validateRequest,
  asyncHandler(dashboardController.applyForLoan)
);

router.get('/applications', asyncHandler(dashboardController.getLoanApplications));

router.post(
  '/community/nominations',
  nominationRules,
  validateRequest,
  asyncHandler(dashboardController.submitNomination)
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
  issueRules,
  validateRequest,
  asyncHandler(dashboardController.submitIssue)
);

router.get('/issues', asyncHandler(dashboardController.getIssues));

module.exports = router;
