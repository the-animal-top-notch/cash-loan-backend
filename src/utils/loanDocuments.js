const path = require('path');

const PUBLIC_ROOT = path.join(__dirname, '../../public');

const DOCUMENT_LABELS = {
  certifiedId: 'Certified ID',
  bankStatement: 'Bank Statement — last 3 months',
  payslip: 'Latest Payslip',
  emergencyDoc: 'Emergency Support Document',
};

const REQUIRED_DOCUMENT_KEYS = ['certifiedId', 'bankStatement', 'payslip'];

function toPublicPath(absolutePath) {
  const relativePath = path.relative(PUBLIC_ROOT, absolutePath).replace(/\\/g, '/');
  return `/${relativePath}`;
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

function validateSubmittedDocuments(documents, isEmergency) {
  const parsed = parseStoredDocuments(documents);
  const missing = REQUIRED_DOCUMENT_KEYS.filter((key) => !parsed[key]?.path && !parsed[key]?.data).map(
    (key) => DOCUMENT_LABELS[key]
  );

  if (isEmergency && !parsed.emergencyDoc?.path && !parsed.emergencyDoc?.data) {
    missing.push(DOCUMENT_LABELS.emergencyDoc);
  }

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

function formatDocumentsForReview(storedDocuments, isEmergency) {
  const parsed = parseStoredDocuments(storedDocuments);

  return Object.entries(DOCUMENT_LABELS)
    .filter(([key]) => key !== 'emergencyDoc' || isEmergency)
    .map(([key, label]) => {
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
};
