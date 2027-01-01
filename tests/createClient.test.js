jest.mock('../src/config/db', () => ({ execute: jest.fn() }));
jest.mock('bcryptjs', () => ({ hash: jest.fn().mockResolvedValue('hashed-password') }));

const pool = require('../src/config/db');
const adminService = require('../src/services/adminService');
const { createClientRules } = require('../src/validators/adminValidators');
const { validationResult } = require('express-validator');

const validClient = {
  phone: '0812345678',
  password: 'Welcome123',
  firstName: ' Anna ',
  lastName: 'Shilongo',
  age: '34',
  region: 'Khomas',
  town: 'Windhoek',
};

beforeEach(() => {
  jest.clearAllMocks();
});

async function validate(body) {
  const req = { body: { ...body } };
  for (const rule of createClientRules) {
    await rule.run(req);
  }
  return { errors: validationResult(req).array().map((e) => e.msg), body: req.body };
}

test('creates a verified customer account with a hashed password', async () => {
  pool.execute
    .mockResolvedValueOnce([[]])
    .mockResolvedValueOnce([{ insertId: 42 }]);

  const client = await adminService.createClient(validClient);
  const [insertSql, insertParams] = pool.execute.mock.calls[1];

  expect(insertSql).toContain("'user'");
  expect(insertParams).toEqual([
    '264812345678',
    '264812345678',
    'hashed-password',
    'Anna',
    'Shilongo',
    34,
    'Khomas',
    'Windhoek',
  ]);
  expect(client).toMatchObject({
    id: 42,
    name: 'Anna Shilongo',
    phone: '264812345678',
    isLoanBlocked: false,
  });
  expect(JSON.stringify(client)).not.toContain('Welcome123');
});

test('refuses a phone number that already has an account', async () => {
  pool.execute.mockResolvedValueOnce([[{ id: 7 }]]);

  await expect(adminService.createClient(validClient)).rejects.toMatchObject({ status: 409 });
  expect(pool.execute).toHaveBeenCalledTimes(1);
});

test('accepts a complete client and normalises the phone number', async () => {
  const { errors, body } = await validate(validClient);

  expect(errors).toEqual([]);
  expect(body.phone).toBe('264812345678');
});

test.each([
  [{ age: '17' }, 'Age must be between 18 and 120'],
  [{ password: 'weakpass' }, 'Password must include at least one uppercase letter'],
  [{ region: '' }, 'Region is required'],
  [{ phone: '12345' }, 'Enter a valid phone number, such as 0812345678, 264812345678, or +264812345678'],
])('rejects invalid client details %o', async (change, message) => {
  const { errors } = await validate({ ...validClient, ...change });

  expect(errors).toContain(message);
});
