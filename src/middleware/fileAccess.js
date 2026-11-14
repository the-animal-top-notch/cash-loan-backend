const fs = require('fs');
const path = require('path');
const { authMiddleware } = require('./auth');
const { resolveUploadPath, canAccessUploadPath } = require('../utils/fileSecurity');

const CONTENT_TYPES = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

async function serveProtectedUpload(req, res) {
  const requestedPath = String(req.query.path || '');
  const absolutePath = resolveUploadPath(requestedPath);

  if (!absolutePath || !canAccessUploadPath(req.user, requestedPath)) {
    return res.status(404).json({
      success: false,
      message: 'File not found',
    });
  }

  if (!fs.existsSync(absolutePath)) {
    return res.status(404).json({
      success: false,
      message: 'File not found',
    });
  }

  const extension = path.extname(absolutePath).toLowerCase();
  const contentType = CONTENT_TYPES[extension] || 'application/octet-stream';

  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', `inline; filename="${path.basename(absolutePath)}"`);

  return fs.createReadStream(absolutePath).pipe(res);
}

function registerFileRoutes(router) {
  router.get('/files', authMiddleware, serveProtectedUpload);
}

module.exports = {
  serveProtectedUpload,
  registerFileRoutes,
};
