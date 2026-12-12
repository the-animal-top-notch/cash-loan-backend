const STANDARD_INTEREST_RATE = 0.3;
const INTEREST_RATE = STANDARD_INTEREST_RATE;
const NAMFISA_FEE_RATE = 0.01;

const MIN_LOAN_AMOUNT = 500;
const MAX_LOAN_AMOUNT = 100000;
const TIER_1_MAX = 9999;
const TIER_2_MAX = 19999;
const TIER_3_MAX = 100000;
const TIER_1_SALARY_RATIO = 0.5;
const TIER_2_SALARY_RATIO = 0.6;
const TIER_3_SALARY_RATIO = 0.7;
const MAX_SALARY_LOAN_RATIO = TIER_1_SALARY_RATIO;

const TIER_2_UNLOCK_REPAYMENTS = 5;
const TIER_3_UNLOCK_REPAYMENTS = 11;

function getLoanTermMonths(loanAmount) {
  const amount = Number(loanAmount) || 0;

  if (amount >= 20000) {
    return 3;
  }

  if (amount >= 10000) {
    return 2;
  }

  return 1;
}

function roundMoney(value) {
  return Math.round(Number(value) * 100) / 100;
}

function getApplicantTier(paidRepaymentCount) {
  const count = Number(paidRepaymentCount) || 0;

  if (count >= TIER_3_UNLOCK_REPAYMENTS) {
    return 3;
  }

  if (count >= TIER_2_UNLOCK_REPAYMENTS) {
    return 2;
  }

  return 1;
}

function getPreApprovedLimit(paidRepaymentCount) {
  const tier = getApplicantTier(paidRepaymentCount);

  if (tier === 3) {
    return TIER_3_MAX;
  }

  if (tier === 2) {
    return TIER_2_MAX;
  }

  return TIER_1_MAX;
}

function getInterestRateForApplicant() {
  return STANDARD_INTEREST_RATE;
}

function getSalaryLoanRatio(tierOrPaidRepayments) {
  const value = Number(tierOrPaidRepayments) || 0;
  const tier = value >= 1 && value <= 3 ? value : getApplicantTier(value);

  if (tier === 3) {
    return TIER_3_SALARY_RATIO;
  }

  if (tier === 2) {
    return TIER_2_SALARY_RATIO;
  }

  return TIER_1_SALARY_RATIO;
}

function getSalaryLoanPercent(tierOrPaidRepayments) {
  return Math.round(getSalaryLoanRatio(tierOrPaidRepayments) * 100);
}

function getTierLabel(tier) {
  if (Number(tier) === 3) {
    return 'Tier 3';
  }

  if (Number(tier) === 2) {
    return 'Tier 2';
  }

  return 'Tier 1';
}

function getTierUnlockMessage(tier) {
  if (Number(tier) === 3) {
    return 'Instant Path: Congratulations! You unlocked Tier 3 and can now apply for loans up to N$ 100,000 (up to 70% of salary). Log in to your dashboard to apply.';
  }

  if (Number(tier) === 2) {
    return 'Instant Path: Congratulations! You unlocked Tier 2 and can now apply for loans up to N$ 19,999 (up to 60% of salary). Log in to your dashboard to apply.';
  }

  return null;
}

function calculateLoanSummary(principal, months, options = {}) {
  const amount = Number(principal) || 0;
  const term = Number(months) || 0;
  const interestRate = Number(options.interestRate);
  const namfisaFeeRate = Number(options.namfisaFeeRate);
  const resolvedInterestRate = Number.isFinite(interestRate)
    ? interestRate
    : STANDARD_INTEREST_RATE;
  const resolvedNamfisaFeeRate = Number.isFinite(namfisaFeeRate)
    ? namfisaFeeRate
    : NAMFISA_FEE_RATE;
  const interest = roundMoney(amount * resolvedInterestRate);
  const namfisaFee = roundMoney(amount * resolvedNamfisaFeeRate);
  const totalRepayable = roundMoney(amount + interest + namfisaFee);
  const monthly = term > 0 ? roundMoney(totalRepayable / term) : 0;

  return {
    interest,
    namfisaFee,
    totalRepayable,
    monthly,
    interestRate: resolvedInterestRate,
    namfisaFeeRate: resolvedNamfisaFeeRate,
  };
}

module.exports = {
  STANDARD_INTEREST_RATE,
  INTEREST_RATE,
  NAMFISA_FEE_RATE,
  MIN_LOAN_AMOUNT,
  MAX_LOAN_AMOUNT,
  TIER_1_MAX,
  TIER_2_MAX,
  TIER_3_MAX,
  TIER_1_SALARY_RATIO,
  TIER_2_SALARY_RATIO,
  TIER_3_SALARY_RATIO,
  MAX_SALARY_LOAN_RATIO,
  TIER_2_UNLOCK_REPAYMENTS,
  TIER_3_UNLOCK_REPAYMENTS,
  getLoanTermMonths,
  getPreApprovedLimit,
  getApplicantTier,
  getInterestRateForApplicant,
  getSalaryLoanRatio,
  getSalaryLoanPercent,
  getTierLabel,
  getTierUnlockMessage,
  calculateLoanSummary,
  roundMoney,
};
