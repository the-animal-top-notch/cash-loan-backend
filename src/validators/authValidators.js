const { body } = require('express-validator');
const { passwordStrengthValidator } = require('../utils/passwordPolicy');

const phoneValidator = body('phone')
  .trim()
  .notEmpty()
  .withMessage('Phone number is required')
  .matches(/^\+?[0-9]{9,15}$/)
  .withMessage('Enter a valid phone number');

const passwordValidator = body('password')
  .isLength({ min: 8 })
  .withMessage('Password must be at least 8 characters')
  .custom(passwordStrengthValidator('password'));

const otpValidator = body('otp')
  .trim()
  .notEmpty()
  .withMessage('OTP is required')
  .isLength({ min: 4, max: 10 })
  .withMessage('Enter a valid OTP');

const sendOtpRules = [
  phoneValidator,
  body('purpose')
    .trim()
    .notEmpty()
    .withMessage('Purpose is required')
    .isIn(['registration', 'login', 'password_reset'])
    .withMessage('Purpose must be registration, login, or password_reset'),
];

const verifyOtpRules = [
  phoneValidator,
  otpValidator,
  body('purpose')
    .trim()
    .notEmpty()
    .withMessage('Purpose is required')
    .isIn(['registration', 'login', 'password_reset'])
    .withMessage('Purpose must be registration, login, or password_reset'),
];

const registerRules = [
  phoneValidator,
  passwordValidator,
  otpValidator,
  body('firstName').optional().trim().isLength({ max: 100 }),
  body('lastName').optional().trim().isLength({ max: 100 }),
  body('age').optional().isInt({ min: 18, max: 120 }).withMessage('Age must be between 18 and 120'),
  body('region').optional().trim().isLength({ max: 100 }),
  body('town').optional().trim().isLength({ max: 100 }),
  body('email').optional().trim().isEmail().withMessage('Enter a valid email'),
];

const loginRules = [phoneValidator, body('password').notEmpty().withMessage('Password is required')];

const forgotPasswordRules = [phoneValidator];

const resetPasswordRules = [
  phoneValidator,
  otpValidator,
  body('newPassword')
    .isLength({ min: 8 })
    .withMessage('New password must be at least 8 characters')
    .custom(passwordStrengthValidator('newPassword')),
];

const adminLoginRules = [
  body('email').trim().isEmail().withMessage('Enter a valid admin email'),
  body('password').notEmpty().withMessage('Password is required'),
];

const adminEmailRules = [
  body('email').trim().isEmail().withMessage('Enter a valid admin email'),
];

const adminResetPasswordRules = [
  body('email').trim().isEmail().withMessage('Enter a valid admin email'),
  otpValidator,
  body('newPassword')
    .isLength({ min: 8 })
    .withMessage('New password must be at least 8 characters')
    .custom(passwordStrengthValidator('newPassword')),
];

const adminVerifyOtpRules = [
  body('email').trim().isEmail().withMessage('Enter a valid admin email'),
  otpValidator,
];

const refreshTokenRules = [
  body('refreshToken')
    .trim()
    .notEmpty()
    .withMessage('Refresh token is required'),
];

module.exports = {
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
};
