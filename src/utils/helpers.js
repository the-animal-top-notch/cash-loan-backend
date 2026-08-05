const crypto = require('crypto');
const config = require('../config');

function generateOtp(length = config.otp.length) {
  const min = Math.pow(10, length - 1);
  const max = Math.pow(10, length) - 1;
  return String(Math.floor(min + Math.random() * (max - min + 1)));
}

function normalizePhone(phone) {
  let normalized = phone.replace(/\s+/g, '').replace(/^\+/, '');

  if (normalized.startsWith('0')) {
    normalized = `264${normalized.slice(1)}`;
  }

  return normalized;
}

function formatPhoneForSms(phone) {
  const normalized = normalizePhone(phone);

  if (normalized.startsWith('264')) {
    return `0${normalized.slice(3)}`;
  }

  if (normalized.startsWith('0')) {
    return normalized;
  }

  return `0${normalized}`;
}

function otpExpiryDate() {
  const expires = new Date();
  expires.setMinutes(expires.getMinutes() + config.otp.expiryMinutes);
  return expires;
}

function generatePassword(length = 12) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
  const bytes = crypto.randomBytes(length);
  let password = '';

  for (let index = 0; index < length; index += 1) {
    password += chars[bytes[index] % chars.length];
  }

  return password;
}

function sanitizePagination(page = 1, limit = 20, maxLimit = 100) {
  const safeLimit = Math.max(1, Math.min(Number(limit) || 10, maxLimit));
  const safePage = Math.max(1, Number(page) || 1);
  const safeOffset = (safePage - 1) * safeLimit;

  return {
    page: safePage,
    limit: safeLimit,
    offset: safeOffset,
    clause: `LIMIT ${safeLimit} OFFSET ${safeOffset}`,
  };
}

module.exports = {
  generateOtp,
  normalizePhone,
  formatPhoneForSms,
  otpExpiryDate,
  generatePassword,
  sanitizePagination,
};
