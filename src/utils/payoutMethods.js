const PAYOUT_METHOD_LABELS = {
  account_transfer: 'Account Transfer',
  eft: 'EFT',
};

const PAYOUT_METHODS = Object.keys(PAYOUT_METHOD_LABELS);

/** Applications made before this option existed have no payout method. */
function getPayoutMethodLabel(method) {
  return PAYOUT_METHOD_LABELS[method] || 'Not specified';
}

module.exports = { PAYOUT_METHODS, getPayoutMethodLabel };
