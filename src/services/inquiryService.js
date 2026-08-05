const { sendContactEmail, sendComplaintEmail } = require('./emailService');

const CONTACT_SUBJECTS = {
  general: 'General Enquiry',
  account: 'Account Support',
  application: 'Loan Application',
  partnership: 'Partnership',
};

const COMPLAINT_TYPES = {
  service: 'Customer Service',
  'loan-decision': 'Loan Decision',
  repayment: 'Repayment Issue',
  fees: 'Fees or Charges',
  privacy: 'Data or Privacy',
  other: 'Other',
};

async function submitContact({ name, email, phone, subject, message }) {
  const subjectLabel = CONTACT_SUBJECTS[subject];

  await sendContactEmail({
    name,
    email,
    phone,
    subject: subjectLabel,
    message,
  });

  return { subject: subjectLabel };
}

async function submitComplaint({ name, email, phone, reference, type, description }) {
  const typeLabel = COMPLAINT_TYPES[type];

  await sendComplaintEmail({
    name,
    email,
    phone,
    reference: reference || undefined,
    type: typeLabel,
    description,
  });

  return { type: typeLabel };
}

module.exports = {
  submitContact,
  submitComplaint,
};
