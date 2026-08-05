const express = require('express');
const adminController = require('../controllers/adminController');
const {
  updateApplicationStatusRules,
  updateUserStatusRules,
  updateIssueRules,
  updateLendingPoolRules,
  createAdminRules,
  updateAdminRules,
  changePasswordRules,
  updateAdminPhoneRules,
} = require('../validators/adminValidators');
const { authMiddleware } = require('../middleware/auth');
const { adminMiddleware, superAdminMiddleware } = require('../middleware/adminAuth');
const { validateRequest, asyncHandler } = require('../middleware/validate');

const router = express.Router();

router.use(authMiddleware, adminMiddleware);

router.get('/overview', asyncHandler(adminController.getOverview));
router.get('/activity-stats', asyncHandler(adminController.getActivityStats));
router.get('/applications/export', asyncHandler(adminController.exportApplications));
router.get('/applications/:id/export', asyncHandler(adminController.exportApplicationById));
router.get('/applications', asyncHandler(adminController.getApplications));
router.get('/lending-pool', asyncHandler(adminController.getLendingPool));
router.patch(
  '/lending-pool',
  superAdminMiddleware,
  updateLendingPoolRules,
  validateRequest,
  asyncHandler(adminController.updateLendingPool)
);
router.patch(
  '/applications/:id/status',
  updateApplicationStatusRules,
  validateRequest,
  asyncHandler(adminController.updateApplicationStatus)
);
router.get('/applications/:id/payments', asyncHandler(adminController.getApplicationPayments));
router.patch('/payments/:id/receive', asyncHandler(adminController.markPaymentReceived));
router.get('/users', asyncHandler(adminController.getUsers));
router.get('/users/:id/review', asyncHandler(adminController.getUserReview));
router.patch(
  '/users/:id/status',
  updateUserStatusRules,
  validateRequest,
  asyncHandler(adminController.updateUserStatus)
);
router.get('/issues', asyncHandler(adminController.getIssues));
router.patch(
  '/issues/:id',
  updateIssueRules,
  validateRequest,
  asyncHandler(adminController.updateIssue)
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
