const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { signAccessToken } = require('../middleware/auth');
const { normalizePhone } = require('../utils/helpers');
const { isAdminRole } = require('../utils/roles');
const otpService = require('./otpService');
const {
  issueTrackedRefreshToken,
  rotateRefreshToken,
  assertRefreshTokenActive,
  revokeRefreshToken,
  revokeAllRefreshTokensForUser,
} = require('./refreshTokenService');

const SALT_ROUNDS = 12;

async function issueSessionTokens(payload) {
  return {
    token: signAccessToken(payload),
    refreshToken: await issueTrackedRefreshToken(payload),
  };
}

function sanitizeUser(user) {
  return {
    id: user.id,
    phone: user.phone,
    verifiedPhoneNumber: user.verified_phone_number || user.phone || null,
    email: user.email,
    firstName: user.first_name,
    lastName: user.last_name,
    username: user.username,
    age: user.age,
    region: user.region,
    town: user.town,
    role: user.role || 'user',
    isPhoneVerified: Boolean(user.is_phone_verified),
    createdAt: user.created_at,
  };
}

async function findUserByEmail(email) {
  const [rows] = await pool.execute(
    'SELECT * FROM users WHERE email = ? LIMIT 1',
    [email.trim().toLowerCase()]
  );
  return rows[0] || null;
}

async function findUserByPhone(phone) {
  const normalizedPhone = normalizePhone(phone);
  const [rows] = await pool.execute(
    'SELECT * FROM users WHERE phone = ? LIMIT 1',
    [normalizedPhone]
  );
  return rows[0] || null;
}

const PHONE_ALREADY_REGISTERED_MESSAGE =
  'An account with this phone number already exists. Please sign in, or use Forgot Password on the sign-in page if you cannot remember your password.';

async function assertPhoneNotRegistered(phone) {
  if (await findUserByPhone(phone)) {
    const error = new Error(PHONE_ALREADY_REGISTERED_MESSAGE);
    error.status = 409;
    throw error;
  }
}

