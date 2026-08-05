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
  if (!Array.isArray(deductionDates) || deductionDates.length !== termMonths) {
    const error = new Error(
      `Please provide ${termMonths} deduction date${termMonths === 1 ? '' : 's'}`
    );
    error.status = 400;
    throw error;
  }

  const validated = [];

  for (let index = 0; index < deductionDates.length; index += 1) {
    const date = String(deductionDates[index] || '').trim();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const error = new Error(`Deduction date ${index + 1} must be a valid date`);
      error.status = 400;
      throw error;
    }

    const [year, month, day] = date.split('-').map(Number);
    const parsed = new Date(year, month - 1, day);

    if (
      parsed.getFullYear() !== year
      || parsed.getMonth() !== month - 1
      || parsed.getDate() !== day
    ) {
      const error = new Error(`Deduction date ${index + 1} must be a valid date`);
      error.status = 400;
      throw error;
    }

    validated.push(date);
  }

  for (let index = 1; index < validated.length; index += 1) {
    if (validated[index] <= validated[index - 1]) {
      const error = new Error('Deduction dates must be in chronological order');
      error.status = 400;
      throw error;
    }
  }

  return validated;
}

module.exports = {
  parseDeductionDates,
  formatDeductionDateLabel,
  formatDeductionDatesForResponse,
  validateDeductionDates,
};
