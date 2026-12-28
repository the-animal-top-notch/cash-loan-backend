jest.mock('node-fetch', () => jest.fn());
jest.mock('../src/config/db', () => {
  const connection = {
    beginTransaction: jest.fn().mockResolvedValue(),
    execute: jest.fn().mockResolvedValue([{ affectedRows: 1 }]),
    commit: jest.fn().mockResolvedValue(),
    rollback: jest.fn().mockResolvedValue(),
    release: jest.fn(),
  };

  return {
    query: jest.fn().mockResolvedValue([[]]),
    execute: jest.fn().mockResolvedValue([[]]),
    getConnection: jest.fn().mockResolvedValue(connection),
  };
});

const request = require('supertest');
const fetch = require('node-fetch');
const app = require('../src/server');
const sendSms = require('../src/services/connectSMS');
const { sendLoanDecisionSms } = require('../src/services/loanNotificationService');
const { errorHandler } = require('../src/middleware/validate');

const PUBLIC_MESSAGE = 'We could not send your SMS right now. Please try again in a few minutes.';
const SMS_PASSWORD = 'test-sms-password';
const originalEnv = { ...process.env };

const smsReply = (body, { ok = true, status = 200 } = {}) => ({
  ok,
  status,
  text: async () => body,
});

// node-fetch puts the full request URL, including credentials, in its errors.
const rejectWithNetworkError = () =>
  fetch.mockImplementation(async (url) => {
    const error = new Error(`request to ${url} failed, reason: connect ECONNREFUSED`);
    error.code = 'ECONNREFUSED';
    throw error;
  });

let logged;

beforeEach(() => {
  jest.clearAllMocks();
  process.env.NODE_ENV = 'production';
  process.env.SMS_API_URL = 'https://sms.example.test/send';
  process.env.SMS_API_SENDERID = 'sender';
  process.env.SMS_API_USERNAME = 'test-sms-user';
  process.env.SMS_API_PASSWORD = SMS_PASSWORD;

  logged = [];
  ['log', 'warn', 'error'].forEach((level) => {
    jest.spyOn(console, level).mockImplementation((...args) => {
      logged.push(args.map((arg) => (arg instanceof Error ? arg.stack : String(arg))).join(' '));
    });
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  process.env = { ...originalEnv };
});

const requestOtp = () =>
  request(app)
    .post('/api/auth/send-otp')
    .send({ phone: '264812345678', purpose: 'registration' });

test('returns a clear message in production without exposing the SMS login or OTP', async () => {
  rejectWithNetworkError();
  const response = await requestOtp();
  const otp = fetch.mock.calls[0][0].searchParams.get('message').match(/code is (\d+)/)[1];
  const output = JSON.stringify(response.body) + logged.join('\n');

  expect(response.status).toBe(503);
  expect(response.body).toEqual({ success: false, message: PUBLIC_MESSAGE });
  expect(output).not.toContain(SMS_PASSWORD);
  expect(output).not.toContain(`code+is+${otp}`);
  expect(output).not.toContain(`code is ${otp}`);
  expect(logged.join('\n')).toContain('ECONNREFUSED');
});

test('does not expose the SMS login in development either', async () => {
  process.env.NODE_ENV = 'development';
  rejectWithNetworkError();
  const response = await requestOtp();

  expect(response.body.message).toBe(PUBLIC_MESSAGE);
  expect(JSON.stringify(response.body)).not.toContain(SMS_PASSWORD);
});

test.each([
  ['a rejected message', smsReply('1,Authentication failed')],
  ['an HTTP error', smsReply('0,Send successful', { ok: false, status: 502 })],
  ['an HTML error page', smsReply('<html>Service unavailable</html>')],
  ['an empty reply', smsReply('')],
])('treats %s as a failed send', async (_label, reply) => {
  fetch.mockResolvedValue(reply);

  await expect(sendSms('264812345678', 'Hello')).rejects.toMatchObject({
    status: 503,
    message: PUBLIC_MESSAGE,
  });
});

test('accepts a successful send and sets a time limit', async () => {
  fetch.mockResolvedValue(smsReply('0,Send successful\n'));

  await expect(sendSms('264812345678', 'Hello')).resolves.toBe('0,Send successful');
  expect(fetch.mock.calls[0][1].timeout).toBe(15000);
});

test('an SMS failure does not stop a loan decision', async () => {
  rejectWithNetworkError();

  await expect(
    sendLoanDecisionSms({ phone: '264812345678', loan_amount: 5000 }, 'approved')
  ).resolves.toBeUndefined();
});

test('other server errors stay hidden in production', () => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  errorHandler(new Error('SELECT failed on users'), {}, res, jest.fn());

  expect(res.status).toHaveBeenCalledWith(500);
  expect(res.json).toHaveBeenCalledWith({ success: false, message: 'Internal server error' });
});
