const { generateOtp, hashOtp, timingSafeEqualString, isValidPhone, normalizePhone, formatPhoneForSms } = require('../src/utils/helpers');
const { validatePasswordStrength } = require('../src/utils/passwordPolicy');
const { assertSecurityConfig } = require('../src/middleware/security');
const config = require('../src/config');

describe('security helpers', () => {
  test('generateOtp uses fixed width numeric codes', () => {
    for (let index = 0; index < 20; index += 1) {
      const code = generateOtp(6);
      expect(code).toMatch(/^\d{6}$/);
    }
  });

  test('hashOtp is deterministic and not reversible plaintext', () => {
    const hashed = hashOtp('123456');
    expect(hashed).toHaveLength(64);
    expect(hashed).not.toBe('123456');
    expect(timingSafeEqualString(hashed, hashOtp('123456'))).toBe(true);
    expect(timingSafeEqualString(hashed, hashOtp('000000'))).toBe(false);
  });

  test('phone numbers starting with +2648 or 2648 are valid and match local numbers', () => {
    expect(isValidPhone('+264812345678')).toBe(true);
    expect(isValidPhone('264812345678')).toBe(true);
    expect(isValidPhone('+264 81 234 5678')).toBe(true);
    expect(isValidPhone('264 81 234 5678')).toBe(true);
    expect(isValidPhone('0812345678')).toBe(true);

    expect(normalizePhone('+264 81 234 5678')).toBe('264812345678');
    expect(normalizePhone('264812345678')).toBe('264812345678');
    expect(normalizePhone('0812345678')).toBe('264812345678');
    expect(formatPhoneForSms('+264812345678')).toBe('0812345678');
  });

  test('password policy requires mixed complexity', () => {
    expect(validatePasswordStrength('short')).toMatch(/at least 8/i);
    expect(validatePasswordStrength('alllowercase1')).toMatch(/uppercase/i);
    expect(validatePasswordStrength('ALLUPPERCASE1')).toMatch(/lowercase/i);
    expect(validatePasswordStrength('NoNumberHere')).toMatch(/number/i);
    expect(validatePasswordStrength('ValidPass1')).toBeNull();
  });

  test('production security config rejects weak secrets', () => {
    const originalEnv = config.nodeEnv;
    const originalSecret = config.jwt.secret;

    config.nodeEnv = 'production';
    config.jwt.secret = 'dev-secret-change-in-production';

    expect(() => assertSecurityConfig()).toThrow(/JWT_SECRET/);

    config.nodeEnv = originalEnv;
    config.jwt.secret = originalSecret;
  });
});
