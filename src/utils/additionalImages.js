const fs = require('fs');
const path = require('path');
const { UPLOADS_ROOT, resolveUploadPath } = require('./fileSecurity');

const ADDITIONAL_IMAGE_SLOTS = [1, 2, 3, 4];

function parseAdditionalImages(value) {
  if (!value) {
    return [];
  }

  let parsed = value;

  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      return [];
    }
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  return parsed
    .map((image) => ({
      slot: Number(image?.slot),
      name: image?.name ? String(image.name).slice(0, 255) : '',
      path: image?.path ? String(image.path) : '',
    }))
    .filter((image) => ADDITIONAL_IMAGE_SLOTS.includes(image.slot) && image.path);
}

function formatAdditionalImages(value) {
  return parseAdditionalImages(value)
    .sort((left, right) => left.slot - right.slot)
    .map((image) => ({
      slot: image.slot,
      name: image.name || `Additional image ${image.slot}`,
      path: image.path,
      url: image.path,
    }));
}

function deleteAdditionalImageFile(publicPath) {
  const absolutePath = resolveUploadPath(publicPath);

  if (!absolutePath || !fs.existsSync(absolutePath)) {
    return false;
  }

  const relative = path.relative(UPLOADS_ROOT, absolutePath).replace(/\\/g, '/');
  if (!relative.startsWith('loan-documents/')) {
    return false;
  }

  fs.unlinkSync(absolutePath);
  return true;
}

module.exports = {
  ADDITIONAL_IMAGE_SLOTS,
  parseAdditionalImages,
  formatAdditionalImages,
  deleteAdditionalImageFile,
};
