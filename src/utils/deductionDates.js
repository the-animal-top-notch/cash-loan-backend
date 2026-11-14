function parseDeductionDates(value) {
  if (!value) {
    return [];
  }

  if (Array.isArray(value)) {
    return value;
  }

  if (typeof value === 'object') {
    return Object.values(value);
  }

  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatDateParts(year, month, day) {
  const paddedMonth = String(month).padStart(2, '0');
  const paddedDay = String(day).padStart(2, '0');
  return `${year}-${paddedMonth}-${paddedDay}`;
}

function addMonthsKeepingDay(year, monthIndex, day, monthsToAdd) {
  const totalMonths = monthIndex + monthsToAdd;
  const nextYear = year + Math.floor(totalMonths / 12);
  const nextMonthIndex = ((totalMonths % 12) + 12) % 12;
  const daysInMonth = new Date(nextYear, nextMonthIndex + 1, 0).getDate();
  const nextDay = Math.min(day, daysInMonth);

  return {
    year: nextYear,
    month: nextMonthIndex + 1,
    day: nextDay,
  };
}

function buildDeductionSchedule(firstDate, termMonths) {
  const months = Number(termMonths) || 0;
  const date = String(firstDate || '').trim();

  if (!months || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return [];
  }

  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(year, month - 1, day);

  if (
    parsed.getFullYear() !== year
    || parsed.getMonth() !== month - 1
    || parsed.getDate() !== day
  ) {
    return [];
  }

  return Array.from({ length: months }, (_, index) => {
    const next = addMonthsKeepingDay(year, month - 1, day, index);
    return formatDateParts(next.year, next.month, next.day);
  });
}

function formatDeductionDateLabel(dateStr) {
  if (!dateStr) {
    return '';
  }

  const [year, month, day] = dateStr.split('-').map(Number);
  const date = new Date(year, month - 1, day);

  return date.toLocaleDateString('en-NA', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatDeductionDatesForResponse(value) {
  return parseDeductionDates(value).map((dueDate, index) => ({
    installmentNumber: index + 1,
    dueDate,
    dueDateFormatted: formatDeductionDateLabel(dueDate),
  }));
}

function validateDeductionDates(deductionDates, termMonths) {
  const firstDate = Array.isArray(deductionDates)
    ? String(deductionDates[0] || '').trim()
    : String(deductionDates || '').trim();

  if (!firstDate) {
    const error = new Error('Please set the Month 1 deduction date before approving');
    error.status = 400;
    throw error;
  }

  const schedule = buildDeductionSchedule(firstDate, termMonths);

  if (schedule.length !== Number(termMonths)) {
    const error = new Error('Month 1 deduction date must be a valid date');
    error.status = 400;
    throw error;
  }

  return schedule;
}

module.exports = {
  parseDeductionDates,
  formatDeductionDateLabel,
  formatDeductionDatesForResponse,
  buildDeductionSchedule,
  validateDeductionDates,
};
