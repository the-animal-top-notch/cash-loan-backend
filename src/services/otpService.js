const pool = require('../config/db');
const config = require('../config');
const callExternalApi = require('./connectSMS');
const {
  generateOtp,
  hashOtp,
  timingSafeEqualString,
  normalizePhone,
  formatPhoneForSms,
  otpExpiryDate,
} = require('../utils/helpers');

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
  const codeHash = hashOtp(code);
  const expiresAt = otpExpiryDate();

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();
    await invalidateExistingOtps(connection, normalizedPhone, purpose);

    await connection.execute(
      `INSERT INTO otp_codes (phone, code, purpose, expires_at, attempt_count)
       VALUES (?, ?, ?, ?, 0)`,
      [normalizedPhone, codeHash, purpose, expiresAt]
    );

    await connection.commit();

    await deliverOtp(normalizedPhone, code, purpose);

    return {
      phone: normalizedPhone,
      purpose,
      expiresInMinutes: config.otp.expiryMinutes,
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
    `SELECT id, code, expires_at, is_used, is_verified, attempt_count
     FROM otp_codes
     WHERE phone = ? AND purpose = ?
     ORDER BY created_at DESC
     LIMIT 1`,
    [normalizedPhone, purpose]
  );

  return rows[0] || null;
}

function looksLikeSha256Hash(value) {
  return /^[a-f0-9]{64}$/i.test(String(value || ''));
}

function codesMatch(storedCode, providedCode) {
  const trimmed = String(providedCode).trim();

  if (looksLikeSha256Hash(storedCode)) {
    return timingSafeEqualString(storedCode, hashOtp(trimmed));
  }

  // Legacy plaintext rows (pre-migration) until they expire/are replaced.
  return timingSafeEqualString(storedCode, trimmed);
}

async function assertOtpValid(otpRecord, code) {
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

  if (Number(otpRecord.attempt_count || 0) >= config.otp.maxAttempts) {
    await pool.execute('UPDATE otp_codes SET is_used = 1 WHERE id = ?', [otpRecord.id]);
    const error = new Error('Too many invalid OTP attempts. Request a new code.');
    error.status = 400;
    throw error;
  }

  if (!codesMatch(otpRecord.code, code)) {
    await pool.execute(
      'UPDATE otp_codes SET attempt_count = attempt_count + 1 WHERE id = ?',
      [otpRecord.id]
    );

    const nextAttempts = Number(otpRecord.attempt_count || 0) + 1;
    if (nextAttempts >= config.otp.maxAttempts) {
      await pool.execute('UPDATE otp_codes SET is_used = 1 WHERE id = ?', [otpRecord.id]);
    }

    const error = new Error('Invalid OTP');
    error.status = 400;
    throw error;
  }
}

async function verifyOtp(phone, code, purpose) {
  const normalizedPhone = normalizePhone(phone);
  const otpRecord = await getLatestOtpRecord(normalizedPhone, purpose);

  await assertOtpValid(otpRecord, code);

  await pool.execute('UPDATE otp_codes SET is_verified = 1, attempt_count = 0 WHERE id = ?', [
    otpRecord.id,
  ]);

  return { phone: normalizedPhone, purpose, verified: true };
}

async function consumeVerifiedOtp(phone, code, purpose) {
  const normalizedPhone = normalizePhone(phone);
  const otpRecord = await getLatestOtpRecord(normalizedPhone, purpose);

  await assertOtpValid(otpRecord, code);

  if (!otpRecord.is_verified) {
    const error = new Error('Phone number not verified. Verify the OTP first.');
    error.status = 400;
    throw error;
  }

  await pool.execute('UPDATE otp_codes SET is_used = 1 WHERE id = ?', [otpRecord.id]);

  return { phone: normalizedPhone, purpose, verified: true };
}

async function verifyAndConsumeOtp(phone, code, purpose) {
  const normalizedPhone = normalizePhone(phone);
  const otpRecord = await getLatestOtpRecord(normalizedPhone, purpose);

  await assertOtpValid(otpRecord, code);

  await pool.execute(
    'UPDATE otp_codes SET is_verified = 1, is_used = 1, attempt_count = 0 WHERE id = ?',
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
