const pool = require('../config/db');
const { hashToken } = require('../utils/fileSecurity');
const { signRefreshToken, verifyToken } = require('../middleware/auth');
const config = require('../config');

function getRefreshExpiryDate() {
  const expiresAt = new Date();
  const refreshExpiresIn = config.jwt.refreshExpiresIn || '10m';
  const match = /^(\d+)([smhd])$/i.exec(String(refreshExpiresIn).trim());

  if (!match) {
    expiresAt.setMinutes(expiresAt.getMinutes() + 10);
    return expiresAt;
  }

  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();

  if (unit === 's') {
    expiresAt.setSeconds(expiresAt.getSeconds() + amount);
  } else if (unit === 'm') {
    expiresAt.setMinutes(expiresAt.getMinutes() + amount);
  } else if (unit === 'h') {
    expiresAt.setHours(expiresAt.getHours() + amount);
  } else {
    expiresAt.setDate(expiresAt.getDate() + amount);
  }

  return expiresAt;
}

async function persistRefreshToken(userId, refreshToken) {
  const tokenHash = hashToken(refreshToken);
  const expiresAt = getRefreshExpiryDate();

  await pool.execute(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES (?, ?, ?)`,
    [userId, tokenHash, expiresAt]
  );

  return tokenHash;
}

async function revokeRefreshToken(refreshToken, { replacedByHash = null } = {}) {
  if (!refreshToken) {
    return;
  }

  const tokenHash = hashToken(refreshToken);

  await pool.execute(
    `UPDATE refresh_tokens
     SET revoked_at = CURRENT_TIMESTAMP,
         replaced_by_hash = COALESCE(?, replaced_by_hash)
     WHERE token_hash = ? AND revoked_at IS NULL`,
    [replacedByHash, tokenHash]
  );
}

async function revokeAllRefreshTokensForUser(userId) {
  await pool.execute(
    `UPDATE refresh_tokens
     SET revoked_at = CURRENT_TIMESTAMP
     WHERE user_id = ? AND revoked_at IS NULL`,
    [userId]
  );
}

async function assertRefreshTokenActive(refreshToken) {
  const decoded = verifyToken(refreshToken);

  if (decoded.type !== 'refresh') {
    const error = new Error('Invalid or expired refresh token');
    error.status = 401;
    throw error;
  }

  const tokenHash = hashToken(refreshToken);
  const [rows] = await pool.execute(
    `SELECT id, user_id, expires_at, revoked_at
     FROM refresh_tokens
     WHERE token_hash = ?
     LIMIT 1`,
    [tokenHash]
  );

  const record = rows[0];

  if (!record || record.revoked_at || new Date(record.expires_at) < new Date()) {
    const error = new Error('Invalid or expired refresh token');
    error.status = 401;
    throw error;
  }

  if (Number(record.user_id) !== Number(decoded.userId)) {
    const error = new Error('Invalid or expired refresh token');
    error.status = 401;
    throw error;
  }

  return decoded;
}

async function issueTrackedRefreshToken(payload) {
  const refreshToken = signRefreshToken(payload);
  await persistRefreshToken(payload.userId, refreshToken);
  return refreshToken;
}

async function rotateRefreshToken(oldRefreshToken, payload) {
  const nextRefreshToken = signRefreshToken(payload);
  const nextHash = hashToken(nextRefreshToken);
  await persistRefreshToken(payload.userId, nextRefreshToken);
  await revokeRefreshToken(oldRefreshToken, { replacedByHash: nextHash });
  return nextRefreshToken;
}

module.exports = {
  persistRefreshToken,
  revokeRefreshToken,
  revokeAllRefreshTokensForUser,
  assertRefreshTokenActive,
  issueTrackedRefreshToken,
  rotateRefreshToken,
};
