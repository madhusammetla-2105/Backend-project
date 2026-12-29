const mongoose = require('mongoose');
const XLSX = require('xlsx');
const BatchItem = require('../models/BatchItem');
const AuditEvent = require('../models/AuditEvent');
const { validateExcelFile } = require('../utils/excelSafety');
const { withInventoryTransaction } = require('../utils/inventoryTransactions');
const { InventoryError, validateBatch, parseExpiry, isDuplicateKey } = require('../utils/inventoryValidation');

const MAX_ROWS = 250;
const MAX_HEADER_ROWS = 10;
const MAX_COLUMNS = 50;
const HEADER_MAP = new Map(Object.entries({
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
  'expiry mm/yy': 'expiryDate',
  'no of packs': 'quantity',
  'no.of packs': 'quantity',
  'number of packs': 'quantity',
  'quantity': 'quantity',
  'packs': 'quantity',
  'category': 'category',
  'supplier': 'supplier',
  'shelf location': 'shelfLocation',
  'shelflocation': 'shelfLocation',
}));
const REQUIRED_FIELDS = ['itemName', 'batchNumber', 'expiryDate', 'quantity'];

const cellAt = (sheet, row, column) => sheet[XLSX.utils.encode_cell({ r: row, c: column })];

const detectHeaders = (sheet, range) => {
  const maxRow = Math.min(range.e.r, range.s.r + MAX_HEADER_ROWS - 1);
  for (let row = range.s.r; row <= maxRow; row++) {
    const columns = new Map();
    let duplicate = false;
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = cellAt(sheet, row, c);
      const field = cell && !cell.f ? HEADER_MAP.get(String(cell.v).trim().toLowerCase()) : undefined;
      if (columns.has(field)) duplicate = true;
      if (field) columns.set(field, c);
    }
    if (REQUIRED_FIELDS.every((field) => columns.has(field))) {
      if (duplicate) throw new InventoryError(400, 'Duplicate product column names');
      return { row, columns };
    }
  }
  throw new InventoryError(400, 'Could not find required product columns (Product, Batch, Expiry, Quantity)');
};

const dateFromCell = (cell) => {
  if (cell.v instanceof Date && Number.isFinite(cell.v.getTime())) {
    // SheetJS preserves formatted month/year labels; their expiry is month-end.
    if (typeof cell.w === 'string' && parseExpiry(cell.w.trim())) return cell.w.trim();
    return cell.v.toISOString().slice(0, 10);
  }
  if (typeof cell.v === 'number' && typeof cell.w === 'string' && parseExpiry(cell.w.trim())) return cell.w.trim();
  return typeof cell.v === 'number' ? String(cell.v) : cell.v;
};

const readSheetRows = (sheet) => {
  if (!sheet?.['!ref']) throw new InventoryError(400, 'Excel sheet is empty');
  const range = XLSX.utils.decode_range(sheet['!fullref'] || sheet['!ref']);
  if (range.e.c - range.s.c + 1 > MAX_COLUMNS || range.e.r + 1 > MAX_ROWS + MAX_HEADER_ROWS) {
    throw new InventoryError(400, 'Excel imports support at most 250 data rows and 50 columns per file');
  }
  const { row: headerRow, columns } = detectHeaders(sheet, range);
  if (range.e.r - headerRow > MAX_ROWS) throw new InventoryError(400, 'Excel imports support at most 250 data rows per file');

  const rows = [];
  for (let row = headerRow + 1; row <= range.e.r; row++) {
    const value = {};
    const errors = [];
    let hasData = false;
    for (const [field, col] of columns) {
      const cell = cellAt(sheet, row, col);
      if (!cell || cell.v === undefined || cell.v === null || cell.v === '') {
        if (cell?.f) {
          hasData = true;
          errors.push(field + ' cannot be a formula');
        }
        continue;
      }
      hasData = true;
      if (cell.f) {
        errors.push(field + ' cannot be a formula');
        continue;
      }
      if (field === 'expiryDate') value[field] = dateFromCell(cell);
      else if (field === 'quantity') value[field] = cell.v;
      else value[field] = typeof cell.v === 'number' ? (cell.w ?? String(cell.v)) : cell.v;
    }
    if (hasData) rows.push({ row: row + 1, value, errors });
  }
  return rows;
};

const rowForClient = (fields) => ({
  itemName: fields.itemName,
  category: fields.category,
  batchNumber: fields.batchNumber,
  expiryDate: fields.expiryDate.toISOString().slice(0, 10),
  quantity: fields.quantity,
  ...(fields.supplier && { supplier: fields.supplier }),
  ...(fields.shelfLocation && { shelfLocation: fields.shelfLocation }),
});

const safeInvalidData = (row) => Object.fromEntries(
  Object.entries(row || {}).filter(([key, value]) => HEADER_MAP.has(key) || REQUIRED_FIELDS.includes(key) ||
    ['category', 'shelfLocation', 'supplier'].includes(key))
    .map(([key, value]) => [key, typeof value === 'string' ? value.slice(0, 200) :
      typeof value === 'number' || typeof value === 'boolean' ? value : null])
);

const validateRows = (rows) => {
  const valid = [];
  const invalid = [];
  const seen = new Set();
  for (const { row, value, errors = [] } of rows) {
    try {
      if (errors.length) {
        invalid.push({ row, errors, data: safeInvalidData(value) });
        continue;
      }
      const fields = validateBatch(value, { defaultCategory: true });
      if (seen.has(fields.batchKey)) throw new InventoryError(400, 'Duplicate batch number in this file');
      seen.add(fields.batchKey);
      valid.push({ row, fields });
    } catch (err) {
      if (!(err instanceof InventoryError)) throw err;
      invalid.push({ row, errors: [err.message], data: safeInvalidData(value) });
    }
  }
  return { valid, invalid };
};

