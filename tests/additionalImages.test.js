jest.mock('../src/config/db', () => ({ execute: jest.fn() }));
jest.mock('../src/utils/additionalImages', () => {
  const actual = jest.requireActual('../src/utils/additionalImages');
  return {
    ...actual,
    deleteAdditionalImageFile: jest.fn(),
  };
});

const pool = require('../src/config/db');
const adminService = require('../src/services/adminService');
const { formatAdditionalImages } = require('../src/utils/additionalImages');

test('formats saved additional images in slot order', () => {
  expect(formatAdditionalImages(JSON.stringify([
    { slot: 3, name: 'third.png', path: '/uploads/loan-documents/7/additional/21/third.png' },
    { slot: 1, name: 'first.png', path: '/uploads/loan-documents/7/additional/21/first.png' },
  ]))).toEqual([
    {
      slot: 1,
      name: 'first.png',
      path: '/uploads/loan-documents/7/additional/21/first.png',
      url: '/uploads/loan-documents/7/additional/21/first.png',
    },
    {
      slot: 3,
      name: 'third.png',
      path: '/uploads/loan-documents/7/additional/21/third.png',
      url: '/uploads/loan-documents/7/additional/21/third.png',
    },
  ]);
});

test('saves an additional image on the loan', async () => {
  pool.execute.mockImplementation(async (sql) => {
    if (sql.includes('SELECT id, user_id, additional_images')) {
      return [[{ id: 21, user_id: 7, additional_images: null }]];
    }
    if (sql.includes('UPDATE loan_applications')) {
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('FROM loan_applications la')) {
      return [[{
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
        additional_images: JSON.stringify([{
          slot: 2,
          name: 'site.png',
          path: '/uploads/loan-documents/7/additional/21/site.png',
        }]),
        status: 'submitted',
        first_name: 'Anna',
        last_name: 'Shilongo',
        phone: '264811111111',
      }]];
    }
    if (sql.includes('COUNT(*)') || sql.includes('FROM loan_payments')) {
      return [[{ total: 0 }]];
    }
    return [[]];
  });

  const application = await adminService.attachAdditionalImage(21, 2, {
    name: 'site.png',
    path: '/uploads/loan-documents/7/additional/21/site.png',
  });

  const updateCall = pool.execute.mock.calls.find(([sql]) => sql.includes('SET additional_images'));
  expect(updateCall[1][0]).toContain('"slot":2');
  expect(application.additionalImages).toEqual([
    {
      slot: 2,
      name: 'site.png',
      path: '/uploads/loan-documents/7/additional/21/site.png',
      url: '/uploads/loan-documents/7/additional/21/site.png',
    },
  ]);
});
