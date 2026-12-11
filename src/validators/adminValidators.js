const { body } = require('express-validator');
const { phoneField } = require('./phoneValidator');

const updateApplicationStatusRules = [
  body('status')
    .trim()
    .notEmpty()
    .withMessage('Status is required')
    .isIn(['submitted', 'approved', 'rejected', 'active', 'closed'])
    .withMessage('Invalid status'),
  body('reason')
    .optional()
    .trim()
    .isLength({ max: 1000 })
    .withMessage('Reason must be 1000 characters or less')
    .custom((value, { req }) => {
      if (req.body.status === 'rejected' && !value?.trim()) {
        throw new Error('Rejection reason is required');
      }

      return true;
    }),
  body('deductionDates')
    .optional()
    .isArray()
    .withMessage('Deduction dates must be an array'),
  body('deductionDates.*')
    .optional()
    .matches(/^\d{4}-\d{2}-\d{2}$/)
    .withMessage('Each deduction date must use YYYY-MM-DD format'),
];

const updateUserStatusRules = [
  body('isActive').isBoolean().withMessage('isActive must be true or false'),
];

const updateUserLoanBlockRules = [
  body('isLoanBlocked').isBoolean().withMessage('isLoanBlocked must be true or false'),
  body('reason')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 500 })
    .withMessage('Reason must be 500 characters or less'),
];

const createAdminRules = [
  body('email')
    .trim()
    .notEmpty()
    .withMessage('Email is required')
    .isEmail()
    .withMessage('Valid email is required'),
  body('firstName').trim().notEmpty().withMessage('First name is required'),
  body('lastName').trim().notEmpty().withMessage('Last name is required'),
  phoneField('phone'),
  body('role')
    .trim()
    .notEmpty()
    .withMessage('Role is required')
    .isIn(['admin', 'super_admin'])
    .withMessage('Role must be admin or super_admin'),
];

const updateAdminRules = [
  ...createAdminRules,
  body('isActive')
    .optional()
    .isBoolean()
    .withMessage('isActive must be true or false'),
];

const changePasswordRules = [
  body('currentPassword').notEmpty().withMessage('Current password is required'),
  body('newPassword')
    .isLength({ min: 8 })
    .withMessage('New password must be at least 8 characters')
    .custom(require('../utils/passwordPolicy').passwordStrengthValidator('newPassword')),
  body('confirmPassword')
    .custom((value, { req }) => value === req.body.newPassword)
    .withMessage('Passwords do not match'),
];

const updateAdminPhoneRules = [phoneField('phone')];

const updateIssueRules = [
  body('status')
    .trim()
    .notEmpty()
    .withMessage('Status is required')
    .isIn(['pending', 'in_progress', 'completed'])
    .withMessage('Invalid status'),
  body('adminComment')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 5000 })
    .withMessage('Comment must be 5000 characters or less'),
];

const updateSuggestionRules = [
  body('status')
    .trim()
    .notEmpty()
    .withMessage('Status is required')
    .isIn(['pending', 'reviewed', 'implemented'])
    .withMessage('Invalid status'),
  body('adminComment')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 5000 })
    .withMessage('Comment must be 5000 characters or less'),
];

const updateLendingPoolRules = [
  body('availableToLoan')
    .isFloat({ min: 0 })
    .withMessage('Available to loan must be zero or greater'),
];

const updateLoanFeeRules = [
  body('namfisaFeePercent')
    .isFloat({ min: 0, max: 100 })
    .withMessage('NAMFISA fee must be between 0% and 100%'),
];

module.exports = {
  updateApplicationStatusRules,
  updateUserStatusRules,
  updateUserLoanBlockRules,
  createAdminRules,
  updateAdminRules,
  changePasswordRules,
  updateAdminPhoneRules,
  updateIssueRules,
  updateSuggestionRules,
  updateLendingPoolRules,
  updateLoanFeeRules,
};
