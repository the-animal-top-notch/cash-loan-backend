const pool = require('../config/db');

const DAY_RANGE = 30;

function buildDateRange(days = DAY_RANGE) {
  const dates = [];

  for (let index = days - 1; index >= 0; index -= 1) {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - index);
    dates.push(date.toISOString().slice(0, 10));
  }

  return dates;
}

function formatDateKey(value) {
  if (!value) {
    return '';
  }

  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }

  return String(value).slice(0, 10);
}

function rowsToLookup(rows) {
  return rows.reduce((lookup, row) => {
    lookup[formatDateKey(row.activity_date)] = Number(row.total);
    return lookup;
  }, {});
}

function formatShortDate(dateKey) {
  return new Date(`${dateKey}T00:00:00`).toLocaleDateString('en-NA', {
    month: 'short',
    day: 'numeric',
  });
}

async function getActivityStats() {
  const dates = buildDateRange(DAY_RANGE);
  const intervalDays = DAY_RANGE - 1;

  const [
    [signupRows],
    [loanRows],
    [nominationRows],
    [issueRows],
    [loanReviewRows],
    [adminAccountRows],
    [userUpdateRows],
    [userTotalsRow],
    [adminTotalsRow],
    [loanStatusRows],
  ] = await Promise.all([
    pool.execute(
      `SELECT DATE(created_at) AS activity_date, COUNT(*) AS total
       FROM users
       WHERE role = 'user'
         AND created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
       GROUP BY DATE(created_at)`,
      [intervalDays]
    ),
    pool.execute(
      `SELECT DATE(created_at) AS activity_date, COUNT(*) AS total
       FROM loan_applications
       WHERE status != 'draft'
         AND created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
       GROUP BY DATE(created_at)`,
      [intervalDays]
    ),
    pool.execute(
      `SELECT DATE(created_at) AS activity_date, COUNT(*) AS total
       FROM community_nominations
       WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
       GROUP BY DATE(created_at)`,
      [intervalDays]
    ),
    pool.execute(
      `SELECT DATE(created_at) AS activity_date, COUNT(*) AS total
       FROM reported_issues
       WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
       GROUP BY DATE(created_at)`,
      [intervalDays]
    ),
    pool.execute(
      `SELECT DATE(updated_at) AS activity_date, COUNT(*) AS total
       FROM loan_applications
       WHERE status IN ('approved', 'rejected', 'active', 'closed')
         AND updated_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
         AND updated_at > created_at
       GROUP BY DATE(updated_at)`,
      [intervalDays]
    ),
    pool.execute(
      `SELECT DATE(created_at) AS activity_date, COUNT(*) AS total
       FROM users
       WHERE role IN ('admin', 'super_admin')
         AND created_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
       GROUP BY DATE(created_at)`,
      [intervalDays]
    ),
    pool.execute(
      `SELECT DATE(updated_at) AS activity_date, COUNT(*) AS total
       FROM users
       WHERE role = 'user'
         AND updated_at >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
         AND updated_at > DATE_ADD(created_at, INTERVAL 1 MINUTE)
       GROUP BY DATE(updated_at)`,
      [intervalDays]
    ),
    pool.execute(
      `SELECT
         (SELECT COUNT(*) FROM users WHERE role = 'user') AS signups,
         (SELECT COUNT(*) FROM loan_applications WHERE status != 'draft') AS loanApplications,
         (SELECT COUNT(*) FROM community_nominations) AS nominations,
         (SELECT COUNT(*) FROM reported_issues) AS issues`
    ),
    pool.execute(
      `SELECT
         (SELECT COUNT(*) FROM loan_applications
          WHERE status IN ('approved', 'rejected', 'active', 'closed')
            AND updated_at > created_at) AS loanReviews,
         (SELECT COUNT(*) FROM loan_applications WHERE status = 'submitted') AS pendingReviews,
         (SELECT COUNT(*) FROM users WHERE role IN ('admin', 'super_admin')) AS adminAccounts,
         (SELECT COUNT(*) FROM users
          WHERE role = 'user'
            AND updated_at > DATE_ADD(created_at, INTERVAL 1 MINUTE)) AS userUpdates`
    ),
    pool.execute(
      `SELECT status, COUNT(*) AS total
       FROM loan_applications
       WHERE status != 'draft'
       GROUP BY status`
    ),
  ]);

  const signupLookup = rowsToLookup(signupRows);
  const loanLookup = rowsToLookup(loanRows);
  const nominationLookup = rowsToLookup(nominationRows);
  const issueLookup = rowsToLookup(issueRows);
  const loanReviewLookup = rowsToLookup(loanReviewRows);
  const adminAccountLookup = rowsToLookup(adminAccountRows);
  const userUpdateLookup = rowsToLookup(userUpdateRows);

  const timeline = dates.map((date) => ({
    date,
    label: formatShortDate(date),
    userSignups: signupLookup[date] || 0,
    loanApplications: loanLookup[date] || 0,
    nominations: nominationLookup[date] || 0,
    reportedIssues: issueLookup[date] || 0,
    loanReviews: loanReviewLookup[date] || 0,
    adminAccounts: adminAccountLookup[date] || 0,
    userUpdates: userUpdateLookup[date] || 0,
  }));

  const userActivityTotals = [
    { name: 'Signups', value: Number(userTotalsRow[0].signups) },
    { name: 'Loan Applications', value: Number(userTotalsRow[0].loanApplications) },
    { name: 'Nominations', value: Number(userTotalsRow[0].nominations) },
    { name: 'Reported Issues', value: Number(userTotalsRow[0].issues) },
  ];

  const adminActivityTotals = [
    { name: 'Loan Reviews', value: Number(adminTotalsRow[0].loanReviews) },
    { name: 'Pending Reviews', value: Number(adminTotalsRow[0].pendingReviews) },
    { name: 'Admin Accounts', value: Number(adminTotalsRow[0].adminAccounts) },
    { name: 'User Updates', value: Number(adminTotalsRow[0].userUpdates) },
  ];

  const loanStatusBreakdown = loanStatusRows.map((row) => ({
    name: row.status.charAt(0).toUpperCase() + row.status.slice(1),
    value: Number(row.total),
  }));

  return {
    dayRange: DAY_RANGE,
    timeline,
    userActivityTotals,
    adminActivityTotals,
    loanStatusBreakdown,
  };
}

module.exports = {
  getActivityStats,
};
