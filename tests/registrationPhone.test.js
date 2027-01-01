jest.mock('../src/config/db', () => ({
  query: jest.fn().mockResolvedValue([[]]),
  execute: jest.fn(),
}));
jest.mock('../src/services/otpService', () => ({
  sendOtp: jest.fn().mockResolvedValue({}),
  consumeVerifiedOtp: jest.fn(),
}));

const request = require('supertest');
const pool = require('../src/config/db');
const otpService = require('../src/services/otpService');
const authService = require('../src/services/authService');
const app = require('../src/server');

const ALREADY_REGISTERED =
  'An account with this phone number already exists. Please sign in, or use Forgot Password on the sign-in page if you cannot remember your password.';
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

const sendCode = () =>
  request(app)
    .post('/api/auth/send-otp')
    .send({ phone: '0812345678', purpose: 'registration' });

test('tells an existing customer before any SMS is sent', async () => {
  pool.execute
    .mockResolvedValueOnce([[]])
    .mockResolvedValueOnce([[{ id: 2, phone: '264812345678', role: 'user' }]]);
  const response = await sendCode();

  expect(response.status).toBe(409);
  expect(response.body).toEqual({ success: false, message: ALREADY_REGISTERED });
  expect(pool.execute.mock.calls[1][1]).toEqual(['264812345678']);
  expect(otpService.sendOtp).not.toHaveBeenCalled();
});

test('sends a code to a new number', async () => {
  pool.execute.mockResolvedValue([[]]);
  const response = await sendCode();

  expect(response.status).toBe(200);
  expect(otpService.sendOtp).toHaveBeenCalledTimes(1);
});

test('still checks the number when the account is created', async () => {
  pool.execute.mockResolvedValue([[{ id: 2, phone: '264812345678', role: 'user' }]]);

  await expect(
    authService.register({ phone: '0812345678', password: 'password123', otp: '123456' })
  ).rejects.toMatchObject({ status: 409, message: ALREADY_REGISTERED });
  expect(otpService.consumeVerifiedOtp).not.toHaveBeenCalled();
});
