jest.mock('../src/config/db', () => ({ execute: jest.fn() }));
jest.mock('../src/services/loanNotificationService', () => ({
  sendLoanDecisionSms: jest.fn(),
  sendLoanPaidOutSms: jest.fn(),
}));

const pool = require('../src/config/db');
const adminService = require('../src/services/adminService');
const dashboardService = require('../src/services/dashboardService');
const { sendLoanDecisionSms } = require('../src/services/loanNotificationService');
const { createLoanRules } = require('../src/validators/adminValidators');
const { acceptLoanOfferRules } = require('../src/validators/dashboardValidators');
const { validationResult } = require('express-validator');

const clientRow = {
  id: 7,
  first_name: 'Anna',
  last_name: 'Shilongo',
  phone: '264811111111',
  email: null,
  username: null,
};

const offerRow = {
  id: 21,
  user_id: 7,
  loan_amount: '3000.00',
  repayment_term_months: 1,
  interest_amount: '900.00',
  namfisa_fee: '30.90',
  total_repayable: '3930.90',
  monthly_payment: '3930.90',
  loan_purpose: 'Personal Loan',
  payout_method: 'eft',
  application_documents: null,
  created_by_admin: 1,
  status: 'awaiting_acceptance',
  decision_reason: null,
  deduction_dates: JSON.stringify(['2027-02-01']),
  proof_of_payment_path: null,
  is_emergency: 0,
  emergency_note: null,
  created_at: '2027-01-01T10:00:00.000Z',
  ...clientRow,
  first_name: 'Anna',
  last_name: 'Shilongo',
};

