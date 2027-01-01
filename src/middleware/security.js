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

const ONE_MINUTE_MS = 60 * 1000;

const apiLimiter = createRateLimiter({
  windowMs: config.security.rateLimit.windowMs || ONE_MINUTE_MS,
  max: config.security.rateLimit.max,
  message: 'Too many requests. Please try again in a minute.',
});

const loginLimiter = createRateLimiter({
  windowMs: config.security.loginRateLimit.windowMs || ONE_MINUTE_MS,
  max: config.security.loginRateLimit.max,
  message: 'Too many login attempts. Please try again in a minute.',
});

const registerLimiter = createRateLimiter({
  windowMs: config.security.registerRateLimit.windowMs || ONE_MINUTE_MS,
  max: config.security.registerRateLimit.max,
  message: 'Too many registration attempts. Please try again in a minute.',
});

// Kept for backward-compatible imports; login routes use loginLimiter.
const authLimiter = loginLimiter;

const otpLimiter = createRateLimiter({
  windowMs: ONE_MINUTE_MS,
  max: config.security.otpRateLimit.max,
  message: 'Too many OTP requests. Please try again in a minute.',
});

const passwordResetLimiter = createRateLimiter({
  windowMs: ONE_MINUTE_MS,
  max: config.security.passwordResetRateLimit.max,
  message: 'Too many password reset attempts. Please try again in a minute.',
});

const inquiryLimiter = createRateLimiter({
  windowMs: ONE_MINUTE_MS,
  max: config.security.inquiryRateLimit.max,
  message: 'Too many submissions. Please try again in a minute.',
});

const publicLoanFeesLimiter = createRateLimiter({
  windowMs: ONE_MINUTE_MS,
  max: parseInt(process.env.PUBLIC_LOAN_FEES_RATE_LIMIT_MAX, 10) || 60,
  message: 'Too many fee lookup requests. Please try again in a minute.',
});

const corsOptions = {
  origin(origin, callback) {
    // Browser requests always send Origin. Allow missing Origin only outside production
    // so local tooling (curl/Postman) still works during development.
    if (!origin) {
      if (config.nodeEnv === 'production') {
        callback(new Error('Not allowed by CORS'));
        return;
      }

      callback(null, true);
      return;
    }

    if (config.security.corsOrigins.includes(origin)) {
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
  crossOriginResourcePolicy: { policy: 'same-site' },
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: config.nodeEnv === 'production',
  // HTML responses stay framed-off; authenticated file streaming sets its own headers.
  frameguard: { action: 'sameorigin' },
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

  const bodyLimit = String(config.security.jsonBodyLimit || '').toLowerCase();
  if (bodyLimit.endsWith('mb') && parseInt(bodyLimit, 10) > 100) {
    throw new Error('JSON_BODY_LIMIT must be 100mb or smaller in production');
  }
}

module.exports = {
  apiLimiter,
  loginLimiter,
  registerLimiter,
  authLimiter,
  otpLimiter,
  passwordResetLimiter,
  inquiryLimiter,
  publicLoanFeesLimiter,
  corsOptions,
  helmetMiddleware,
  assertSecurityConfig,
};
