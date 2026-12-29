const mongoose = require('mongoose');

const ACTIONS = Object.freeze([
  'RECEIVE_BATCH', 'IMPORT_BATCH', 'DISPENSE_BATCH',
  'BLOCKED_EXPIRED', 'BLOCKED_CRITICAL', 'BLOCKED_FEFO',
  'QUARANTINE_BATCH', 'RETURN_INITIATED', 'DELETE_BATCH',
]);

const auditEventSchema = new mongoose.Schema({
  pharmacyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Pharmacy', required: true, immutable: true },
  timestamp: { type: Date, default: Date.now, required: true, immutable: true },
  action: { type: String, enum: ACTIONS, required: true, immutable: true },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  batchId: { type: mongoose.Schema.Types.ObjectId, ref: 'BatchItem', required: true, immutable: true },
  details: { type: mongoose.Schema.Types.Mixed, required: true, immutable: true },
}, { versionKey: false });

auditEventSchema.index({ pharmacyId: 1, timestamp: 1, _id: 1 });

module.exports = mongoose.model('AuditEvent', auditEventSchema);
