const INTEREST_RATE = 0.3;
const NAMFISA_FEE_RATE = 0.01;

const LIMIT_FIRST_TIME = 5000;
const LIMIT_SECOND_TIME = 10000;
const LIMIT_THIRD_PLUS = 20000;
const MIN_LOAN_AMOUNT = 500;

function roundMoney(value) {
  return Math.round(Number(value) * 100) / 100;
}

function getPreApprovedLimit(priorApplicationCount) {
  const count = Number(priorApplicationCount) || 0;

  if (count <= 0) {
    return LIMIT_FIRST_TIME;
  }

  if (count === 1) {
    return LIMIT_SECOND_TIME;
  }

  return LIMIT_THIRD_PLUS;
}

function getApplicantTier(priorApplicationCount) {
  const count = Number(priorApplicationCount) || 0;

  if (count <= 0) {
    return 1;
  }

  if (count === 1) {
    return 2;
  }

  return 3;
}

function calculateLoanSummary(principal, months) {
  const amount = Number(principal) || 0;
  const term = Number(months) || 0;
  const interest = roundMoney(amount * INTEREST_RATE);
  const namfisaFee = roundMoney(amount * NAMFISA_FEE_RATE);
  const totalRepayable = roundMoney(amount + interest + namfisaFee);
  const monthly = term > 0 ? roundMoney(totalRepayable / term) : 0;

  return {
    interest,
    namfisaFee,
    totalRepayable,
    monthly,
  };
}

module.exports = {
  INTEREST_RATE,
  NAMFISA_FEE_RATE,
  LIMIT_FIRST_TIME,
  LIMIT_SECOND_TIME,
  LIMIT_THIRD_PLUS,
  MIN_LOAN_AMOUNT,
  getPreApprovedLimit,
  getApplicantTier,
  calculateLoanSummary,
  roundMoney,
};
