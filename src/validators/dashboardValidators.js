const { body } = require('express-validator');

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
    .isFloat({ min: 500, max: 20000 })
    .withMessage('Loan amount must be between N$500 and N$20,000'),
  body('repaymentTermMonths')
    .isInt({ min: 1, max: 3 })
    .withMessage('Repayment term must be 1, 2, or 3 months'),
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
  body('contactPersonPhone')
    .trim()
    .notEmpty()
    .withMessage('Contact person phone is required')
    .matches(/^\+?[0-9]{9,15}$/)
    .withMessage('Enter a valid phone number'),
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
  body('phone')
    .trim()
    .notEmpty()
    .withMessage('Phone number is required')
    .matches(/^\+?[0-9]{9,15}$/)
    .withMessage('Enter a valid phone number'),
  body('firstName').trim().notEmpty().withMessage('First name is required').isLength({ max: 100 }),
  body('lastName').trim().notEmpty().withMessage('Last name is required').isLength({ max: 100 }),
  body('age').isInt({ min: 18, max: 120 }).withMessage('Age must be between 18 and 120'),
  body('region').trim().notEmpty().withMessage('Region is required').isLength({ max: 100 }),
  body('town').trim().notEmpty().withMessage('Town is required').isLength({ max: 100 }),
  body('email').optional({ nullable: true }).trim().isEmail().withMessage('Enter a valid email'),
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
  nominationRules,
  issueRules,
  updateProfileRules,
  changePasswordRules,
  suggestionRules,
  ISSUE_TYPES,
};
