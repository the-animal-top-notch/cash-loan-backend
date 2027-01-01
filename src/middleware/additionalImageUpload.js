const fs = require('fs');
const path = require('path');
const multer = require('multer');
const pool = require('../config/db');
const {
  UPLOADS_ROOT,
  getMaxUploadBytes,
  assertSafeImageUpload,
  sanitizeNumericSegment,
  toPublicUploadPath,
  ALLOWED_IMAGE_TYPES,
} = require('../utils/fileSecurity');
const { ADDITIONAL_IMAGE_SLOTS } = require('../utils/additionalImages');

const UPLOAD_ROOT = path.join(UPLOADS_ROOT, 'loan-documents');
const MAX_FILE_SIZE = getMaxUploadBytes();

function readSlot(req) {
  const slot = Number(req.params.slot);

  if (!ADDITIONAL_IMAGE_SLOTS.includes(slot)) {
    const error = new Error('Choose additional image 1, 2, 3, or 4');
    error.status = 400;
    throw error;
  }

  return slot;
}

async function loadAdditionalImageOwner(req, res, next) {
  try {
    const slot = readSlot(req);
    const applicationId = sanitizeNumericSegment(req.params.id, 'application id');
    const [rows] = await pool.execute(
      'SELECT id, user_id FROM loan_applications WHERE id = ? LIMIT 1',
      [applicationId]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Application not found',
      });
    }

    req.additionalImageSlot = slot;
    req.loanOwnerId = rows[0].user_id;
    return next();
  } catch (error) {
    return res.status(error.status || 400).json({
      success: false,
      message: error.message || 'Unable to attach the image',
    });
  }
}

const storage = multer.diskStorage({
  destination(req, file, callback) {
    try {
      const ownerId = sanitizeNumericSegment(req.loanOwnerId, 'client id');
      const applicationId = sanitizeNumericSegment(req.params.id, 'application id');
      const uploadDir = path.join(
        UPLOAD_ROOT,
        ownerId,
        'additional',
        applicationId,
        String(Date.now())
      );
      fs.mkdirSync(uploadDir, { recursive: true });
      callback(null, uploadDir);
    } catch (error) {
      callback(error);
    }
  },
  filename(req, file, callback) {
    const extension = path.extname(file.originalname || '').toLowerCase();
    const safeExtension = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(extension)
      ? extension
      : '.jpg';
    callback(null, `additional-${req.additionalImageSlot}${safeExtension}`);
  },
});

function isImageUpload(file) {
  const mime = String(file.mimetype || '').toLowerCase();
  const extension = path.extname(file.originalname || '').toLowerCase();
  return ALLOWED_IMAGE_TYPES.has(mime) && ALLOWED_IMAGE_TYPES.get(mime).includes(extension);
}

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
  },
  fileFilter(req, file, callback) {
    if (!isImageUpload(file)) {
      callback(new Error('Additional images must be JPG, PNG, WEBP, or GIF files'));
      return;
    }

    callback(null, true);
  },
});

const additionalImageUpload = upload.single('additionalImage');

function requireAdditionalImage(req, res, next) {
  if (!req.file) {
    return res.status(400).json({
      success: false,
      message: 'Choose an image to attach',
    });
  }

  return next();
}

function validateUploadedAdditionalImage(req, res, next) {
  if (!req.file) {
    next();
    return;
  }

  try {
    assertSafeImageUpload(req.file);
    next();
  } catch (error) {
    try {
      fs.unlinkSync(req.file.path);
    } catch {
      // ignore cleanup failures
    }

    return res.status(400).json({
      success: false,
      message: error.message || 'Unable to upload the image',
    });
  }
}

function getUploadedAdditionalImage(file) {
  if (!file) {
    return null;
  }

  return {
    path: toPublicUploadPath(file.path),
    name: file.originalname,
  };
}

function handleAdditionalImageUploadError(err, req, res, next) {
  if (!err) {
    next();
    return;
  }

  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? `Each additional image must be ${Math.round(MAX_FILE_SIZE / (1024 * 1024))}MB or smaller`
        : err.message;

    return res.status(400).json({
      success: false,
      message,
    });
  }

  return res.status(400).json({
    success: false,
    message: err.message || 'Unable to upload the image',
  });
}

module.exports = {
  loadAdditionalImageOwner,
  additionalImageUpload,
  requireAdditionalImage,
  validateUploadedAdditionalImage,
  getUploadedAdditionalImage,
  handleAdditionalImageUploadError,
};
