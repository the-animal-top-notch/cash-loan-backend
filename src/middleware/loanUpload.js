const fs = require('fs');
const path = require('path');
const multer = require('multer');

const PUBLIC_ROOT = path.join(__dirname, '../../public');
const UPLOAD_ROOT = path.join(PUBLIC_ROOT, 'uploads/loan-documents');
const MAX_FILE_SIZE = parseInt(process.env.UPLOAD_MAX_FILE_MB, 10) * 1024 * 1024 || 5 * 1024 * 1024;

const DOCUMENT_FIELDS = [
  { name: 'certifiedId', maxCount: 1 },
  { name: 'bankStatement', maxCount: 1 },
  { name: 'payslip', maxCount: 1 },
  { name: 'emergencyDoc', maxCount: 1 },
];

const storage = multer.diskStorage({
  destination(req, file, callback) {
    const uploadDir = path.join(UPLOAD_ROOT, String(req.user.userId), String(Date.now()));

    fs.mkdirSync(uploadDir, { recursive: true });
    callback(null, uploadDir);
  },
  filename(req, file, callback) {
    const safeField = file.fieldname.replace(/[^a-zA-Z0-9_-]/g, '');
    callback(null, `${safeField}.pdf`);
  },
});

function isPdfUpload(file) {
  return file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
}

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: DOCUMENT_FIELDS.length,
  },
  fileFilter(req, file, callback) {
    if (!isPdfUpload(file)) {
      callback(new Error('Only PDF documents are allowed'));
      return;
    }

    callback(null, true);
  },
});

const loanDocumentUpload = upload.fields(DOCUMENT_FIELDS);

function normalizeApplyBody(req, res, next) {
  if (req.body.loanAmount !== undefined) {
    req.body.loanAmount = Number(req.body.loanAmount);
  }

  if (req.body.repaymentTermMonths !== undefined) {
    req.body.repaymentTermMonths = Number(req.body.repaymentTermMonths);
  }

  if (req.body.isEmergency !== undefined) {
    req.body.isEmergency = req.body.isEmergency === 'true' || req.body.isEmergency === true;
  }

  if (req.body.emergencyNote === '') {
    req.body.emergencyNote = null;
  }

  next();
}

function handleLoanUploadError(err, req, res, next) {
  if (!err) {
    next();
    return;
  }

  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? `Each document must be ${Math.round(MAX_FILE_SIZE / (1024 * 1024))}MB or smaller`
        : err.message;

    return res.status(400).json({
      success: false,
      message,
    });
  }

  return res.status(400).json({
    success: false,
    message: err.message || 'Unable to upload documents',
  });
}

module.exports = {
  PUBLIC_ROOT,
  UPLOAD_ROOT,
  loanDocumentUpload,
  normalizeApplyBody,
  handleLoanUploadError,
};
