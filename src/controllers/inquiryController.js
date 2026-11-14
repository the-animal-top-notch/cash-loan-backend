const inquiryService = require('../services/inquiryService');
const loanFeeSettingsService = require('../services/loanFeeSettingsService');

async function getPublicLoanFees(req, res) {
  const settings = await loanFeeSettingsService.getPublicLoanFeeSettings();

  res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=30');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');

  res.status(200).json({
    success: true,
    data: settings,
  });
}

async function submitContact(req, res) {
  await inquiryService.submitContact(req.body);

  res.status(200).json({
    success: true,
    message: 'Your message has been sent. Our team will respond within 2 business days.',
  });
}

async function submitComplaint(req, res) {
  await inquiryService.submitComplaint(req.body);

  res.status(200).json({
    success: true,
    message: 'Your complaint has been submitted. We will acknowledge it within 2 business days.',
  });
}

module.exports = {
  getPublicLoanFees,
  submitContact,
  submitComplaint,
};
