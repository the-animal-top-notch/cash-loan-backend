jest.mock('../src/config/db', () => ({ execute: jest.fn() }));
jest.mock('../src/services/connectSMS', () => jest.fn().mockResolvedValue({}));
jest.mock('../src/services/lendingPoolService', () => ({
  reserveLoanAmount: jest.fn().mockResolvedValue(),
  releaseLoanAmount: jest.fn().mockResolvedValue(),
}));
jest.mock('../src/utils/loanPayments', () => ({
  generatePaymentSchedule: jest.fn().mockResolvedValue(),
  markLoanPaymentsClosed: jest.fn().mockResolvedValue(),
}));
jest.mock('../src/utils/proofOfPayment', () => ({ deleteProofOfPaymentFile: jest.fn() }));

const pool = require('../src/config/db');
const sendSms = require('../src/services/connectSMS');
const { deleteProofOfPaymentFile } = require('../src/utils/proofOfPayment');
const adminService = require('../src/services/adminService');

const NEW_PROOF = '/uploads/proof-of-payment/5/2/proof-of-payment.png';
const OLD_PROOF = '/uploads/proof-of-payment/5/1/proof-of-payment.png';
let loan;

beforeEach(() => {
  jest.clearAllMocks();
  loan = {
    id: 5,
    user_id: 9,
    status: 'submitted',
    loan_amount: '5000.00',
    repayment_term_months: 1,
    deduction_dates: null,
    proof_of_payment_path: null,
    first_name: 'Test',
    last_name: 'Customer',
    phone: '264811234567',
  };

  pool.execute.mockImplementation(async (sql, params) => {
    if (!sql.trim().startsWith('UPDATE')) {
      return [loan ? [{ ...loan }] : []];
    }

    if (sql.includes('SET status = ?')) {
      [loan.status, , loan.deduction_dates, loan.proof_of_payment_path] = params;
    } else {
      [loan.proof_of_payment_path] = params;
      if (loan.status === 'approved' && sql.includes("THEN 'active'")) {
        loan.status = 'active';
      }
    }

    return [{ affectedRows: 1 }];
  });
});

const futureDate = () => {
  const date = new Date();
  date.setDate(date.getDate() + 20);
  return date.toISOString().slice(0, 10);
};

test('approves without proof and does not claim the loan was paid', async () => {
  const result = await adminService.updateApplicationStatus(5, 'approved', '', [futureDate()]);

  expect(result.status).toBe('approved');
  expect(result.proofOfPaymentUrl).toBeNull();
  expect(sendSms).toHaveBeenCalledTimes(1);
  expect(sendSms.mock.calls[0][1]).toMatch(/has been approved\. We will SMS you once payment/);
  expect(sendSms.mock.calls[0][1]).not.toMatch(/completed/);
});

test.each([
  ['approved', 'active', 'Active'],
  ['active', 'active', 'Active'],
  ['closed', 'closed', 'Completed'],
])('attaching proof to an %s loan leaves it %s and sends the SMS', async (status, nextStatus, label) => {
  loan.status = status;
  const result = await adminService.attachProofOfPayment(5, NEW_PROOF);

  expect(result.isReplacement).toBe(false);
  expect(result.application.proofOfPaymentUrl).toBe(NEW_PROOF);
  expect(result.application.status).toBe(nextStatus);
  expect(result.application.displayStatus).toBe(label);
  expect(sendSms.mock.calls[0][1]).toMatch(/has been completed to your account\/EFT/);
});

test('replacing proof removes the old file and sends no second SMS', async () => {
  loan.status = 'active';
  loan.proof_of_payment_path = OLD_PROOF;
  const result = await adminService.attachProofOfPayment(5, NEW_PROOF);

  expect(result.isReplacement).toBe(true);
  expect(deleteProofOfPaymentFile).toHaveBeenCalledWith(OLD_PROOF);
  expect(sendSms).not.toHaveBeenCalled();
});

test.each(['submitted', 'rejected'])('refuses proof for a %s application and discards the file', async (status) => {
  loan.status = status;

  await expect(adminService.attachProofOfPayment(5, NEW_PROOF)).rejects.toMatchObject({ status: 409 });
  expect(deleteProofOfPaymentFile).toHaveBeenCalledWith(NEW_PROOF);
  expect(sendSms).not.toHaveBeenCalled();
});
