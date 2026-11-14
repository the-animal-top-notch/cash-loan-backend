const fs = require('fs');
const path = require('path');

const PUBLIC_ROOT = path.join(__dirname, '../../public');
const LOAN_UPLOADS_ROOT = path.join(PUBLIC_ROOT, 'uploads', 'loan-documents');

const DOCUMENT_LABELS = {
  certifiedId: 'Certified ID',
  bankStatement: 'Bank Statement — last 3 months',
  payslip: 'Latest Payslip',
};

const REQUIRED_DOCUMENT_KEYS = ['certifiedId', 'bankStatement', 'payslip'];

function toPublicPath(absolutePath) {
  const relativePath = path.relative(PUBLIC_ROOT, absolutePath).replace(/\\/g, '/');
  return `/${relativePath}`;
}

function resolveStoredDocumentPath(publicPath) {
  if (!publicPath || typeof publicPath !== 'string') {
    return null;
  }

  if (/^(https?:|data:|blob:)/i.test(publicPath)) {
    return null;
  }

  const normalized = publicPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const absolutePath = path.resolve(PUBLIC_ROOT, normalized);
  const relativeToUploads = path.relative(LOAN_UPLOADS_ROOT, absolutePath);

  if (
    relativeToUploads.startsWith('..') ||
    path.isAbsolute(relativeToUploads)
  ) {
    return null;
  }

  return absolutePath;
}

function removeEmptyParentDirectories(startDir) {
  let currentDir = startDir;

  while (currentDir && currentDir.startsWith(LOAN_UPLOADS_ROOT) && currentDir !== LOAN_UPLOADS_ROOT) {
    if (!fs.existsSync(currentDir)) {
      currentDir = path.dirname(currentDir);
      continue;
    }

    const entries = fs.readdirSync(currentDir);

    if (entries.length > 0) {
      break;
    }

    fs.rmdirSync(currentDir);
    currentDir = path.dirname(currentDir);
  }
}

function deleteDocumentFile(doc) {
  const absolutePath = resolveStoredDocumentPath(doc?.path);

  if (!absolutePath || !fs.existsSync(absolutePath)) {
    return false;
  }

  fs.unlinkSync(absolutePath);
  removeEmptyParentDirectories(path.dirname(absolutePath));
  return true;
}

function deleteStoredDocuments(documents) {
  const parsed = parseStoredDocuments(documents);

  Object.values(parsed).forEach((doc) => {
    try {
      deleteDocumentFile(doc);
    } catch (error) {
      console.warn('Unable to delete loan document file:', error.message);
    }
  });
}

function deleteReplacedDocuments(existingDocuments, uploadedDocuments) {
  const existing = parseStoredDocuments(existingDocuments);
  const uploaded = parseStoredDocuments(uploadedDocuments);

  Object.keys(uploaded).forEach((key) => {
    const previous = existing[key];
    const next = uploaded[key];

    if (!previous?.path || !next?.path || previous.path === next.path) {
      return;
    }

    try {
      deleteDocumentFile(previous);
    } catch (error) {
      console.warn(`Unable to delete replaced ${key} document:`, error.message);
    }
  });
}

function parseStoredDocuments(value) {
  if (!value) {
    return {};
  }

  if (typeof value === 'object') {
    return value;
  }

  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}

function buildDocumentsFromFiles(files = {}) {
  const documents = {};

  Object.entries(files).forEach(([field, fileList]) => {
    const file = fileList?.[0];

    if (!file) {
      return;
    }

    documents[field] = {
      name: file.originalname,
      path: toPublicPath(file.path),
    };
  });

  return documents;
}

function normalizeDocumentsInput(documents) {
  if (!documents || typeof documents !== 'object') {
    return null;
  }

  const normalized = {};

  Object.keys(DOCUMENT_LABELS).forEach((key) => {
    const doc = documents[key];

    if (doc?.path && doc?.name) {
      normalized[key] = {
        name: String(doc.name).slice(0, 255),
        path: String(doc.path),
      };
      return;
    }

    if (doc?.data && doc?.name) {
      normalized[key] = {
        name: String(doc.name).slice(0, 255),
        data: String(doc.data),
      };
    }
  });

  return Object.keys(normalized).length > 0 ? normalized : null;
}

function validateSubmittedDocuments(documents) {
  const parsed = parseStoredDocuments(documents);
  const missing = REQUIRED_DOCUMENT_KEYS.filter((key) => !parsed[key]?.path && !parsed[key]?.data).map(
    (key) => DOCUMENT_LABELS[key]
  );

  if (missing.length > 0) {
    const error = new Error(`Missing required documents: ${missing.join(', ')}`);
    error.status = 400;
    throw error;
  }
}

function getDocumentUrl(doc) {
  if (!doc) {
    return null;
  }

  if (doc.path) {
    return doc.path;
  }

  return doc.data || null;
}

function formatDocumentsForReview(storedDocuments) {
  const parsed = parseStoredDocuments(storedDocuments);

  return Object.entries(DOCUMENT_LABELS).map(([key, label]) => {
    const doc = parsed[key];
    const fileUrl = getDocumentUrl(doc);

    return {
      key,
      label,
      fileName: doc?.name || null,
      fileUrl,
      dataUrl: doc?.data || null,
      uploaded: Boolean(fileUrl),
    };
  });
}

module.exports = {
  DOCUMENT_LABELS,
  REQUIRED_DOCUMENT_KEYS,
  parseStoredDocuments,
  buildDocumentsFromFiles,
  normalizeDocumentsInput,
  validateSubmittedDocuments,
  formatDocumentsForReview,
  deleteStoredDocuments,
  deleteReplacedDocuments,
  deleteDocumentFile,
};
