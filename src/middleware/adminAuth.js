const { isAdminRole, isSuperAdmin } = require('../utils/roles');

function adminMiddleware(req, res, next) {
  if (!isAdminRole(req.user?.role)) {
    return res.status(403).json({
      success: false,
      message: 'Admin access required',
    });
  }

  next();
}

function superAdminMiddleware(req, res, next) {
  if (!isSuperAdmin(req.user?.role)) {
    return res.status(403).json({
      success: false,
      message: 'Super admin access required',
    });
  }

  next();
}

module.exports = {
  adminMiddleware,
  superAdminMiddleware,
};
