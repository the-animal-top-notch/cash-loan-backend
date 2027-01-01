jest.mock('../src/config/db', () => ({
  query: jest.fn().mockResolvedValue([[]]),
  execute: jest.fn(),
}));
jest.mock('../src/services/otpService', () => ({
  sendOtp: jest.fn().mockResolvedValue({}),
  verifyOtp: jest.fn(),
}));

const request = require('supertest');
const pool = require('../src/config/db');
const otpService = require('../src/services/otpService');
const app = require('../src/server');

const MAINTENANCE_ON = [[{ setting_value: '1' }]];
const MAINTENANCE_MESSAGE = "The site is under maintenance. Please contact us on What's App.";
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

test('site status reports maintenance when the setting is on', async () => {
  pool.execute.mockResolvedValueOnce(MAINTENANCE_ON);

  const response = await request(app).get('/api/site-status');

  expect(response.status).toBe(200);
  expect(response.body).toEqual({
    success: true,
    data: { maintenanceMode: true, message: MAINTENANCE_MESSAGE },
  });
});

test('registration is blocked while the site is under maintenance', async () => {
  pool.execute.mockResolvedValueOnce(MAINTENANCE_ON);

  const response = await request(app)
    .post('/api/auth/send-otp')
    .send({ phone: '0812345678', purpose: 'registration' });

  expect(response.status).toBe(503);
  expect(response.body).toEqual({ success: false, message: MAINTENANCE_MESSAGE });
  expect(otpService.sendOtp).not.toHaveBeenCalled();
});

test('client forgot-password is blocked while the site is under maintenance', async () => {
  pool.execute.mockResolvedValueOnce(MAINTENANCE_ON);

  const response = await request(app)
    .post('/api/auth/forgot-password')
    .send({ phone: '0812345678' });

  expect(response.status).toBe(503);
  expect(response.body).toEqual({ success: false, message: MAINTENANCE_MESSAGE });
  expect(otpService.sendOtp).not.toHaveBeenCalled();
});

test('client login codes still send while the site is under maintenance', async () => {
  pool.execute.mockResolvedValueOnce(MAINTENANCE_ON);

  const response = await request(app)
    .post('/api/auth/send-otp')
    .send({ phone: '0812345678', purpose: 'login' });

  expect(response.status).toBe(200);
  expect(otpService.sendOtp).toHaveBeenCalledTimes(1);
});

test('admin forgot-password stays available while the site is under maintenance', async () => {
  pool.execute.mockResolvedValue([[]]);

  const response = await request(app)
    .post('/api/auth/admin/forgot-password')
    .send({ email: 'nobody@example.com' });

  expect(response.status).toBe(200);
  expect(otpService.sendOtp).not.toHaveBeenCalled();
});