function mockCreateQueries() {
  pool.execute.mockImplementation(async (sql) => {
    if (sql.includes('SELECT is_active')) {
      return [[{ is_active: 1 }]];
    }
    if (sql.includes("role = 'user'") && sql.includes('WHERE id = ?')) {
      return [[clientRow]];
    }
    if (sql.includes('is_loan_blocked')) {
      return [[{ is_loan_blocked: 0, loan_block_reason: null }]];
    }
    if (sql.includes('COUNT(*)')) {
      return [[{ total: 0 }]];
    }
    if (sql.includes("status IN") && sql.includes('FROM loan_applications')) {
      return [[]];
    }
    if (sql.includes("status IN ('approved', 'active')")) {
      return [[]];
    }
    if (sql.includes('FROM loan_payments')) {
      return [[{ total: 0 }]];
    }
    if (sql.includes('namfisa_fee_rate')) {
      return [[{ setting_value: '0.0103' }]];
    }
    if (sql.includes('available_to_loan')) {
      return [[{ setting_value: '500000' }]];
    }
    if (sql.includes('INSERT INTO loan_applications')) {
      return [{ insertId: 21 }];
    }
    if (sql.includes('FROM loan_applications la')) {
      return [[offerRow]];
    }
    return [[]];
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

async function validate(rules, body) {
  const req = { body: { ...body } };
  for (const rule of rules) {
    await rule.run(req);
  }
  return validationResult(req).array().map((error) => error.msg);
}

test('creates a loan attached to the client and waiting for acceptance', async () => {
  mockCreateQueries();

  const documents = {
    certifiedId: { name: 'id.pdf', path: '/uploads/loan-documents/7/1/certifiedId.pdf' },
    bankStatement: { name: 'bank.pdf', path: '/uploads/loan-documents/7/1/bankStatement.pdf' },
    payslip: { name: 'pay.pdf', path: '/uploads/loan-documents/7/1/payslip.pdf' },
  };

  const application = await adminService.createLoanForUser({
    userId: 7,
    loanAmount: 3000,
    monthlySalary: 12000,
    payoutMethod: 'eft',
    documents,
    firstDeductionDate: '2027-02-01',
  });

  const insertCall = pool.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO loan_applications'));

  expect(insertCall[0]).toContain("'awaiting_acceptance'");
  expect(insertCall[0]).toContain('created_by_admin');
  expect(insertCall[1][0]).toBe(7);
  expect(insertCall[1][1]).toBe(3000);
  expect(insertCall[1]).toContain(JSON.stringify(documents));
  expect(insertCall[1]).toContain(JSON.stringify(['2027-02-01']));
  expect(application.status).toBe('awaiting_acceptance');
  expect(application.createdByAdmin).toBe(true);
  expect(application.displayStatus).toBe('Awaiting Acceptance');
  expect(sendLoanDecisionSms).not.toHaveBeenCalled();
});

test('refuses a loan when the client already has an application waiting', async () => {
  mockCreateQueries();
  pool.execute.mockImplementation(async (sql, params) => {
    if (sql.includes('SELECT is_active')) {
      return [[{ is_active: 1 }]];
    }
    if (sql.includes('is_loan_blocked')) {
      return [[{ is_loan_blocked: 0, loan_block_reason: null }]];
    }
    if (sql.includes("role = 'user'") && sql.includes('WHERE id = ?')) {
      return [[clientRow]];
    }
    if (sql.includes('status IN') && sql.includes('FROM loan_applications')) {
      return [[{ id: 4, status: 'awaiting_acceptance' }]];
    }
    return [[]];
  });

  await expect(
    adminService.createLoanForUser({
      userId: 7,
      loanAmount: 3000,
      monthlySalary: 12000,
      payoutMethod: 'eft',
      documents: {
        certifiedId: { name: 'id.pdf', path: '/uploads/loan-documents/7/1/certifiedId.pdf' },
        bankStatement: { name: 'bank.pdf', path: '/uploads/loan-documents/7/1/bankStatement.pdf' },
        payslip: { name: 'pay.pdf', path: '/uploads/loan-documents/7/1/payslip.pdf' },
      },
    })
  ).rejects.toMatchObject({ status: 409 });

  expect(pool.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO loan_applications'))).toBe(false);
});

test('does not send an SMS when an admin cancels a loan before the client accepts', async () => {
  pool.execute.mockImplementation(async (sql) => {
    if (sql.includes('SELECT id, user_id, status')) {
      return [[{
        id: 21,
        user_id: 7,
        status: 'awaiting_acceptance',
        repayment_term_months: 1,
        deduction_dates: null,
        loan_amount: '3000.00',
        proof_of_payment_path: null,
      }]];
    }
    if (sql.startsWith('UPDATE loan_applications') || sql.includes('UPDATE loan_applications')) {
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('FROM loan_applications la')) {
      return [[{ ...offerRow, status: 'rejected', decision_reason: 'Created in error' }]];
    }
    if (sql.includes('FROM loan_payments')) {
      return [[]];
    }
    return [[]];
  });

  await adminService.updateApplicationStatus(21, 'rejected', 'Created in error');

  expect(sendLoanDecisionSms).not.toHaveBeenCalled();
});

test('refuses to approve a loan the client has not accepted', async () => {
  pool.execute.mockResolvedValueOnce([[{
    id: 21,
    user_id: 7,
    status: 'awaiting_acceptance',
    repayment_term_months: 1,
    deduction_dates: null,
    loan_amount: '3000.00',
    proof_of_payment_path: null,
  }]]);

  await expect(
    adminService.updateApplicationStatus(21, 'approved', '', ['2027-02-01'])
  ).rejects.toMatchObject({ status: 409 });
  expect(sendLoanDecisionSms).not.toHaveBeenCalled();
});

test('client acceptance approves the admin-created loan without an SMS', async () => {
  const documents = {
    certifiedId: { name: 'id.pdf', path: '/uploads/loan-documents/7/1/certifiedId.pdf' },
    bankStatement: { name: 'bank.pdf', path: '/uploads/loan-documents/7/1/bankStatement.pdf' },
    payslip: { name: 'pay.pdf', path: '/uploads/loan-documents/7/1/payslip.pdf' },
  };

  pool.execute.mockImplementation(async (sql) => {
    if (sql.includes('WHERE id = ? AND user_id = ?')) {
      return [[{
        ...offerRow,
        status: 'awaiting_acceptance',
        application_documents: JSON.stringify(documents),
      }]];
    }
    if (sql.includes('SELECT is_active')) {
      return [[{ is_active: 1 }]];
    }
    if (sql.includes('is_loan_blocked')) {
      return [[{ is_loan_blocked: 0, loan_block_reason: null }]];
    }
    if (sql.includes('COUNT(*)')) {
      return [[{ total: 0 }]];
    }
    if (sql.includes('SELECT id FROM loan_payments')) {
      return [[]];
    }
    if (sql.includes('FROM loan_payments')) {
      return [[{ total: 0 }]];
    }
    if (sql.includes('namfisa_fee_rate')) {
      return [[{ setting_value: '0.0103' }]];
    }
    if (sql.includes('available_to_loan') || sql.includes('total_lending_pool')) {
      return [[{ setting_value: '500000' }]];
    }
    if (sql.includes('INSERT INTO system_settings') || sql.includes('DELETE FROM system_settings')) {
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('UPDATE loan_applications')) {
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('INSERT INTO loan_payments')) {
      return [{ insertId: 1 }];
    }
    if (sql.includes('SELECT * FROM loan_applications WHERE id = ?')) {
      return [[{
        ...offerRow,
        status: 'approved',
        application_documents: JSON.stringify(documents),
      }]];
    }
    return [[]];
  });

  const application = await dashboardService.acceptLoanOffer(7, 21, {});

  expect(application.status).toBe('approved');
  expect(application.displayStatus).toBe('Approved');
  expect(sendLoanDecisionSms).not.toHaveBeenCalled();
  expect(pool.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO loan_payments'))).toBe(true);
});

test('validates the admin loan form and the client salary on acceptance', async () => {
  expect(await validate(createLoanRules, {
    userId: 7,
    monthlySalary: 12000,
    loanAmount: 3000,
    payoutMethod: 'eft',
    firstDeductionDate: '2027-02-01',
  })).toEqual([]);
  expect(await validate(createLoanRules, { loanAmount: 3000, payoutMethod: 'eft' })).toEqual(
    expect.arrayContaining([
      'Choose a client for this loan',
      'Monthly salary is required and must be greater than 0',
      'Set the Month 1 deduction date',
    ])
  );
  expect(await validate(acceptLoanOfferRules, {})).toEqual([]);
  expect(await validate(acceptLoanOfferRules, { monthlySalary: 0 })).toEqual([]);
});
