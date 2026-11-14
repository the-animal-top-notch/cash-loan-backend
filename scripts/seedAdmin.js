require('dotenv').config();
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');

const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || 'admin@example.com';
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || '';
const ADMIN_PHONE = process.env.SEED_ADMIN_PHONE || '264000000001';

async function seedAdmin() {
  if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12) {
    throw new Error(
      'Set SEED_ADMIN_PASSWORD in .env to a strong password (at least 12 characters) before seeding'
    );
  }

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });

  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 12);

  await connection.execute(
    `INSERT INTO users (
      phone, email, password_hash, first_name, last_name,
      is_phone_verified, is_active, role
    ) VALUES (?, ?, ?, ?, ?, 1, 1, 'super_admin')
    ON DUPLICATE KEY UPDATE
      email = VALUES(email),
      password_hash = VALUES(password_hash),
      first_name = VALUES(first_name),
      last_name = VALUES(last_name),
      role = 'super_admin',
      is_active = 1`,
    [ADMIN_PHONE, ADMIN_EMAIL, passwordHash, 'System', 'Admin']
  );

  await connection.end();
  console.log(`Super admin seeded: ${ADMIN_EMAIL}`);
}

seedAdmin().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
