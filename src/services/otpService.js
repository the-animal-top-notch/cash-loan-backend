const pool = require('../config/db');
const config = require('../config');
const callExternalApi = require('./connectSMS');
const { generateOtp, normalizePhone, formatPhoneForSms, otpExpiryDate } = require('../utils/helpers');

const VALID_PURPOSES = ['registration', 'login', 'password_reset'];

async function invalidateExistingOtps(connection, phone, purpose) {
  await connection.execute(
    `UPDATE otp_codes SET is_used = 1, is_verified = 0
     WHERE phone = ? AND purpose = ? AND is_used = 0`,
    [phone, purpose]
  );
}

async function sendOtp(phone, purpose) {
  if (!VALID_PURPOSES.includes(purpose)) {
    const error = new Error('Invalid OTP purpose');
    error.status = 400;
    throw error;
  }

  const normalizedPhone = normalizePhone(phone);
  const code = generateOtp();
  const expiresAt = otpExpiryDate();

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    await invalidateExistingOtps(connection, normalizedPhone, purpose);

    await connection.execute(
      `INSERT INTO otp_codes (phone, code, purpose, expires_at)
       VALUES (?, ?, ?, ?)`,
      [normalizedPhone, code, purpose, expiresAt]
    );

    await connection.commit();

    await deliverOtp(normalizedPhone, code, purpose);

    return {
      phone: normalizedPhone,
      purpose,
      expiresInMinutes: config.otp.expiryMinutes,
      ...(config.nodeEnv === 'development' && { otp: code }),
    };
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function deliverOtp(phone, code, purpose) {
  const cellphone = formatPhoneForSms(phone);
  const purposeText = {
    registration: 'registration',
    login: 'login',
    password_reset: 'password reset',
  }[purpose] || 'verification';

  const message = `Your Cash Loan ${purposeText} code is ${code}. Valid for ${config.otp.expiryMinutes} minutes. Do not share this code.`;

  await callExternalApi(cellphone, message);
}

async function getLatestOtpRecord(normalizedPhone, purpose) {
  const [rows] = await pool.execute(
    `SELECT id, code, expires_at, is_used, is_verified
     FROM otp_codes
     WHERE phone = ? AND purpose = ?
     ORDER BY created_at DESC
     LIMIT 1`,
    [normalizedPhone, purpose]
  );

  return rows[0] || null;
}

function assertOtpValid(otpRecord, code) {
  if (!otpRecord) {
    const error = new Error('OTP not found. Request a new code.');
    error.status = 400;
    throw error;
  }

  if (otpRecord.is_used) {
    const error = new Error('OTP already used. Request a new code.');
    error.status = 400;
    throw error;
  }

  if (new Date(otpRecord.expires_at) < new Date()) {
    const error = new Error('OTP expired. Request a new code.');
    error.status = 400;
    throw error;
  }

  if (otpRecord.code !== String(code).trim()) {
    const error = new Error('Invalid OTP');
    error.status = 400;
    throw error;
  }
}

async function verifyOtp(phone, code, purpose) {
  const normalizedPhone = normalizePhone(phone);
  const otpRecord = await getLatestOtpRecord(normalizedPhone, purpose);

  assertOtpValid(otpRecord, code);

  await pool.execute('UPDATE otp_codes SET is_verified = 1 WHERE id = ?', [otpRecord.id]);

  return { phone: normalizedPhone, purpose, verified: true };
}

async function consumeVerifiedOtp(phone, code, purpose) {
  const normalizedPhone = normalizePhone(phone);
  const otpRecord = await getLatestOtpRecord(normalizedPhone, purpose);

  assertOtpValid(otpRecord, code);

  if (!otpRecord.is_verified) {
    const error = new Error('Phone number not verified. Verify the OTP first.');
    error.status = 400;
    throw error;
  }

  await pool.execute(
    'UPDATE otp_codes SET is_used = 1 WHERE id = ?',
    [otpRecord.id]
  );

  return { phone: normalizedPhone, purpose, verified: true };
}

async function verifyAndConsumeOtp(phone, code, purpose) {
  const normalizedPhone = normalizePhone(phone);
  const otpRecord = await getLatestOtpRecord(normalizedPhone, purpose);

  assertOtpValid(otpRecord, code);

  await pool.execute(
    'UPDATE otp_codes SET is_verified = 1, is_used = 1 WHERE id = ?',
    [otpRecord.id]
  );

  return { phone: normalizedPhone, purpose, verified: true };
}

module.exports = {
  sendOtp,
  verifyOtp,
  consumeVerifiedOtp,
  verifyAndConsumeOtp,
  VALID_PURPOSES,
};
