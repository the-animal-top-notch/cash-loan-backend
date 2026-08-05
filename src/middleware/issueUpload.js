const fs = require('fs');
const path = require('path');
const multer = require('multer');

const PUBLIC_ROOT = path.join(__dirname, '../../public');
const UPLOAD_ROOT = path.join(PUBLIC_ROOT, 'uploads/issue-images');
const MAX_FILE_SIZE = parseInt(process.env.UPLOAD_MAX_FILE_MB, 10) * 1024 * 1024 || 5 * 1024 * 1024;

const storage = multer.diskStorage({
  destination(req, file, callback) {
    const uploadDir = path.join(UPLOAD_ROOT, String(req.user.userId), String(Date.now()));

    fs.mkdirSync(uploadDir, { recursive: true });
    callback(null, uploadDir);
  },
  filename(req, file, callback) {
    const extension = path.extname(file.originalname) || '.jpg';
    callback(null, `attachment${extension.toLowerCase()}`);
  },
});

function isImageUpload(file) {
  return file.mimetype.startsWith('image/');
}

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
  },
  fileFilter(req, file, callback) {
    if (!isImageUpload(file)) {
      callback(new Error('Only image files are allowed'));
      return;
    }

    callback(null, true);
  },
});

const issueImageUpload = upload.single('image');

function toPublicPath(absolutePath) {
  const relativePath = path.relative(PUBLIC_ROOT, absolutePath).replace(/\\/g, '/');
  return `/${relativePath}`;
}

function getUploadedIssueImagePath(file) {
  if (!file) {
    return null;
  }

  return {
    path: toPublicPath(file.path),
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
  issueImageUpload,
  getUploadedIssueImagePath,
  handleIssueUploadError,
};
