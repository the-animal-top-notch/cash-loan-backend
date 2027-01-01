require('dotenv').config();

function parseCsv(value, fallback = []) {
  if (!value?.trim()) {
    return fallback;
  }

  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

module.exports = {
  port: parseInt(process.env.PORT, 10) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT, 10) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'cash_loan',
  },
  jwt: {
    secret: process.env.JWT_SECRET || 'dev-secret-change-in-production',
    expiresIn: process.env.JWT_EXPIRES_IN || '5m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '10m',
  },
  otp: {
    expiryMinutes: parseInt(process.env.OTP_EXPIRY_MINUTES, 10) || 10,
    length: parseInt(process.env.OTP_LENGTH, 10) || 6,
    maxAttempts: parseInt(process.env.OTP_MAX_ATTEMPTS, 10) || 5,
  },
  smtp: {
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: parseInt(process.env.SMTP_PORT, 10) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USERNAME || process.env.USERNAME || '',
    pass: process.env.SMTP_PASSWORD || process.env.PASSWORD || '',
    from: process.env.SMTP_FROM || process.env.SMTP_USERNAME || process.env.USERNAME || '',
  },
  app: {
    adminLoginUrl: process.env.ADMIN_LOGIN_URL || 'http://localhost:3000/admin/login',
    supportEmail: process.env.SUPPORT_EMAIL || process.env.SMTP_FROM || process.env.SMTP_USERNAME || '',
  },
  security: {
    corsOrigins: parseCsv(process.env.CORS_ORIGIN, [
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'https://instantpathloans.com',
    ]),
    rateLimit: {
      // Default: 100 requests per minute for general API traffic
      windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS, 10) || 60 * 1000,
      max: parseInt(process.env.RATE_LIMIT_MAX, 10) || 100,
    },
    loginRateLimit: {
      // Login endpoints: 10 requests per minute
      windowMs: parseInt(process.env.LOGIN_RATE_LIMIT_WINDOW_MS, 10) || 60 * 1000,
      max: parseInt(process.env.LOGIN_RATE_LIMIT_MAX, 10) || 10,
    },
    authRateLimit: {
      max: parseInt(process.env.AUTH_RATE_LIMIT_MAX, 10) || 10,
    },
    registerRateLimit: {
      // Registration: 10 requests per minute
      windowMs: parseInt(process.env.REGISTER_RATE_LIMIT_WINDOW_MS, 10) || 60 * 1000,
      max: parseInt(process.env.REGISTER_RATE_LIMIT_MAX, 10) || 10,
    },
    otpRateLimit: {
      // OTP send/verify: 5 requests per minute
      max: parseInt(process.env.OTP_RATE_LIMIT_MAX, 10) || 5,
    },
    passwordResetRateLimit: {
      // Forgot/reset password: 10 requests per minute
      max: parseInt(process.env.PASSWORD_RESET_RATE_LIMIT_MAX, 10) || 10,
    },
    inquiryRateLimit: {
      max: parseInt(process.env.INQUIRY_RATE_LIMIT_MAX, 10) || 100,
    },
    jsonBodyLimit: process.env.JSON_BODY_LIMIT || '100mb',
  },
};
