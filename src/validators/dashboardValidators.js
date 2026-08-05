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
  body('isEmergency')
    .optional()
    .custom((value) => ['true', 'false', true, false].includes(value))
    .withMessage('isEmergency must be true or false'),
  body('emergencyNote').optional({ nullable: true }).trim().isLength({ max: 2000 }),
  body('status').optional().isIn(['draft', 'submitted']),
];

const nominationRules = [
  body('nomineeName').trim().notEmpty().withMessage('Nominee name is required').isLength({ max: 100 }),
  body('nomineeTown').trim().notEmpty().withMessage('Town is required').isLength({ max: 100 }),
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

module.exports = {
  applyRules,
  nominationRules,
  issueRules,
  ISSUE_TYPES,
};
