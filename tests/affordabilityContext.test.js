jest.mock('../src/config/db', () => ({ execute: jest.fn() }));

const pool = require('../src/config/db');
const adminService = require('../src/services/adminService');

const applicationRow = (id, userId) => ({
  id,
  user_id: userId,
  status: 'submitted',
  loan_amount: '3000.00',
  repayment_term_months: 1,
  interest_amount: '900.00',
  namfisa_fee: '30.00',
  total_repayable: '3930.00',
  monthly_payment: '3930.00',
  first_name: 'Test',
  last_name: 'Customer',
});

beforeEach(() => {
  jest.clearAllMocks();
  pool.execute.mockImplementation(async (sql) => {
    if (sql.includes('FROM loan_payments')) {
      return [[{ user_id: 7, paid_count: '5', late_count: '1', missed_count: '0' }]];
    }

    if (sql.includes('COUNT(*)')) {
      return [[{ total: 2 }]];
    }

    return [[applicationRow(1, 7), applicationRow(2, 8)]];
  });
});

test('applications carry the tier and repayment record without writing anything', async () => {
  const { applications } = await adminService.getApplications({});

  expect(applications[0].affordability).toEqual({
    paidRepaymentCount: 5,
    latePaymentCount: 1,
    missedPaymentCount: 0,
    applicantTier: 2,
    applicantTierLabel: 'Tier 2',
    tierMaxLoanAmount: 19999,
    salaryLoanPercent: 60,
  });
  expect(applications[0].totalRepayable).toBe(3930);
  expect(applications[0].monthlyPayment).toBe(3930);

  // A customer with no installments yet is Tier 1.
  expect(applications[1].affordability).toMatchObject({
    paidRepaymentCount: 0,
    applicantTier: 1,
    tierMaxLoanAmount: 9999,
    salaryLoanPercent: 50,
  });

  const statements = pool.execute.mock.calls.map(([sql]) => sql.trim());
  expect(statements).toHaveLength(3);
  statements.forEach((sql) => expect(sql.startsWith('SELECT')).toBe(true));
});
