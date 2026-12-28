const { buildFinancialInsights } = require('../src/utils/financialInsights');

const NOW = new Date(2026, 11, 28, 9, 0, 0);

const activeLoan = {
  id: 1,
  status: 'active',
  loan_amount: '9000.00',
  interest_amount: '2700.00',
  namfisa_fee: '90.00',
  total_repayable: '11790.00',
  created_at: new Date(2026, 8, 28),
  updated_at: new Date(2026, 9, 2),
};

const payment = (installment, status, paidAt = null) => ({
  installment_number: installment,
  amount: '3930.00',
  status,
  paid_at: paidAt,
  created_at: new Date(2026, 9, 2),
});

describe('buildFinancialInsights', () => {
  test('returns zeros for a customer without loans', () => {
    const result = buildFinancialInsights({ loans: [], creditLimit: 9999, now: NOW });

    expect(result.hasLoanHistory).toBe(false);
    expect(result.outstanding.total).toBe(0);
    expect(result.credit.usedPercent).toBe(0);
    expect(result.balanceTrend).toHaveLength(6);
    expect(result.balanceTrend.every((item) => item.balance === 0)).toBe(true);
  });

  test('uses recorded payments for an active loan', () => {
    const result = buildFinancialInsights({
      loans: [activeLoan],
      paymentsByLoan: {
        1: [
          payment(1, 'paid', new Date(2026, 10, 3)),
          payment(2, 'late'),
          payment(3, 'pending'),
        ],
      },
      creditLimit: 9999,
      now: NOW,
    });

    expect(result.outstanding).toEqual({
      total: 7860,
      principal: 6000,
      interest: 1800,
      fees: 60,
    });
    expect(result.totalRepaid).toBe(3930);
    expect(result.credit).toEqual({ limit: 9999, used: 6000, usedPercent: 60 });
    // Applied in September, approved in October, first payment in November.
    expect(result.balanceTrend.map((item) => item.balance)).toEqual([0, 0, 0, 11790, 7860, 7860]);
    expect(result.monthlyRepayments.map((item) => item.amount)).toEqual([0, 0, 0, 0, 3930, 0]);
  });

  test('a closed loan is fully settled despite installment rounding', () => {
    const result = buildFinancialInsights({
      loans: [{ ...activeLoan, status: 'closed', total_repayable: '11790.02' }],
      paymentsByLoan: {
        1: [1, 2, 3].map((number) => payment(number, 'paid', new Date(2026, 11, 1))),
      },
      creditLimit: 9999,
      now: NOW,
    });

    expect(result.outstanding.total).toBe(0);
    expect(result.totalRepaid).toBe(11790.02);
    expect(result.balanceTrend[4].balance).toBe(11790.02);
    expect(result.balanceTrend[5].balance).toBe(0);
  });
});
