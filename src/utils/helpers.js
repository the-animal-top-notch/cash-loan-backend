const crypto = require('crypto');
const config = require('../config');

function generateOtp(length = config.otp.length) {
  const digits = Number(length) || 6;
  const max = 10 ** digits;
  const value = crypto.randomInt(0, max);
  return String(value).padStart(digits, '0');
}

function hashOtp(code) {
  return crypto.createHash('sha256').update(String(code).trim()).digest('hex');
}

function timingSafeEqualString(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));

  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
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
  hashOtp,
  timingSafeEqualString,
  normalizePhone,
  formatPhoneForSms,
  otpExpiryDate,
  generatePassword,
  sanitizePagination,
};
