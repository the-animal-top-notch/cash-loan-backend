const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PUBLIC_ROOT = path.join(__dirname, '../../public');
const UPLOADS_ROOT = path.join(PUBLIC_ROOT, 'uploads');

const ALLOWED_IMAGE_TYPES = new Map([
  ['image/jpeg', ['.jpg', '.jpeg']],
  ['image/png', ['.png']],
  ['image/webp', ['.webp']],
  ['image/gif', ['.gif']],
]);

const PDF_MIME = 'application/pdf';

function getMaxUploadBytes() {
  const configured = parseInt(process.env.UPLOAD_MAX_FILE_MB, 10);
  const megabytes = Number.isFinite(configured) && configured > 0 ? configured : 5;
  return megabytes * 1024 * 1024;
}

function readFileHeader(filePath, length = 16) {
  const fileDescriptor = fs.openSync(filePath, 'r');

  try {
    const buffer = Buffer.alloc(length);
    const bytesRead = fs.readSync(fileDescriptor, buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fileDescriptor);
  }
}

function detectImageMime(header) {
  if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return 'image/jpeg';
  }

  if (
    header.length >= 8 &&
    header[0] === 0x89 &&
    header[1] === 0x50 &&
    header[2] === 0x4e &&
    header[3] === 0x47
  ) {
    return 'image/png';
  }

  if (
    header.length >= 12 &&
    header.toString('ascii', 0, 4) === 'RIFF' &&
    header.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }

  if (header.length >= 6) {
    const signature = header.toString('ascii', 0, 6);
    if (signature === 'GIF87a' || signature === 'GIF89a') {
      return 'image/gif';
    }
  }

  const textStart = header.toString('utf8', 0, Math.min(header.length, 64)).trim().toLowerCase();
  if (textStart.startsWith('<svg') || textStart.includes('<svg')) {
    return 'image/svg+xml';
  }

  return null;
}

function isPdfHeader(header) {
  return header.length >= 5 && header.toString('ascii', 0, 5) === '%PDF-';
}

function assertSafeImageUpload(file) {
  if (!file?.path) {
    throw Object.assign(new Error('Image upload is required'), { status: 400 });
  }

  const declaredMime = String(file.mimetype || '').toLowerCase();
  const extension = path.extname(file.originalname || file.filename || '').toLowerCase();

  if (declaredMime === 'image/svg+xml' || extension === '.svg') {
    throw Object.assign(new Error('SVG images are not allowed'), { status: 400 });
  }

  if (!ALLOWED_IMAGE_TYPES.has(declaredMime)) {
    throw Object.assign(new Error('Only JPG, PNG, WEBP, or GIF images are allowed'), {
      status: 400,
    });
  }

  const allowedExtensions = ALLOWED_IMAGE_TYPES.get(declaredMime);
  if (!allowedExtensions.includes(extension)) {
    throw Object.assign(new Error('Image file extension does not match the file type'), {
      status: 400,
    });
  }

  const header = readFileHeader(file.path);
  const detectedMime = detectImageMime(header);

  if (!detectedMime || detectedMime === 'image/svg+xml') {
    throw Object.assign(new Error('Uploaded file is not a valid image'), { status: 400 });
  }

  if (detectedMime !== declaredMime) {
    throw Object.assign(new Error('Image content does not match the declared file type'), {
      status: 400,
    });
  }
}

function assertSafePdfUpload(file) {
  if (!file?.path) {
    throw Object.assign(new Error('PDF upload is required'), { status: 400 });
  }

  const declaredMime = String(file.mimetype || '').toLowerCase();
  const extension = path.extname(file.originalname || file.filename || '').toLowerCase();

  if (declaredMime !== PDF_MIME || extension !== '.pdf') {
    throw Object.assign(new Error('Only PDF documents are allowed'), { status: 400 });
  }

  const header = readFileHeader(file.path);
  if (!isPdfHeader(header)) {
    throw Object.assign(new Error('Uploaded file is not a valid PDF'), { status: 400 });
  }
}

function sanitizeNumericSegment(value, label = 'id') {
  const normalized = String(value || '').trim();

  if (!/^\d+$/.test(normalized)) {
    throw Object.assign(new Error(`Invalid ${label}`), { status: 400 });
  }

  return normalized;
}

function resolveUploadPath(publicPath) {
  if (!publicPath || typeof publicPath !== 'string') {
    return null;
  }

  if (/^(https?:|data:|blob:)/i.test(publicPath)) {
    return null;
  }

  const normalized = publicPath.replace(/\\/g, '/').replace(/^\/+/, '');

  if (!normalized.startsWith('uploads/')) {
    return null;
  }

  const absolutePath = path.resolve(PUBLIC_ROOT, normalized);
  const relativeToUploads = path.relative(UPLOADS_ROOT, absolutePath);

  if (relativeToUploads.startsWith('..') || path.isAbsolute(relativeToUploads)) {
    return null;
  }

  return absolutePath;
}

function toPublicUploadPath(absolutePath) {
  const relativePath = path.relative(PUBLIC_ROOT, absolutePath).replace(/\\/g, '/');
  return `/${relativePath}`;
}

function canAccessUploadPath(user, publicPath) {
  if (!user?.userId || !publicPath) {
    return false;
  }

  const absolutePath = resolveUploadPath(publicPath);
  if (!absolutePath) {
    return false;
  }

  const relative = path.relative(UPLOADS_ROOT, absolutePath).replace(/\\/g, '/');
  const segments = relative.split('/');

  if (segments[0] === 'loan-documents' || segments[0] === 'issue-images') {
    const ownerId = segments[1];
    if (user.role === 'admin' || user.role === 'super_admin') {
      return true;
    }

    return String(user.userId) === String(ownerId);
  }

  if (segments[0] === 'proof-of-payment') {
    return user.role === 'admin' || user.role === 'super_admin';
  }

  return false;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

module.exports = {
  PUBLIC_ROOT,
  UPLOADS_ROOT,
  ALLOWED_IMAGE_TYPES,
  getMaxUploadBytes,
  detectImageMime,
  isPdfHeader,
  assertSafeImageUpload,
  assertSafePdfUpload,
  sanitizeNumericSegment,
  resolveUploadPath,
  toPublicUploadPath,
  canAccessUploadPath,
  hashToken,
  readFileHeader,
};
