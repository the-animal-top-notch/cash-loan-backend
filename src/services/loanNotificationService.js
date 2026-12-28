const callExternalApi = require('./connectSMS');
const { formatPhoneForSms } = require('../utils/helpers');

function formatLoanAmount(value) {
  return Number(value || 0).toLocaleString('en-NA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

async function sendLoanPaidOutSms(applicationRow) {
  const phone = formatPhoneForSms(applicationRow.phone);

  if (!phone) {
    console.warn('Loan payout SMS skipped: applicant phone missing');
    return;
  }

  try {
    await callExternalApi(
      phone,
      `Instant Path: Payment of your loan of N$ ${formatLoanAmount(
        applicationRow.loan_amount
      )} has been completed to your account/EFT. Log in to your dashboard for details.`
    );
  } catch (error) {
    console.error('Failed to send loan payout SMS:', error.message);
  }
}

async function sendLoanDecisionSms(applicationRow, status, reason = '') {
  const phone = formatPhoneForSms(applicationRow.phone);

  if (!phone) {
    console.warn('Loan decision SMS skipped: applicant phone missing');
    return;
  }

  let message;

  if (status === 'approved') {
    const payoutText = applicationRow.proof_of_payment_path
      ? 'has been approved and payment has been completed to your account/EFT. Log in to your dashboard for details.'
      : 'has been approved. We will SMS you once payment has been made to your account/EFT.';

    message = `Instant Path: Your loan of N$ ${formatLoanAmount(
      applicationRow.loan_amount
    )} ${payoutText}`;
  } else if (status === 'rejected') {
    message = `Instant Path: Your loan application was rejected. Reason: ${reason.trim()}. Log in to your dashboard for details.`;
  } else {
    return;
  }

  try {
    await callExternalApi(phone, message);
  } catch (error) {
    console.error('Failed to send loan decision SMS:', error.message);
  }
}

async function sendPaymentReceivedSms({ phone, amount, installmentNumber, totalInstallments }) {
  const destination = formatPhoneForSms(phone);

  if (!destination) {
    console.warn('Payment acknowledgement SMS skipped: applicant phone missing');
    return;
  }

  const installmentLabel =
    totalInstallments > 1
      ? ` (installment ${installmentNumber} of ${totalInstallments})`
      : '';

  const message = `Instant Path: We have received your monthly payment of N$ ${formatLoanAmount(
    amount
  )}${installmentLabel}. Thank you.`;

  try {
    await callExternalApi(destination, message);
  } catch (error) {
    console.error('Failed to send payment acknowledgement SMS:', error.message);
  }
}

async function sendTierUnlockSms({ phone, message }) {
  const destination = formatPhoneForSms(phone);

  if (!destination || !message) {
    console.warn('Tier unlock SMS skipped: phone or message missing');
    return;
  }

  try {
    await callExternalApi(destination, message);
  } catch (error) {
    console.error('Failed to send tier unlock SMS:', error.message);
  }
}

module.exports = {
  sendLoanDecisionSms,
  sendLoanPaidOutSms,
  sendPaymentReceivedSms,
  sendTierUnlockSms,
};
