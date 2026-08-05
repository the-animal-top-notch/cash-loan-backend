const inquiryService = require('../services/inquiryService');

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
  submitContact,
  submitComplaint,
};
