const fs = require('fs');
const path = require('path');
const multer = require('multer');
const {
  PUBLIC_ROOT,
  UPLOADS_ROOT,
  getMaxUploadBytes,
  assertSafePdfUpload,
  sanitizeNumericSegment,
} = require('../utils/fileSecurity');

const UPLOAD_ROOT = path.join(UPLOADS_ROOT, 'loan-documents');
const MAX_FILE_SIZE = getMaxUploadBytes();

const DOCUMENT_FIELDS = [
  { name: 'certifiedId', maxCount: 1 },
  { name: 'bankStatement', maxCount: 1 },
  { name: 'payslip', maxCount: 1 },
];

const storage = multer.diskStorage({
  destination(req, file, callback) {
    try {
      const userId = sanitizeNumericSegment(req.user.userId, 'user id');
      const uploadDir = path.join(UPLOAD_ROOT, userId, String(Date.now()));
      fs.mkdirSync(uploadDir, { recursive: true });
      callback(null, uploadDir);
    } catch (error) {
      callback(error);
    }
  },
  filename(req, file, callback) {
    const safeField = file.fieldname.replace(/[^a-zA-Z0-9_-]/g, '');
    callback(null, `${safeField}.pdf`);
  },
});

function isPdfUpload(file) {
  const extension = path.extname(file.originalname || '').toLowerCase();
  return file.mimetype === 'application/pdf' && extension === '.pdf';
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

function relocateUploadedLoanDocuments(files, ownerUserId) {
  const ownerId = sanitizeNumericSegment(ownerUserId, 'user id');
  const uploadDir = path.join(UPLOAD_ROOT, ownerId, String(Date.now()));
  const sourceDirs = new Set();

  fs.mkdirSync(uploadDir, { recursive: true });

  Object.values(files || {}).forEach((fileList) => {
    (fileList || []).forEach((file) => {
      sourceDirs.add(path.dirname(file.path));
      const destination = path.join(uploadDir, path.basename(file.path));
      fs.renameSync(file.path, destination);
      file.path = destination;
      file.destination = uploadDir;
    });
  });

  sourceDirs.forEach((sourceDir) => {
    if (sourceDir !== uploadDir && fs.existsSync(sourceDir) && fs.readdirSync(sourceDir).length === 0) {
      fs.rmdirSync(sourceDir);
    }
  });
}

function validateUploadedLoanDocuments(req, res, next) {
  try {
    Object.values(req.files || {}).forEach((fileList) => {
      (fileList || []).forEach((file) => assertSafePdfUpload(file));
    });
    next();
  } catch (error) {
    Object.values(req.files || {}).forEach((fileList) => {
      (fileList || []).forEach((file) => {
        try {
          fs.unlinkSync(file.path);
        } catch {
          // ignore cleanup failures
        }
      });
    });

    return res.status(400).json({
      success: false,
      message: error.message || 'Unable to upload documents',
    });
  }
}

function normalizeApplyBody(req, res, next) {
  if (req.body.userId !== undefined) {
    req.body.userId = Number(req.body.userId);
  }

  if (req.body.loanAmount !== undefined) {
    req.body.loanAmount = Number(req.body.loanAmount);
  }

  if (req.body.monthlySalary !== undefined) {
    req.body.monthlySalary = Number(req.body.monthlySalary);
  }

  if (req.body.repaymentTermMonths !== undefined) {
    req.body.repaymentTermMonths = Number(req.body.repaymentTermMonths);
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
  relocateUploadedLoanDocuments,
  validateUploadedLoanDocuments,
  normalizeApplyBody,
  handleLoanUploadError,
};