const findExistingKeys = async (pharmacyId, valid, session) => {
  if (valid.length === 0) return new Set();
  const found = await BatchItem.find({
    pharmacyId,
    batchKey: { $in: valid.map((item) => item.fields.batchKey) },
  }).select('+batchKey').session(session || null).lean();
  return new Set(found.map((batch) => batch.batchKey));
};

const previewImport = async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.user?.pharmacyId)) throw new InventoryError(403, 'Valid pharmacy membership is required');
    if (!req.file) return res.status(400).json({ message: 'No file uploaded. Please upload an Excel file (.xlsx or .xls).' });
    const fileName = req.file.originalname.toLowerCase();
    let workbook;
    try {
      validateExcelFile(req.file.buffer, fileName);
      workbook = XLSX.read(req.file.buffer, {
        type: 'buffer', sheets: 0, sheetRows: MAX_ROWS + MAX_HEADER_ROWS + 1,
        cellDates: true, cellFormula: true, cellHTML: false, bookVBA: false,
      });
    } catch {
      return res.status(400).json({
        message: 'Unable to read Excel file. Upload a valid .xlsx or .xls file smaller than 2 MB.',
      });
    }
    const sheetName = workbook.SheetNames[0];
    const rows = readSheetRows(workbook.Sheets[sheetName]);
    const { valid, invalid } = validateRows(rows);
    const existing = await findExistingKeys(req.user.pharmacyId, valid);
    const validRows = [];
    for (const record of valid) {
      if (existing.has(record.fields.batchKey)) {
        invalid.push({ row: record.row, errors: ['Batch number already registered in this pharmacy'], data: rowForClient(record.fields) });
      } else validRows.push(rowForClient(record.fields));
    }
    invalid.sort((a, b) => a.row - b.row);

    res.json({
      sheet: sheetName,
      total: rows.length,
      valid: validRows.length,
      invalid: invalid.length,
      validRows,
      invalidRows: invalid,
      ...(validRows.length === 0 && { message: 'No valid rows found. Please re-upload a file with correct product information.' }),
    });
  } catch (err) {
    next(err);
  }
};

const confirmImport = async (req, res, next) => {
  try {
    const rows = req.body?.rows;
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > MAX_ROWS) {
      return res.status(400).json({ message: 'Provide between 1 and 250 rows to import' });
    }
    const { valid, invalid } = validateRows(rows.map((value, idx) => ({ row: idx + 1, value })));
    if (invalid.length) return res.status(400).json({ message: 'Import rejected; no batches were created', errors: invalid });

    const result = await withInventoryTransaction(req.user, async ({ session, pharmacyId, actor }) => {
      const existing = await findExistingKeys(pharmacyId, valid, session);
      if (existing.size) return {
        conflict: true,
        errors: valid.filter((record) => existing.has(record.fields.batchKey))
          .map((record) => ({ row: record.row, errors: ['Batch number already registered in this pharmacy'] })),
      };

      // Query the latest expiry per received product once, within the same write-locked snapshot.
      const latest = await BatchItem.aggregate([
        { $match: {
          pharmacyId,
          itemKey: { $in: [...new Set(valid.map((record) => record.fields.itemKey))] },
          status: 'active',
          quantity: { $gt: 0 },
        } },
        { $group: { _id: { itemKey: '$itemKey', category: '$category' }, expiryDate: { $max: '$expiryDate' } } },
      ]).session(session);
      const latestByItem = new Map(latest.map((record) => [
        JSON.stringify([record._id.itemKey, record._id.category]), record.expiryDate.getTime(),
      ]));
      const warnings = [];
      for (const { fields } of valid) {
        const key = JSON.stringify([fields.itemKey, fields.category]);
        const latestDate = latestByItem.get(key) || 0;
        if (latestDate > fields.expiryDate.getTime()) warnings.push({
          batchNumber: fields.batchNumber,
          warning: 'Incoming batch expires before existing stock; place it in front and follow FEFO.',
        });
        latestByItem.set(key, Math.max(latestDate, fields.expiryDate.getTime()));
      }

      const created = await BatchItem.insertMany(valid.map(({ fields }) => ({
        ...fields, pharmacyId, addedBy: actor, status: 'active',
      })), { session, ordered: true });
      await AuditEvent.insertMany(created.map((batch) => ({
        action: 'IMPORT_BATCH', actor, pharmacyId, batchId: batch._id,
        details: { itemName: batch.itemName, batchNumber: batch.batchNumber, quantity: batch.quantity, expiryDate: batch.expiryDate },
      })), { session, ordered: true });
      return { created, warnings };
    });

    if (result.conflict) {
      return res.status(409).json({ message: 'Import rejected; no batches were created because batch numbers already exist', errors: result.errors });
    }
    const { created, warnings } = result;
    res.status(201).json({
      message: 'Imported ' + created.length + ' batch(es).',
      imported: created.length,
      failed: 0,
      created,
      ...(warnings.length && { warnings }),
    });
  } catch (err) {
    if (isDuplicateKey(err)) return res.status(409).json({ message: 'Import rejected; duplicate batch number. No batches were created.' });
    next(err);
  }
};

module.exports = { previewImport, confirmImport };
