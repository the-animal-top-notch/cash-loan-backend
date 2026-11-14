const fs = require('fs');
const path = require('path');
const multer = require('multer');
const {
  PUBLIC_ROOT,
  UPLOADS_ROOT,
  getMaxUploadBytes,
  assertSafeImageUpload,
  sanitizeNumericSegment,
  toPublicUploadPath,
  ALLOWED_IMAGE_TYPES,
} = require('../utils/fileSecurity');

const UPLOAD_ROOT = path.join(UPLOADS_ROOT, 'issue-images');
const MAX_FILE_SIZE = getMaxUploadBytes();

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
    const extension = path.extname(file.originalname || '').toLowerCase();
    const safeExtension = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(extension)
      ? extension
      : '.jpg';
    callback(null, `attachment${safeExtension}`);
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
      callback(new Error('Only JPG, PNG, WEBP, or GIF images are allowed'));
      return;
    }

    callback(null, true);
  },
});

const issueImageUpload = upload.single('image');

function validateUploadedIssueImage(req, res, next) {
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
      message: error.message || 'Unable to upload issue image',
    });
  }
}

function getUploadedIssueImagePath(file) {
  if (!file) {
    return null;
  }

  return {
    path: toPublicUploadPath(file.path),
    name: file.originalname,
  };
}

function handleIssueUploadError(err, req, res, next) {
  if (!err) {
    next();
    return;
  }

  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? `Issue images must be ${Math.round(MAX_FILE_SIZE / (1024 * 1024))}MB or smaller`
        : err.message;

    return res.status(400).json({
      success: false,
      message,
    });
  }

  return res.status(400).json({
    success: false,
    message: err.message || 'Unable to upload issue image',
  });
}

module.exports = {
  PUBLIC_ROOT,
  issueImageUpload,
  validateUploadedIssueImage,
  getUploadedIssueImagePath,
  handleIssueUploadError,
};
