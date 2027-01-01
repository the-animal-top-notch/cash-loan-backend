const { body } = require('express-validator');
const { phoneField } = require('./phoneValidator');
const { passwordStrengthValidator } = require('../utils/passwordPolicy');
const { MIN_LOAN_AMOUNT, MAX_LOAN_AMOUNT } = require('../utils/loanCalculations');
const { PAYOUT_METHODS } = require('../utils/payoutMethods');

const createClientRules = [
  phoneField('phone'),
  body('firstName').trim().notEmpty().withMessage('First name is required').isLength({ max: 100 }),
  body('lastName').trim().notEmpty().withMessage('Last name is required').isLength({ max: 100 }),
  body('age')
    .isInt({ min: 18, max: 120 })
    .withMessage('Age must be between 18 and 120'),
  body('region').trim().notEmpty().withMessage('Region is required').isLength({ max: 100 }),
  body('town').trim().notEmpty().withMessage('Town is required').isLength({ max: 100 }),
  body('password')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters')
    .custom(passwordStrengthValidator('password')),
];

const createLoanRules = [
  body('userId')
    .isInt({ min: 1 })
    .withMessage('Choose a client for this loan'),
  body('monthlySalary')
    .isFloat({ gt: 0 })
    .withMessage('Monthly salary is required and must be greater than 0'),
  body('loanAmount')
    .isFloat({ min: MIN_LOAN_AMOUNT, max: MAX_LOAN_AMOUNT })
    .withMessage(`Loan amount must be between N$${MIN_LOAN_AMOUNT} and N$${MAX_LOAN_AMOUNT.toLocaleString('en-NA')}`),
  body('payoutMethod')
    .isIn(PAYOUT_METHODS)
    .withMessage('Choose Account Transfer or EFT to receive the funds'),
  body('firstDeductionDate')
    .trim()
    .matches(/^\d{4}-\d{2}-\d{2}$/)
    .withMessage('Set the Month 1 deduction date'),
];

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

const updateSiteMaintenanceRules = [
  body('maintenanceMode')
    .isBoolean()
    .withMessage('Maintenance mode must be on or off'),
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
  createClientRules,
  createLoanRules,
  createAdminRules,
  updateAdminRules,
  changePasswordRules,
  updateAdminPhoneRules,
  updateIssueRules,
  updateSuggestionRules,
  updateLendingPoolRules,
  updateLoanFeeRules,
  updateSiteMaintenanceRules,
};
