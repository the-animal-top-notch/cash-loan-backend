const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const config = require('../config');
const { normalizePhone, generatePassword } = require('../utils/helpers');
const { formatAdminRoleLabel } = require('../utils/roles');
const { sendAdminWelcomeEmail } = require('./emailService');

const SALT_ROUNDS = 12;
const ADMIN_ROLES = ['admin', 'super_admin'];

function formatAdminRecord(row) {
  return {
    id: row.id,
    email: row.email,
    phone: row.phone,
    firstName: row.first_name,
    lastName: row.last_name,
    name: `${row.first_name || ''} ${row.last_name || ''}`.trim() || row.email,
    role: row.role,
    roleLabel: formatAdminRoleLabel(row.role),
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
  };
}

async function listAdmins() {
  const [rows] = await pool.execute(
    `SELECT id, email, phone, first_name, last_name, role, is_active, created_at
     FROM users
     WHERE role IN ('admin', 'super_admin')
     ORDER BY created_at ASC`
  );

  return rows.map(formatAdminRecord);
}

async function getAdminStats() {
  const [[row]] = await pool.execute(
    `SELECT
       COALESCE(SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END), 0) AS totalAdmins,
       COALESCE(SUM(CASE WHEN role = 'super_admin' THEN 1 ELSE 0 END), 0) AS totalSuperAdmins
     FROM users
     WHERE role IN ('admin', 'super_admin')`
  );

  return {
    totalAdmins: Number(row.totalAdmins),
    totalSuperAdmins: Number(row.totalSuperAdmins),
  };
}

async function createAdmin({
  email,
  firstName,
  lastName,
  phone,
  role,
}) {
  if (!ADMIN_ROLES.includes(role)) {
    const error = new Error('Role must be admin or super_admin');
    error.status = 400;
    throw error;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const normalizedPhone = normalizePhone(phone);
  const plainPassword = generatePassword();

  const [emailRows] = await pool.execute(
    'SELECT id FROM users WHERE email = ? LIMIT 1',
    [normalizedEmail]
  );

  if (emailRows.length > 0) {
    const error = new Error('Email is already in use');
    error.status = 409;
    throw error;
  }

  const [phoneRows] = await pool.execute(
    'SELECT id FROM users WHERE phone = ? LIMIT 1',
    [normalizedPhone]
  );

  if (phoneRows.length > 0) {
    const error = new Error('Phone number is already in use');
    error.status = 409;
    throw error;
  }

  const passwordHash = await bcrypt.hash(plainPassword, SALT_ROUNDS);

  const [result] = await pool.execute(
    `INSERT INTO users (
      phone, email, password_hash, first_name, last_name,
      is_phone_verified, is_active, role
    ) VALUES (?, ?, ?, ?, ?, 1, 1, ?)`,
    [
      normalizedPhone,
      normalizedEmail,
      passwordHash,
      firstName.trim(),
      lastName.trim(),
      role,
    ]
  );

  const adminId = result.insertId;

  try {
    await sendAdminWelcomeEmail({
      to: normalizedEmail,
      firstName: firstName.trim(),
      password: plainPassword,
    });
  } catch (error) {
    await pool.execute('DELETE FROM users WHERE id = ?', [adminId]);
    console.error('Admin welcome email failed:', error);

    const emailError = new Error(
      config.nodeEnv === 'development'
        ? `Welcome email could not be sent: ${error.message}`
        : 'Welcome email could not be sent. Admin account was not created.'
    );
    emailError.status = 502;
    throw emailError;
  }

  const [rows] = await pool.execute(
    `SELECT id, email, phone, first_name, last_name, role, is_active, created_at
     FROM users WHERE id = ?`,
    [adminId]
  );

  return formatAdminRecord(rows[0]);
}

async function updateAdmin(adminId, {
  email,
  firstName,
  lastName,
  phone,
  role,
  isActive,
}, requesterId) {
  if (!ADMIN_ROLES.includes(role)) {
    const error = new Error('Role must be admin or super_admin');
    error.status = 400;
    throw error;
  }

  const [existingRows] = await pool.execute(
    `SELECT id, email, phone, role, is_active
     FROM users
     WHERE id = ? AND role IN ('admin', 'super_admin')
     LIMIT 1`,
    [adminId]
  );

  if (existingRows.length === 0) {
    const error = new Error('Admin account not found');
    error.status = 404;
    throw error;
  }

  const existing = existingRows[0];
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedPhone = normalizePhone(phone);
  const nextIsActive = typeof isActive === 'boolean' ? isActive : Boolean(existing.is_active);

  if (existing.role === 'super_admin' && role !== 'super_admin') {
    const [superAdminRows] = await pool.execute(
      `SELECT COUNT(*) AS total FROM users WHERE role = 'super_admin'`
    );

    if (Number(superAdminRows[0].total) <= 1) {
      const error = new Error(
        Number(adminId) === Number(requesterId)
          ? 'You cannot demote your own account as the last super admin'
          : 'Cannot demote the last super admin'
      );
      error.status = 400;
      throw error;
    }
  }

  if (Number(adminId) === Number(requesterId) && !nextIsActive) {
    const error = new Error('You cannot deactivate your own admin account');
    error.status = 400;
    throw error;
  }

  const [emailRows] = await pool.execute(
    'SELECT id FROM users WHERE email = ? AND id != ? LIMIT 1',
    [normalizedEmail, adminId]
  );

  if (emailRows.length > 0) {
    const error = new Error('Email is already in use');
    error.status = 409;
    throw error;
  }

  const [phoneRows] = await pool.execute(
    'SELECT id FROM users WHERE phone = ? AND id != ? LIMIT 1',
    [normalizedPhone, adminId]
  );

  if (phoneRows.length > 0) {
    const error = new Error('Phone number is already in use');
    error.status = 409;
    throw error;
  }

  await pool.execute(
    `UPDATE users
     SET email = ?, phone = ?, first_name = ?, last_name = ?, role = ?, is_active = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      normalizedEmail,
      normalizedPhone,
      firstName.trim(),
      lastName.trim(),
      role,
      nextIsActive ? 1 : 0,
      adminId,
    ]
  );

  const [rows] = await pool.execute(
    `SELECT id, email, phone, first_name, last_name, role, is_active, created_at
     FROM users WHERE id = ?`,
    [adminId]
  );

  return formatAdminRecord(rows[0]);
}

async function deleteAdmin(adminId, requesterId) {
  if (Number(adminId) === Number(requesterId)) {
    const error = new Error('You cannot delete your own admin account');
    error.status = 400;
    throw error;
  }

  const [rows] = await pool.execute(
    `SELECT id, role FROM users
     WHERE id = ? AND role IN ('admin', 'super_admin')
     LIMIT 1`,
    [adminId]
  );

  if (rows.length === 0) {
    const error = new Error('Admin account not found');
    error.status = 404;
    throw error;
  }

  const target = rows[0];

  if (target.role === 'super_admin') {
    const [superAdminRows] = await pool.execute(
      `SELECT COUNT(*) AS total FROM users WHERE role = 'super_admin'`
    );

    if (Number(superAdminRows[0].total) <= 1) {
      const error = new Error('Cannot delete the last super admin');
      error.status = 400;
      throw error;
    }
  }

  await pool.execute('DELETE FROM users WHERE id = ?', [adminId]);

  return { message: 'Admin account deleted successfully' };
}

module.exports = {
  listAdmins,
  getAdminStats,
  createAdmin,
  updateAdmin,
  deleteAdmin,
};
