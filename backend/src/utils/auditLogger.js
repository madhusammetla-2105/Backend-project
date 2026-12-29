const AuditEvent = require('../models/AuditEvent');

/** The mutation and its audit event commit together, or neither commits. */
const auditLogger = async (record, session) => {
  if (!session?.inTransaction()) throw new Error('Inventory audit requires an active transaction');
  await AuditEvent.create([record], { session });
};

const auditLine = (record) => JSON.stringify({
  timestamp: record.timestamp,
  action: record.action,
  actor: record.actor,
  batchId: record.batchId,
  pharmacyId: record.pharmacyId,
  details: record.details,
}) + '\n';

module.exports = { auditLogger, auditLine };
