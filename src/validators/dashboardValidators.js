const { body } = require('express-validator');
const { phoneField } = require('./phoneValidator');
const {
  MIN_LOAN_AMOUNT,
  MAX_LOAN_AMOUNT,
  getLoanTermMonths,
} = require('../utils/loanCalculations');
const { PAYOUT_METHODS } = require('../utils/payoutMethods');

const ISSUE_TYPES = [
  'Login Problem',
  'Payment Issue',
  'Application Error',
  'Account Access',
  'Document Upload',
  'Loan Calculator',
  'Other',
];

const applyRules = [
  body('loanAmount')
    .isFloat({ min: MIN_LOAN_AMOUNT, max: MAX_LOAN_AMOUNT })
    .withMessage(`Loan amount must be between N$${MIN_LOAN_AMOUNT} and N$${MAX_LOAN_AMOUNT.toLocaleString('en-NA')}`),
  body('monthlySalary')
    .isFloat({ gt: 0 })
    .withMessage('Monthly salary is required and must be greater than 0'),
  body('repaymentTermMonths')
    .isInt({ min: 1, max: 3 })
    .withMessage('Repayment term must be 1, 2, or 3 months')
    .custom((value, { req }) => {
      const expectedTerm = getLoanTermMonths(req.body.loanAmount);
      if (Number(value) !== expectedTerm) {
        throw new Error(
          `Repayment term for N$${Number(req.body.loanAmount).toLocaleString('en-NA')} must be ${expectedTerm} month${expectedTerm === 1 ? '' : 's'}`
        );
      }
      return true;
    }),
  body('payoutMethod')
    .optional()
    .isIn(PAYOUT_METHODS)
    .withMessage('Choose Account Transfer or EFT to receive your funds'),
  body('status').optional().isIn(['draft', 'submitted']),
];

const nominationRules = [
  body('nomineeName').trim().notEmpty().withMessage('Nominee name is required').isLength({ max: 100 }),
  body('nomineeRegion').trim().notEmpty().withMessage('Region is required').isLength({ max: 100 }),
  body('nomineeTown').trim().notEmpty().withMessage('Town is required').isLength({ max: 100 }),
  body('contactPerson')
    .trim()
    .notEmpty()
    .withMessage('Contact person is required')
    .isLength({ max: 100 }),
  phoneField('contactPersonPhone', 'Contact person phone is required'),
  body('reason').trim().notEmpty().withMessage('Reason is required').isLength({ max: 2000 }),
];

const issueRules = [
  body('issueType')
    .trim()
    .notEmpty()
    .withMessage('Issue type is required')
    .isIn(ISSUE_TYPES)
    .withMessage('Invalid issue type'),
  body('description').trim().notEmpty().withMessage('Description is required').isLength({ max: 5000 }),
];

const updateProfileRules = [
  phoneField('phone'),
  body('firstName').trim().notEmpty().withMessage('First name is required').isLength({ max: 100 }),
  body('lastName').trim().notEmpty().withMessage('Last name is required').isLength({ max: 100 }),
  body('age').isInt({ min: 18, max: 120 }).withMessage('Age must be between 18 and 120'),
  body('region').trim().notEmpty().withMessage('Region is required').isLength({ max: 100 }),
  body('town').trim().notEmpty().withMessage('Town is required').isLength({ max: 100 }),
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

const acceptLoanOfferRules = [
  body('monthlySalary')
    .optional({ values: 'falsy' })
    .isFloat({ gt: 0 })
    .withMessage('Monthly salary must be greater than 0'),
];

const suggestionRules = [
  body('suggestion')
    .trim()
    .notEmpty()
    .withMessage('Suggestion is required')
    .isLength({ min: 10, max: 2000 })
    .withMessage('Suggestion must be between 10 and 2000 characters'),
];

module.exports = {
  applyRules,
  acceptLoanOfferRules,
  nominationRules,
  issueRules,
  updateProfileRules,
  changePasswordRules,
  suggestionRules,
  ISSUE_TYPES,
};
