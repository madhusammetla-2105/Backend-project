import * as XLSX from 'xlsx';
import BatchItem from '../models/BatchItem.js';
import { auditLogger } from '../utils/auditLogger.js';

// Map of recognized header tokens (lowercase, trimmed) -> BatchItem field
const HEADER_MAP = {
  'product': 'itemName',
  'item name': 'itemName',
  'itemname': 'itemName',
  'batch': 'batchNumber',
  'batch number': 'batchNumber',
  'batchnumber': 'batchNumber',
  'expiry': 'expiryDate',
  'expiry date': 'expiryDate',
  'expirydate': 'expiryDate',
  'expiry (mm/yy)': 'expiryDate',
  'no of packs': 'quantity',
  'no.of packs': 'quantity',
  'number of packs': 'quantity',
  'quantity': 'quantity',
  'packs': 'quantity',
};

const REQUIRED_FIELDS = ['itemName', 'batchNumber', 'expiryDate', 'quantity'];

/**
 * Detect the header row within the first 10 rows by matching required tokens.
 */
const detectHeaderRow = (sheet) => {
  const range = XLSX.utils.decode_range(sheet['!ref']);
  const maxRow = Math.min(range.e.r, range.s.r + 9);
  for (let r = range.s.r; r <= maxRow; r++) {
    let hits = 0;
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })];
      if (!cell) continue;
      if (HEADER_MAP[String(cell.v).trim().toLowerCase()]) hits++;
    }
    if (hits >= 2) return r;
  }
  return null;
};

/**
 * Parse an MM/YY expiry string into a Date (1st of the month).
 */
const parseExpiryMMYY = (v) => {
  const m = String(v).trim().match(/^(\d{1,2})\/?(\d{2})$/);
  if (!m) return null;
  const month = Number(m[1]) - 1;
  const year = 2000 + Number(m[2]);
  if (month < 0 || month > 11) return null;
  return new Date(year, month, 1);
};

/**
 * POST /api/import/preview
 * Upload an Excel file, validate required columns, return valid + invalid rows.
 * No DB writes. Roles: clerk, pharmacist, admin
 */
export const previewImport = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded. Please upload an Excel file (.xlsx or .xls).' });
    }

    const name = req.file.originalname.toLowerCase();
    if (!name.endsWith('.xlsx') && !name.endsWith('.xls')) {
      return res.status(400).json({ message: 'Only Excel files (.xlsx, .xls) are accepted. Please re-upload a valid Excel file.' });
    }

    let workbook;
    try {
      workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
    } catch (err) {
      return res.status(400).json({ message: 'Unable to read the Excel file. Please re-upload a valid Excel file.' });
    }

    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const sheetRange = XLSX.utils.decode_range(sheet['!ref']);
    const headerRow = detectHeaderRow(sheet);
    if (headerRow === null) {
      return res.status(400).json({
        message: 'Could not find required product columns (Product, Batch, Expiry, Quantity). Please re-upload a file with correct information.',
      });
    }

    // Read from the header row down; header: 1 returns arrays with the first
    // row as column names and the rest as data rows.
    const dataRange = XLSX.utils.encode_range({
      s: { c: sheetRange.s.c, r: headerRow },
      e: sheetRange.e,
    });
    const parsed = XLSX.utils.sheet_to_json(sheet, { header: 1, range: dataRange, defval: '' });

    const header = parsed[0] || [];
    const mapped = parsed.slice(1).map((row) => {
      const out = {};
      header.forEach((key, i) => {
        const field = HEADER_MAP[String(key).trim().toLowerCase()];
        if (field) out[field] = row[i];
      });
      return out;
    });

    const valid = [];
    const invalid = [];
    mapped.forEach((row, i) => {
      const errors = [];
      REQUIRED_FIELDS.forEach((f) => {
        if (row[f] == null || String(row[f]).trim() === '') errors.push(`${f} is missing`);
      });
      if (row.expiryDate && !parseExpiryMMYY(row.expiryDate)) errors.push('expiryDate must be MM/YY');
      if (row.quantity != null && isNaN(Number(row.quantity))) errors.push('quantity must be a number');
      if (errors.length) invalid.push({ row: i + 2, errors, data: row });
      else valid.push({ ...row, category: row.category || 'medicine' });
    });

    res.json({
      sheet: sheetName,
      total: mapped.length,
      valid: valid.length,
      invalid: invalid.length,
      validRows: valid,
      invalidRows: invalid,
      ...(valid.length === 0 && { message: 'No valid rows found. Please re-upload a file with correct product information.' }),
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/import/confirm
 * Create batches from the validated preview rows. Roles: clerk, pharmacist, admin
 */
export const confirmImport = async (req, res, next) => {
  try {
    const { rows } = req.body;
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ message: 'No rows to import.' });
    }

    const created = [];
    const errors = [];
    for (const row of rows) {
      try {
        const expiryDate = parseExpiryMMYY(row.expiryDate) || new Date(row.expiryDate);
        const batch = await BatchItem.create({
          itemName: String(row.itemName).trim(),
          category: row.category || 'medicine',
          batchNumber: String(row.batchNumber).trim(),
          quantity: Number(row.quantity),
          expiryDate,
          status: 'active',
          addedBy: req.user.userId,
        });
        auditLogger({
          action: 'IMPORT_BATCH',
          actor: req.user.userId,
          batchId: batch._id,
          details: { itemName: batch.itemName, batchNumber: batch.batchNumber, quantity: batch.quantity, expiryDate: batch.expiryDate },
        });
        created.push(batch);
      } catch (err) {
        errors.push({ row, error: err.message });
      }
    }

    res.status(201).json({
      message: `Imported ${created.length} batch(es).`,
      imported: created.length,
      created,
      ...(errors.length ? { errors } : {}),
    });
  } catch (err) {
    next(err);
  }
};
