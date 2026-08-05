const { body } = require('express-validator');

const nameValidator = body('name')
  .trim()
  .notEmpty()
  .withMessage('Full name is required')
  .isLength({ max: 100 })
  .withMessage('Name must be 100 characters or fewer');

const emailValidator = body('email')
  .trim()
  .notEmpty()
  .withMessage('Email is required')
  .isEmail()
  .withMessage('Enter a valid email address')
  .normalizeEmail();

const phoneValidator = body('phone')
  .trim()
  .notEmpty()
  .withMessage('Phone number is required')
  .matches(/^\+?[0-9\s()-]{7,20}$/)
  .withMessage('Enter a valid phone number');

const messageValidator = body('message')
  .trim()
  .notEmpty()
  .withMessage('Message is required')
  .isLength({ max: 5000 })
  .withMessage('Message must be 5000 characters or fewer');

const descriptionValidator = body('description')
  .trim()
  .notEmpty()
  .withMessage('Description is required')
  .isLength({ max: 5000 })
  .withMessage('Description must be 5000 characters or fewer');

const contactRules = [
  nameValidator,
  emailValidator,
  phoneValidator,
  body('subject')
    .trim()
    .notEmpty()
    .withMessage('Subject is required')
    .isIn(['general', 'account', 'application', 'partnership'])
    .withMessage('Select a valid subject'),
  messageValidator,
];

const complaintRules = [
  nameValidator,
  emailValidator,
  phoneValidator,
  body('reference').optional({ values: 'falsy' }).trim().isLength({ max: 100 }),
  body('type')
    .trim()
    .notEmpty()
    .withMessage('Complaint type is required')
    .isIn(['service', 'loan-decision', 'repayment', 'fees', 'privacy', 'other'])
    .withMessage('Select a valid complaint type'),
  descriptionValidator,
];

module.exports = {
  contactRules,
  complaintRules,
};
