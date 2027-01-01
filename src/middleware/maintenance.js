const { assertClientSiteOpen } = require('../services/maintenanceSettingsService');

const CLIENT_MAINTENANCE_PURPOSES = new Set(['registration', 'password_reset']);

function blockClientMaintenance(req, res, next) {
  assertClientSiteOpen()
    .then(() => next())
    .catch(next);
}

function blockClientMaintenanceForPurpose(req, res, next) {
  if (!CLIENT_MAINTENANCE_PURPOSES.has(req.body?.purpose)) {
    next();
    return;
  }

  blockClientMaintenance(req, res, next);
}

module.exports = {
  blockClientMaintenance,
  blockClientMaintenanceForPurpose,
};
