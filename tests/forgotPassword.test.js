jest.mock('../src/config/db', () => ({
  query: jest.fn().mockResolvedValue([[]]),
  execute: jest.fn(),
}));
jest.mock('../src/services/otpService', () => ({ sendOtp: jest.fn().mockResolvedValue({}) }));

const request = require('supertest');
const pool = require('../src/config/db');
const otpService = require('../src/services/otpService');
const app = require('../src/server');

const NOT_REGISTERED =
  'We could not find an account with this phone number. Please check the number and try again, or register for a new account.';
const originalNodeEnv = process.env.NODE_ENV;

beforeEach(() => {
  jest.clearAllMocks();
  process.env.NODE_ENV = 'production';
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  process.env.NODE_ENV = originalNodeEnv;
  console.error.mockRestore();
});

const forgotPassword = () =>
  request(app).post('/api/auth/forgot-password').send({ phone: '0812345678' });

test.each([
  ['an unregistered number', []],
  ['an admin number', [{ id: 1, phone: '264812345678', role: 'admin' }]],
])('tells the customer no account was found for %s', async (_label, rows) => {
  pool.execute.mockResolvedValue([rows]);
  const response = await forgotPassword();

  expect(response.status).toBe(404);
  expect(response.body).toEqual({ success: false, message: NOT_REGISTERED });
  expect(otpService.sendOtp).not.toHaveBeenCalled();
});

test('sends a reset code to a registered customer', async () => {
  pool.execute.mockResolvedValue([[{ id: 2, phone: '264812345678', role: 'user' }]]);
  const response = await forgotPassword();

  expect(response.status).toBe(200);
  expect(otpService.sendOtp).toHaveBeenCalledWith('264812345678', 'password_reset');
});

test('admin password reset still does not reveal whether an account exists', async () => {
  pool.execute.mockResolvedValue([[]]);
  const response = await request(app)
    .post('/api/auth/admin/forgot-password')
    .send({ email: 'nobody@example.com' });

  expect(response.status).toBe(200);
  expect(response.body.message).toMatch(/^If an account exists/);
});
