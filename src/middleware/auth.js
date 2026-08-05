const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const config = require('../config');
const { isAdminRole } = require('../utils/roles');

function signAccessToken(payload) {
  return jwt.sign(
    { ...payload, type: 'access' },
    config.jwt.secret,
    { expiresIn: config.jwt.expiresIn }
  );
}

function signRefreshToken(payload) {
  return jwt.sign(
    { ...payload, type: 'refresh' },
    config.jwt.secret,
    { expiresIn: config.jwt.refreshExpiresIn }
  );
}

function signToken(payload) {
  return signAccessToken(payload);
}

function issueAuthTokens(payload) {
  return {
    token: signAccessToken(payload),
    refreshToken: signRefreshToken(payload),
  };
}

function verifyToken(token) {
  return jwt.verify(token, config.jwt.secret);
}

async function authMiddleware(req, res, next) {
  const header = req.headers.authorization;

  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required',
    });
  }

  const token = header.slice(7);

  try {
    const decoded = verifyToken(token);

    if (decoded.type && decoded.type !== 'access') {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired token',
      });
    }

    const [rows] = await pool.execute(
      'SELECT id, phone, role, is_active FROM users WHERE id = ? LIMIT 1',
      [decoded.userId]
    );

    if (rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'Account no longer exists',
      });
    }

    const user = rows[0];

    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        message: 'Account is deactivated',
      });
    }

    if (decoded.role !== user.role) {
      return res.status(401).json({
        success: false,
        message: 'Session expired. Please sign in again.',
      });
    }

    req.user = {
      userId: user.id,
      phone: user.phone,
      role: user.role,
      isActive: Boolean(user.is_active),
    };

    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        message: 'Access token expired',
      });
    }

    return res.status(401).json({
      success: false,
      message: 'Invalid or expired token',
    });
  }
}

function requireUserMiddleware(req, res, next) {
  if (isAdminRole(req.user?.role)) {
    return res.status(403).json({
      success: false,
      message: 'This action is only available to customer accounts',
    });
  }

  next();
}

module.exports = {
  signToken,
  signAccessToken,
  signRefreshToken,
  issueAuthTokens,
  verifyToken,
  authMiddleware,
  requireUserMiddleware,
};
