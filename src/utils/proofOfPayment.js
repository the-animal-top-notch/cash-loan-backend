const fs = require('fs');
const path = require('path');
const { resolveUploadPath } = require('./fileSecurity');

function deleteProofOfPaymentFile(publicPath) {
  if (!String(publicPath || '').startsWith('/uploads/proof-of-payment/')) {
    return;
  }

  try {
    const absolutePath = resolveUploadPath(publicPath);

    if (absolutePath && fs.existsSync(absolutePath)) {
      fs.unlinkSync(absolutePath);
      // Each upload has its own timestamped folder.
      fs.rmdirSync(path.dirname(absolutePath));
    }
  } catch (error) {
    console.warn('Unable to delete proof of payment file:', error.message);
  }
}

module.exports = { deleteProofOfPaymentFile };