async function register({
  phone,
  password,
  otp,
  firstName,
  lastName,
  email,
  age,
  region,
  town,
}) {
  const normalizedPhone = normalizePhone(phone);

  await assertPhoneNotRegistered(normalizedPhone);

  await otpService.consumeVerifiedOtp(normalizedPhone, otp, 'registration');

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

  const [result] = await pool.execute(
    `INSERT INTO users (
      phone, verified_phone_number, email, password_hash, first_name, last_name,
      age, region, town, is_phone_verified
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [
      normalizedPhone,
      normalizedPhone,
      email || null,
      passwordHash,
      firstName || null,
      lastName || null,
      age || null,
      region || null,
      town || null,
    ]
  );

  const [rows] = await pool.execute('SELECT * FROM users WHERE id = ?', [result.insertId]);
  const user = rows[0];
  const tokens = await issueSessionTokens({
    userId: user.id,
    phone: user.phone,
    role: user.role || 'user',
  });

  return { user: sanitizeUser(user), ...tokens };
}

async function login({ phone, password }) {
  const user = await findUserByPhone(phone);

  if (!user) {
    const error = new Error('Invalid phone number or password');
    error.status = 401;
    throw error;
  }

  if (isAdminRole(user.role)) {
    const error = new Error('Please sign in using the admin login page');
    error.status = 403;
    throw error;
  }

  if (!user.is_active) {
    const error = new Error('Account is deactivated');
    error.status = 403;
    throw error;
  }

  const passwordMatch = await bcrypt.compare(password, user.password_hash);

  if (!passwordMatch) {
    const error = new Error('Invalid phone number or password');
    error.status = 401;
    throw error;
  }

  const tokens = await issueSessionTokens({
    userId: user.id,
    phone: user.phone,
    role: user.role || 'user',
  });

  return { user: sanitizeUser(user), ...tokens };
}

const GENERIC_FORGOT_PASSWORD_MESSAGE =
  'If an account exists for those details, a password reset code has been sent.';

const PHONE_NOT_REGISTERED_MESSAGE =
  'We could not find an account with this phone number. Please check the number and try again, or register for a new account.';

async function forgotPassword(phone) {
  const normalizedPhone = normalizePhone(phone);
  const user = await findUserByPhone(normalizedPhone);

  // Customers are told when a number is not registered. Admin numbers get the
  // same reply so this page never reveals which numbers belong to admins.
  if (!user || isAdminRole(user.role)) {
    const error = new Error(PHONE_NOT_REGISTERED_MESSAGE);
    error.status = 404;
    throw error;
  }

  await otpService.sendOtp(user.phone, 'password_reset');

  return {
    phone: normalizedPhone,
    purpose: 'password_reset',
    message: 'A password reset code has been sent to your phone.',
  };
}

async function resetPassword({ phone, otp, newPassword }) {
  const normalizedPhone = normalizePhone(phone);
  const user = await findUserByPhone(normalizedPhone);

  if (!user || isAdminRole(user.role)) {
    const error = new Error('Invalid or expired password reset request');
    error.status = 400;
    throw error;
  }

  try {
    await otpService.consumeVerifiedOtp(normalizedPhone, otp, 'password_reset');
  } catch (error) {
    const resetError = new Error('Invalid or expired password reset request');
    resetError.status = 400;
    throw resetError;
  }

  const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);

  await pool.execute(
    'UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [passwordHash, user.id]
  );
  await revokeAllRefreshTokensForUser(user.id);

  return { message: 'Password reset successfully' };
}

async function adminForgotPassword(email) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const user = await findUserByEmail(normalizedEmail);

  // Always return the same response to avoid account enumeration.
  if (!user || !isAdminRole(user.role)) {
    return {
      email: normalizedEmail,
      purpose: 'password_reset',
      message: GENERIC_FORGOT_PASSWORD_MESSAGE,
    };
  }

  await otpService.sendOtp(user.phone, 'password_reset');

  return {
    email: normalizedEmail,
    purpose: 'password_reset',
    message: GENERIC_FORGOT_PASSWORD_MESSAGE,
  };
}

async function adminVerifyResetOtp(email, otp) {
  const user = await findUserByEmail(email);

  if (!user || !isAdminRole(user.role)) {
    const error = new Error('Invalid or expired password reset request');
    error.status = 400;
    throw error;
  }

  try {
    return await otpService.verifyOtp(user.phone, otp, 'password_reset');
  } catch {
    const error = new Error('Invalid or expired password reset request');
    error.status = 400;
    throw error;
  }
}

async function adminResetPassword({ email, otp, newPassword }) {
  const user = await findUserByEmail(email);

  if (!user || !isAdminRole(user.role)) {
    const error = new Error('Invalid or expired password reset request');
    error.status = 400;
    throw error;
  }

  try {
    await otpService.consumeVerifiedOtp(user.phone, otp, 'password_reset');
  } catch {
    const error = new Error('Invalid or expired password reset request');
    error.status = 400;
    throw error;
  }

  const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);

  await pool.execute(
    'UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [passwordHash, user.id]
  );
  await revokeAllRefreshTokensForUser(user.id);

  return { message: 'Admin password reset successfully' };
}

async function adminLogin({ email, password }) {
  const user = await findUserByEmail(email);

  if (!user || !isAdminRole(user.role)) {
    const error = new Error('Invalid admin credentials');
    error.status = 401;
    throw error;
  }

  if (!user.is_active) {
    const error = new Error('Admin account is deactivated');
    error.status = 403;
    throw error;
  }

  const passwordMatch = await bcrypt.compare(password, user.password_hash);

  if (!passwordMatch) {
    const error = new Error('Invalid admin credentials');
    error.status = 401;
    throw error;
  }

  const tokens = await issueSessionTokens({
    userId: user.id,
    email: user.email,
    phone: user.phone,
    role: user.role,
  });

  return { user: sanitizeUser(user), ...tokens };
}

async function refreshSession(refreshToken) {
  if (!refreshToken) {
    const error = new Error('Refresh token is required');
    error.status = 401;
    throw error;
  }

  let decoded;

  try {
    decoded = await assertRefreshTokenActive(refreshToken);
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      const refreshError = new Error('Session expired. Please sign in again.');
      refreshError.status = 401;
      throw refreshError;
    }

    if (error.status) {
      throw error;
    }

    const refreshError = new Error('Invalid or expired refresh token');
    refreshError.status = 401;
    throw refreshError;
  }

  const [rows] = await pool.execute(
    'SELECT * FROM users WHERE id = ? LIMIT 1',
    [decoded.userId]
  );

  const user = rows[0];

  if (!user) {
    const error = new Error('Account no longer exists');
    error.status = 401;
    throw error;
  }

  if (!user.is_active) {
    const error = new Error('Account is deactivated');
    error.status = 403;
    throw error;
  }

  if (decoded.role !== user.role) {
    const error = new Error('Session expired. Please sign in again.');
    error.status = 401;
    throw error;
  }

  const tokenPayload = isAdminRole(user.role)
    ? {
        userId: user.id,
        email: user.email,
        phone: user.phone,
        role: user.role,
      }
    : {
        userId: user.id,
        phone: user.phone,
        role: user.role || 'user',
      };

  const nextRefreshToken = await rotateRefreshToken(refreshToken, tokenPayload);

  return {
    user: sanitizeUser(user),
    token: signAccessToken(tokenPayload),
    refreshToken: nextRefreshToken,
  };
}

async function logout(refreshToken) {
  await revokeRefreshToken(refreshToken);
  return { message: 'Signed out successfully' };
}

async function changeAdminPassword(userId, { currentPassword, newPassword }) {
  const [rows] = await pool.execute(
    `SELECT id, password_hash, role FROM users
     WHERE id = ? AND role IN ('admin', 'super_admin')
     LIMIT 1`,
    [userId]
  );

  const user = rows[0];

  if (!user) {
    const error = new Error('Admin account not found');
    error.status = 404;
    throw error;
  }

  const passwordMatch = await bcrypt.compare(currentPassword, user.password_hash);

  if (!passwordMatch) {
    const error = new Error('Current password is incorrect');
    error.status = 401;
    throw error;
  }

  if (currentPassword === newPassword) {
    const error = new Error('New password must be different from your current password');
    error.status = 400;
    throw error;
  }

  const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);

  await pool.execute(
    'UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [passwordHash, user.id]
  );
  await revokeAllRefreshTokensForUser(user.id);

  return { message: 'Password updated successfully' };
}

async function changeUserPassword(userId, { currentPassword, newPassword }) {
  const [rows] = await pool.execute(
    `SELECT id, password_hash, role FROM users
     WHERE id = ? AND role = 'user'
     LIMIT 1`,
    [userId]
  );

  const user = rows[0];

  if (!user) {
    const error = new Error('User account not found');
    error.status = 404;
    throw error;
  }

  const passwordMatch = await bcrypt.compare(currentPassword, user.password_hash);

  if (!passwordMatch) {
    const error = new Error('Current password is incorrect');
    error.status = 401;
    throw error;
  }

  if (currentPassword === newPassword) {
    const error = new Error('New password must be different from your current password');
    error.status = 400;
    throw error;
  }

  const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);

  await pool.execute(
    'UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [passwordHash, user.id]
  );
  await revokeAllRefreshTokensForUser(user.id);

  return { message: 'Password updated successfully' };
}

async function getProfile(userId) {
  const [rows] = await pool.execute(
    'SELECT * FROM users WHERE id = ? AND role = ? LIMIT 1',
    [userId, 'user']
  );

  if (rows.length === 0) {
    const error = new Error('User account not found');
    error.status = 404;
    throw error;
  }

  return sanitizeUser(rows[0]);
}

async function updateProfile(userId, {
  phone,
  firstName,
  lastName,
  age,
  region,
  town,
  email,
}) {
  const [existingRows] = await pool.execute(
    'SELECT * FROM users WHERE id = ? AND role = ? LIMIT 1',
    [userId, 'user']
  );

  if (existingRows.length === 0) {
    const error = new Error('User account not found');
    error.status = 404;
    throw error;
  }

  const existingUser = existingRows[0];
  const normalizedPhone = normalizePhone(phone);

  if (normalizedPhone !== existingUser.phone) {
    const [phoneRows] = await pool.execute(
      'SELECT id FROM users WHERE phone = ? AND id != ? LIMIT 1',
      [normalizedPhone, userId]
    );

    if (phoneRows.length > 0) {
      const error = new Error('Phone number is already in use');
      error.status = 409;
      throw error;
    }
  }

  await pool.execute(
    `UPDATE users
     SET phone = ?,
         first_name = ?,
         last_name = ?,
         age = ?,
         region = ?,
         town = ?,
         email = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      normalizedPhone,
      firstName?.trim() || null,
      lastName?.trim() || null,
      age || null,
      region?.trim() || null,
      town?.trim() || null,
      email?.trim() || existingUser.email || null,
      userId,
    ]
  );

  const [rows] = await pool.execute('SELECT * FROM users WHERE id = ?', [userId]);
  return sanitizeUser(rows[0]);
}

module.exports = {
  assertPhoneNotRegistered,
  register,
  login,
  adminLogin,
  refreshSession,
  logout,
  adminForgotPassword,
  adminVerifyResetOtp,
  adminResetPassword,
  changeAdminPassword,
  changeUserPassword,
  forgotPassword,
  resetPassword,
  getProfile,
  updateProfile,
  findUserByPhone,
  findUserByEmail,
};
