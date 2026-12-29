const CATEGORIES = Object.freeze(['medicine', 'lab_kit', 'consumable']);
const STATUSES = Object.freeze(['active', 'quarantined', 'returned_to_distributor', 'disposed']);
const MAX_QUANTITY = 1000000000;

class InventoryError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

const normalizedKey = (value) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const dateTime = (year, month, day) => new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));

/** An expiry label is valid through its final UTC calendar day. */
const parseExpiry = (value) => {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const monthYear = text.match(/^(\d{1,2})\/?(\d{2})$/);
  if (monthYear) {
    const month = Number(monthYear[1]);
    if (month < 1 || month > 12) return null;
    // Date zero of the next month = final day of the indicated month.
    return dateTime(2000 + Number(monthYear[2]), month + 1, 0);
  }
  const full = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z)?$/);
  if (!full) return null;
  const year = Number(full[1]);
  const month = Number(full[2]);
  const day = Number(full[3]);
  if (year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = dateTime(year, month, day);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date;
};

const calendarCutoff = (now, days) =>
  dateTime(now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate() + days);

const expiryBucket = (date, now) => {
  if (date <= now) return 'Expired';
  if (date <= calendarCutoff(now, 30)) return 'Critical';
  if (date <= calendarCutoff(now, 180)) return 'Monitor';
  return 'Safe';
};

const readText = (value, label, maxLength, optional = false) => {
  if (optional && (value === undefined || value === null || value === '')) return undefined;
  if (typeof value !== 'string') throw new InventoryError(400, label + ' must be text');
  const text = value.trim();
  if (!text && optional) return undefined;
  if (!text || text.length > maxLength || /[\u0000-\u001f\u007f]/.test(text)) {
    throw new InventoryError(400, label + ' must be between 1 and ' + maxLength + ' characters with no control characters');
  }
  return text;
};

const positiveQuantity = (value) => {
  // Do not coerce booleans, arrays, blank strings, scientific notation, or arbitrary objects.
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value.trim()))) {
    throw new InventoryError(400, 'Quantity must be a positive whole number');
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1 || number > MAX_QUANTITY) {
    throw new InventoryError(400, 'Quantity must be a positive whole number up to ' + MAX_QUANTITY);
  }
  return number;
};

const validateBatch = (row, { defaultCategory = false } = {}) => {
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    throw new InventoryError(400, 'A batch object is required');
  }
  const itemName = readText(row.itemName, 'Item name', 200);
  const batchNumber = readText(row.batchNumber, 'Batch number', 120);
  const category = defaultCategory && (row.category == null || row.category === '') ? 'medicine' : row.category;
  if (!CATEGORIES.includes(category)) throw new InventoryError(400, 'Invalid category');
  const expiryDate = parseExpiry(row.expiryDate);
  if (!expiryDate) throw new InventoryError(400, 'Expiry must be a valid YYYY-MM-DD or MM/YY date');
  return {
    itemName,
    itemKey: normalizedKey(itemName),
    batchNumber,
    batchKey: normalizedKey(batchNumber),
    category,
    quantity: positiveQuantity(row.quantity),
    expiryDate,
    supplier: readText(row.supplier, 'Supplier', 200, true),
    shelfLocation: readText(row.shelfLocation, 'Shelf location', 120, true),
  };
};

const readIntegerParam = (value, fallback, label, minimum, maximum) => {
  if (value === undefined || value === '') return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw new InventoryError(400, label + ' must be a whole number');
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < minimum || number > maximum) {
    throw new InventoryError(400, label + ' must be between ' + minimum + ' and ' + maximum);
  }
  return number;
};

const isDuplicateKey = (err) => err?.code === 11000;

module.exports = {
  CATEGORIES, STATUSES, MAX_QUANTITY, InventoryError, normalizedKey,
  parseExpiry, calendarCutoff, expiryBucket, positiveQuantity, validateBatch,
  readIntegerParam, readText, isDuplicateKey,
};
