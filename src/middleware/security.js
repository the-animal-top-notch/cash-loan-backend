const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const config = require('../config');

function createRateLimiter({ windowMs, max, message }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      message,
    },
  });
}

const apiLimiter = createRateLimiter({
  windowMs: config.security.rateLimit.windowMs,
  max: config.security.rateLimit.max,
  message: 'Too many requests. Please try again later.',
});

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: config.security.authRateLimit.max,
  message: 'Too many login attempts. Please try again in 15 minutes.',
});

const otpLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: config.security.otpRateLimit.max,
  message: 'Too many OTP requests. Please try again later.',
});

const passwordResetLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: config.security.passwordResetRateLimit.max,
  message: 'Too many password reset attempts. Please try again later.',
});

const inquiryLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: config.security.inquiryRateLimit.max,
  message: 'Too many submissions. Please try again later.',
});

const corsOptions = {
  origin(origin, callback) {
    if (!origin || config.security.corsOrigins.includes(origin)) {
      callback(null, true);
      return;
    }

    callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
};

const helmetMiddleware = helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: config.nodeEnv === 'production',
});

function assertSecurityConfig() {
  if (config.nodeEnv !== 'production') {
    return;
  }

  if (!config.jwt.secret || config.jwt.secret.includes('dev-secret') || config.jwt.secret.length < 32) {
    throw new Error('JWT_SECRET must be set to a strong random value in production');
  }

  if (config.security.corsOrigins.length === 0) {
    throw new Error('CORS_ORIGIN must be configured in production');
  }
}

module.exports = {
  apiLimiter,
  authLimiter,
  otpLimiter,
  passwordResetLimiter,
  inquiryLimiter,
  corsOptions,
  helmetMiddleware,
  assertSecurityConfig,
};
