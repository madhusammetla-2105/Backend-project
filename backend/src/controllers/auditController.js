const mongoose = require('mongoose');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { createGzip } = require('zlib');
const AuditEvent = require('../models/AuditEvent');
const { auditLine } = require('../utils/auditLogger');
const { InventoryError } = require('../utils/inventoryValidation');

const TRACKED_ACTIONS = [
  'QUARANTINE_BATCH', 'BLOCKED_EXPIRED', 'BLOCKED_CRITICAL', 'BLOCKED_FEFO', 'RETURN_INITIATED',
];

const openCursor = (req) => {
  if (!mongoose.isObjectIdOrHexString(req.user?.pharmacyId)) {
    throw new InventoryError(403, 'Valid pharmacy membership is required');
  }
  return AuditEvent.find({ pharmacyId: req.user.pharmacyId })
    .sort({ timestamp: 1, _id: 1 }).lean().cursor({ batchSize: 100 });
};

const getAuditSummary = async (req, res, next) => {
  let cursor;
  try {
    cursor = openCursor(req);
    const counts = Object.fromEntries(TRACKED_ACTIONS.map((a) => [a, 0]));
    let totalEvents = 0;
    let logSizeBytes = 0;
    for await (const record of cursor) {
      totalEvents++;
      logSizeBytes += Buffer.byteLength(auditLine(record), 'utf8');
      if (Object.hasOwn(counts, record.action)) counts[record.action]++;
    }
    res.json({ totalEvents, counts, logSizeBytes, storage: 'mongodb' });
  } catch (err) {
    next(err);
  } finally {
    await cursor?.close().catch(() => {});
  }
};

const exportAudit = async (req, res, next) => {
  let cursor;
  try {
    cursor = openCursor(req);
    async function* lines() {
      for await (const record of cursor) yield auditLine(record);
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', 'attachment; filename="batch_audit.log.gz"');
    await pipeline(Readable.from(lines()), createGzip(), res);
  } catch (err) {
    if (!res.headersSent && !res.destroyed) next(err);
    else if (!res.destroyed) res.destroy(err);
  } finally {
    await cursor?.close().catch(() => {});
  }
};

module.exports = { getAuditSummary, exportAudit };
