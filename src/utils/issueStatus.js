const ISSUE_STATUSES = ['pending', 'in_progress', 'completed'];

const ISSUE_STATUS_LABELS = {
  pending: 'Pending',
  in_progress: 'In Progress',
  completed: 'Completed',
};

function getIssueDisplayStatus(status) {
  return ISSUE_STATUS_LABELS[status] || status;
}

function getIssueStatusClass(displayStatus) {
  if (displayStatus === 'Completed') {
    return 'issue-status issue-status--completed';
  }

  if (displayStatus === 'In Progress') {
    return 'issue-status issue-status--progress';
  }

  return 'issue-status issue-status--pending';
}

module.exports = {
  ISSUE_STATUSES,
  ISSUE_STATUS_LABELS,
  getIssueDisplayStatus,
  getIssueStatusClass,
};
