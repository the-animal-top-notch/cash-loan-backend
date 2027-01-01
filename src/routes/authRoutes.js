const express = require('express');
const authController = require('../controllers/authController');
const {
  sendOtpRules,
  verifyOtpRules,
  registerRules,
  loginRules,
  adminLoginRules,
  adminEmailRules,
  adminVerifyOtpRules,
  adminResetPasswordRules,
  forgotPasswordRules,
  resetPasswordRules,
  refreshTokenRules,
} = require('../validators/authValidators');
const { validateRequest, asyncHandler } = require('../middleware/validate');
const {
  blockClientMaintenance,
  blockClientMaintenanceForPurpose,
} = require('../middleware/maintenance');
const {
  loginLimiter,
  registerLimiter,
  otpLimiter,
  passwordResetLimiter,
} = require('../middleware/security');

const router = express.Router();

router.post(
  '/send-otp',
  otpLimiter,
  blockClientMaintenanceForPurpose,
  sendOtpRules,
  validateRequest,
  asyncHandler(authController.sendOtp)
);

router.post(
  '/verify-otp',
  otpLimiter,
  blockClientMaintenanceForPurpose,
  verifyOtpRules,
  validateRequest,
  asyncHandler(authController.verifyOtp)
);

router.post(
  '/register',
  registerLimiter,
  blockClientMaintenance,
  registerRules,
  validateRequest,
  asyncHandler(authController.register)
);

router.post(
  '/login',
  loginLimiter,
  loginRules,
  validateRequest,
  asyncHandler(authController.login)
);

router.post(
  '/refresh',
  refreshTokenRules,
  validateRequest,
  asyncHandler(authController.refresh)
);

router.post(
  '/logout',
  refreshTokenRules,
  validateRequest,
  asyncHandler(authController.logout)
);

router.post(
  '/admin/login',
  loginLimiter,
  adminLoginRules,
  validateRequest,
  asyncHandler(authController.adminLogin)
);

router.post(
  '/admin/forgot-password',
  passwordResetLimiter,
  adminEmailRules,
  validateRequest,
  asyncHandler(authController.adminForgotPassword)
);

router.post(
  '/admin/verify-otp',
  passwordResetLimiter,
  adminVerifyOtpRules,
  validateRequest,
  asyncHandler(authController.adminVerifyResetOtp)
);

router.post(
  '/admin/reset-password',
  passwordResetLimiter,
  adminResetPasswordRules,
  validateRequest,
  asyncHandler(authController.adminResetPassword)
);

router.post(
  '/forgot-password',
  passwordResetLimiter,
  blockClientMaintenance,
  forgotPasswordRules,
  validateRequest,
  asyncHandler(authController.forgotPassword)
);

router.post(
  '/reset-password',
  passwordResetLimiter,
  blockClientMaintenance,
  resetPasswordRules,
  validateRequest,
  asyncHandler(authController.resetPassword)
);

module.exports = router;
