const crypto = require('node:crypto');

const normalizeEmail = (value) => {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email) ? email : null;
};

const validateName = (value, max = 100) =>
  typeof value === 'string' && value.trim().length >= 2 && value.trim().length <= max &&
    !/[\u0000-\u001f\u007f]/.test(value) ? value.trim() : null;

// bcrypt has a 72-byte input limit; never silently truncate passwords.
const validatePassword = (value) =>
  typeof value === 'string' && value.length >= 12 && Buffer.byteLength(value, 'utf8') <= 72 &&
    /[A-Za-z]/.test(value) && /[0-9]/.test(value);

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const assertAuthConfig = () => {
  if (!process.env.JWT_SECRET || Buffer.byteLength(process.env.JWT_SECRET, 'utf8') < 32) {
    throw new Error('JWT_SECRET must be a unique secret of at least 32 bytes');
  }

};

module.exports = { normalizeEmail, validateName, validatePassword, hashToken, assertAuthConfig };
