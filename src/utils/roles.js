function isAdminRole(role) {
  return role === 'admin' || role === 'super_admin';
}

function isSuperAdmin(role) {
  return role === 'super_admin';
}

function formatAdminRoleLabel(role) {
  if (role === 'super_admin') {
    return 'Super Admin';
  }

  if (role === 'admin') {
    return 'Admin';
  }

  return 'User';
}

module.exports = {
  isAdminRole,
  isSuperAdmin,
  formatAdminRoleLabel,
};
