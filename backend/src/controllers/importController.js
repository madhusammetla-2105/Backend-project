import XLSX from 'xlsx';
import BatchItem from '../models/BatchItem.js';
import { auditLogger } from '../utils/auditLogger.js';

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
  'category': 'category',
  'item category': 'category',
  'itemcategory': 'category',
};

const REQUIRED_FIELDS = ['itemName', 'batchNumber', 'expiryDate', 'quantity'];

function detectHeaderRow(sheet) {
  const range = XLSX.utils.decode_range(sheet['!ref']);
  const maxRow = Math.min(range.e.r, range.s.r + 9);
  for (let r = range.s.r; r <= maxRow; r++) {
    let hits = 0;
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })];
      if (cell && HEADER_MAP[String(cell.v).trim().toLowerCase()]) hits++;
    }
    if (hits >= 2) return r;
  }
  return null;
}

function parseExpiryMMYY(value) {
  const match = String(value).trim().match(/^(\d{1,2})\/?(\d{2})$/);
  if (!match) return null;
  const month = Number(match[1]) - 1;
  const year = 2000 + Number(match[2]);
  return month >= 0 && month <= 11 ? new Date(year, month, 1) : null;
}

/**
 * POST /api/import/preview — parse and validate an Excel upload without writing to DB.
 */
export async function previewImport(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded. Please upload an Excel file (.xlsx or .xls).' });
    }

    const fileName = req.file.originalname.toLowerCase();
    if (!fileName.endsWith('.xlsx') && !fileName.endsWith('.xls')) {
      return res.status(400).json({ message: 'Only Excel files (.xlsx, .xls) are accepted. Please re-upload a valid Excel file.' });
    }

    let workbook;
    try {
      workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
    } catch {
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

    const dataRange = XLSX.utils.encode_range({
      s: { c: sheetRange.s.c, r: headerRow },
      e: sheetRange.e,
    });
    const [header = [], ...dataRows] = XLSX.utils.sheet_to_json(sheet, { header: 1, range: dataRange, defval: '' });

    const mapped = dataRows.map((row) => {
      const out = {};
      header.forEach((key, idx) => {
        const field = HEADER_MAP[String(key).trim().toLowerCase()];
        if (field) out[field] = row[idx];
      });
      return out;
    });

    const validRows = [];
    const invalidRows = [];
    mapped.forEach((row, idx) => {
      const errors = REQUIRED_FIELDS
        .filter((f) => row[f] == null || String(row[f]).trim() === '')
        .map((f) => `${f} is missing`);
      if (row.expiryDate && !parseExpiryMMYY(row.expiryDate)) errors.push('expiryDate must be MM/YY');
      if (row.quantity != null && isNaN(Number(row.quantity))) errors.push('quantity must be a number');

      if (errors.length) invalidRows.push({ row: idx + 2, errors, data: row });
      else validRows.push({ ...row, category: row.category || 'medicine' });
    });

    res.json({
      sheet: sheetName,
      total: mapped.length,
      valid: validRows.length,
      invalid: invalidRows.length,
      validRows,
      invalidRows,
      ...(validRows.length === 0 && { message: 'No valid rows found. Please re-upload a file with correct product information.' }),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/import/confirm — persist validated rows as BatchItem documents.
 */
export async function confirmImport(req, res, next) {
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
        created.push(batch);
      } catch (err) {
        errors.push({ row, error: err.message });
      }
    }

    // Log audit events for successfully created batches (non-fatal if logging fails)
    for (const batch of created) {
      try {
        auditLogger({
          action: 'IMPORT_BATCH',
          actor: req.user.userId,
          batchId: batch._id,
          details: { itemName: batch.itemName, batchNumber: batch.batchNumber, quantity: batch.quantity, expiryDate: batch.expiryDate },
        });
      } catch {
        // Audit logging failure must not fail the import
      }
    }

    res.status(201).json({
      message: `Imported ${created.length} batch(es).`,
      imported: created.length,
      created,
      ...(errors.length && { errors }),
    });
  } catch (err) {
    next(err);
  }
}
