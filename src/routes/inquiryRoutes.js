const express = require('express');
const inquiryController = require('../controllers/inquiryController');
const { contactRules, complaintRules } = require('../validators/inquiryValidators');
const { validateRequest, asyncHandler } = require('../middleware/validate');
const { inquiryLimiter } = require('../middleware/security');

const router = express.Router();

router.post(
  '/contact',
  inquiryLimiter,
  contactRules,
  validateRequest,
  asyncHandler(inquiryController.submitContact)
);

router.post(
  '/complaints',
  inquiryLimiter,
  complaintRules,
  validateRequest,
  asyncHandler(inquiryController.submitComplaint)
);

module.exports = router;
