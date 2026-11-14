const express = require('express');
const inquiryController = require('../controllers/inquiryController');
const { contactRules, complaintRules } = require('../validators/inquiryValidators');
const { validateRequest, asyncHandler } = require('../middleware/validate');
const { inquiryLimiter, publicLoanFeesLimiter } = require('../middleware/security');

const router = express.Router();

router.get(
  '/loan-fees',
  publicLoanFeesLimiter,
  asyncHandler(inquiryController.getPublicLoanFees)
);

// Only GET is allowed for fee lookups.
router.all('/loan-fees', (req, res) => {
  res.setHeader('Allow', 'GET');
  return res.status(405).json({
    success: false,
    message: 'Method not allowed',
  });
});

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
