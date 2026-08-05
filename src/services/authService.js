const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { issueAuthTokens, verifyToken } = require('../middleware/auth');
const { normalizePhone } = require('../utils/helpers');
const { isAdminRole } = require('../utils/roles');
const otpService = require('./otpService');

const SALT_ROUNDS = 12;

function sanitizeUser(user) {
  return {
    id: user.id,
    phone: user.phone,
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

async function register({
  phone,
  password,
  otp,
  firstName,
  lastName,
  email,
  username,
  age,
  region,
  town,
}) {
  const normalizedPhone = normalizePhone(phone);

  const existing = await findUserByPhone(normalizedPhone);
  if (existing) {
    const error = new Error('Phone number already registered');
    error.status = 409;
    throw error;
  }

  if (username) {
    const [usernameRows] = await pool.execute(
      'SELECT id FROM users WHERE username = ? LIMIT 1',
      [username.trim()]
    );
    if (usernameRows.length > 0) {
      const error = new Error('Username already taken');
      error.status = 409;
      throw error;
    }
  }

  await otpService.consumeVerifiedOtp(normalizedPhone, otp, 'registration');

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

  const [result] = await pool.execute(
    `INSERT INTO users (
      phone, email, password_hash, first_name, last_name,
      username, age, region, town, is_phone_verified
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [
      normalizedPhone,
      email || null,
      passwordHash,
      firstName || null,
      lastName || null,
      username?.trim() || null,
      age || null,
      region || null,
      town || null,
    ]
  );

  const [rows] = await pool.execute('SELECT * FROM users WHERE id = ?', [result.insertId]);
  const user = rows[0];
  const tokens = issueAuthTokens({ userId: user.id, phone: user.phone, role: user.role || 'user' });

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

  const tokens = issueAuthTokens({ userId: user.id, phone: user.phone, role: user.role || 'user' });

  return { user: sanitizeUser(user), ...tokens };
}

async function forgotPassword(phone) {
  const user = await findUserByPhone(phone);

  if (!user) {
    const error = new Error('No account found with this phone number');
    error.status = 404;
    throw error;
  }

  if (isAdminRole(user.role)) {
    const error = new Error('Please use the admin password reset page');
    error.status = 403;
    throw error;
  }

  return otpService.sendOtp(user.phone, 'password_reset');
}

async function resetPassword({ phone, otp, newPassword }) {
  const normalizedPhone = normalizePhone(phone);
  const user = await findUserByPhone(normalizedPhone);

  if (!user) {
    const error = new Error('No account found with this phone number');
    error.status = 404;
    throw error;
  }

  await otpService.consumeVerifiedOtp(normalizedPhone, otp, 'password_reset');

  const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);

  await pool.execute(
    'UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [passwordHash, user.id]
  );

  return { message: 'Password reset successfully' };
}

async function adminForgotPassword(email) {
  const user = await findUserByEmail(email);

  if (!user || !isAdminRole(user.role)) {
    const error = new Error('No admin account found with this email');
    error.status = 404;
    throw error;
  }

  const result = await otpService.sendOtp(user.phone, 'password_reset');

  return {
    ...result,
    email: user.email,
  };
}

async function adminVerifyResetOtp(email, otp) {
  const user = await findUserByEmail(email);

  if (!user || !isAdminRole(user.role)) {
    const error = new Error('No admin account found with this email');
    error.status = 404;
    throw error;
  }

  return otpService.verifyOtp(user.phone, otp, 'password_reset');
}

async function adminResetPassword({ email, otp, newPassword }) {
  const user = await findUserByEmail(email);

  if (!user || !isAdminRole(user.role)) {
    const error = new Error('No admin account found with this email');
    error.status = 404;
    throw error;
  }

  await otpService.consumeVerifiedOtp(user.phone, otp, 'password_reset');

  const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);

  await pool.execute(
    'UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [passwordHash, user.id]
  );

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

  const tokens = issueAuthTokens({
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
    decoded = verifyToken(refreshToken);
  } catch (error) {
    const expired = error.name === 'TokenExpiredError';
    const refreshError = new Error(
      expired
        ? 'Session expired. Please sign in again.'
        : 'Invalid or expired refresh token'
    );
    refreshError.status = 401;
    throw refreshError;
  }

  if (decoded.type !== 'refresh') {
    const error = new Error('Invalid or expired refresh token');
    error.status = 401;
    throw error;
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

  const tokens = issueAuthTokens(tokenPayload);

  return { user: sanitizeUser(user), ...tokens };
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

  return { message: 'Password updated successfully' };
}

module.exports = {
  register,
  login,
  adminLogin,
  refreshSession,
  adminForgotPassword,
  adminVerifyResetOtp,
  adminResetPassword,
  changeAdminPassword,
  forgotPassword,
  resetPassword,
  findUserByPhone,
  findUserByEmail,
};
