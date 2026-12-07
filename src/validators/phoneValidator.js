const { body } = require('express-validator');
const { isValidPhone, normalizePhone } = require('../utils/helpers');

const PHONE_MESSAGE =
  'Enter a valid phone number, such as 0812345678, 264812345678, or +264812345678';

function phoneField(fieldName, emptyMessage = 'Phone number is required') {
  return body(fieldName)
    .trim()
    .notEmpty()
    .withMessage(emptyMessage)
    .custom((value) => {
      if (!isValidPhone(value)) {
        throw new Error(PHONE_MESSAGE);
      }

      return true;
    })
    .customSanitizer((value) => normalizePhone(value));
}

module.exports = {
  PHONE_MESSAGE,
  phoneField,
};
