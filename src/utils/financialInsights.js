const { roundMoney } = require('./loanCalculations');

const INSIGHT_MONTHS = 6;

function sumPaid(payments, until = null) {
  return payments
    .filter((payment) => payment.status === 'paid')
    .filter((payment) => !until || (payment.paid_at && new Date(payment.paid_at) <= until))
    .reduce((sum, payment) => sum + Number(payment.amount), 0);
}

function latestTime(values) {
  const times = values.filter(Boolean).map((value) => new Date(value).getTime());
  return times.length ? Math.max(...times) : null;
}

/** What has been repaid on a loan and what is still owed, split by cost type. */
function getLoanPosition(loan, payments = []) {
  const total = Number(loan.total_repayable) || 0;

  if (loan.status === 'closed') {
    return { repaid: total, outstanding: 0, principal: 0, interest: 0, fees: 0 };
  }

  const repaid = roundMoney(sumPaid(payments));
  const outstanding = roundMoney(Math.max(0, total - repaid));
  // Every installment repays the same share of principal, interest and fees.
  const share = total > 0 ? outstanding / total : 0;
  const principal = roundMoney(Number(loan.loan_amount) * share);
  const interest = roundMoney(Number(loan.interest_amount) * share);
  const fees = roundMoney(Math.max(0, outstanding - principal - interest));

  return { repaid, outstanding, principal, interest, fees };
}

function getPortfolioPosition(loans, paymentsByLoan = {}) {
  const totals = { repaid: 0, outstanding: 0, principal: 0, interest: 0, fees: 0 };

  loans.forEach((loan) => {
    const position = getLoanPosition(loan, paymentsByLoan[loan.id] || []);
    Object.keys(totals).forEach((key) => {
      totals[key] = roundMoney(totals[key] + position[key]);
    });
  });

  return totals;
}

/** The credit limit applies to the amount borrowed, so only principal counts towards it. */
function getCreditUsedPercent(outstandingPrincipal, creditLimit) {
  return creditLimit > 0
    ? Math.min(100, Math.round((outstandingPrincipal / creditLimit) * 100))
    : 0;
}

/** Balance still owed on one loan at a point in time. */
function getBalanceAt(loan, payments, date) {
  // The payment schedule is created when the loan is approved.
  const scheduleTimes = payments
    .filter((payment) => payment.created_at)
    .map((payment) => new Date(payment.created_at).getTime());
  const startedAt = scheduleTimes.length
    ? Math.min(...scheduleTimes)
    : new Date(loan.created_at).getTime();

  if (startedAt > date.getTime()) {
    return 0;
  }

  if (loan.status === 'closed') {
    const settledAt = latestTime(payments.map((payment) => payment.paid_at))
      ?? new Date(loan.updated_at || loan.created_at).getTime();

    if (settledAt <= date.getTime()) {
      return 0;
    }
  }

  return Math.max(0, Number(loan.total_repayable) - sumPaid(payments, date));
}

function getRecentMonths(now, count) {
  return Array.from({ length: count }, (_, index) => {
    const start = new Date(now.getFullYear(), now.getMonth() - (count - 1 - index), 1);
    const lastMoment = new Date(start.getFullYear(), start.getMonth() + 1, 1) - 1;

    return {
      start,
      end: new Date(Math.min(lastMoment, now.getTime())),
      month: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`,
      label: start.toLocaleDateString('en-GB', { month: 'short' }),
    };
  });
}

/** `loans` must only contain approved, active or closed loans. */
function buildFinancialInsights({ loans, paymentsByLoan = {}, creditLimit, now = new Date() }) {
  const position = getPortfolioPosition(loans, paymentsByLoan);
  const months = getRecentMonths(now, INSIGHT_MONTHS);
  const paidPayments = loans
    .flatMap((loan) => paymentsByLoan[loan.id] || [])
    .filter((payment) => payment.status === 'paid' && payment.paid_at);

  return {
    hasLoanHistory: loans.length > 0,
    balanceTrend: months.map(({ month, label, end }) => ({
      month,
      label,
      balance: roundMoney(
        loans.reduce(
          (sum, loan) => sum + getBalanceAt(loan, paymentsByLoan[loan.id] || [], end),
          0
        )
      ),
    })),
    monthlyRepayments: months.map(({ month, label, start, end }) => ({
      month,
      label,
      amount: roundMoney(
        paidPayments
          .filter((payment) => {
            const paidAt = new Date(payment.paid_at);
            return paidAt >= start && paidAt <= end;
          })
          .reduce((sum, payment) => sum + Number(payment.amount), 0)
      ),
    })),
    outstanding: {
      total: position.outstanding,
      principal: position.principal,
      interest: position.interest,
      fees: position.fees,
    },
    totalRepaid: position.repaid,
    credit: {
      limit: creditLimit,
      used: position.principal,
      usedPercent: getCreditUsedPercent(position.principal, creditLimit),
    },
  };
}

module.exports = {
  getPortfolioPosition,
  getCreditUsedPercent,
  buildFinancialInsights,
};
