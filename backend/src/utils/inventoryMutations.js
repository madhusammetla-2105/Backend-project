const BatchItem = require('../models/BatchItem');
const { auditLogger } = require('./auditLogger');
const { InventoryError, calendarCutoff } = require('./inventoryValidation');

const receiveBatch = async (fields, context, action = 'RECEIVE_BATCH') => {
  const { session, pharmacyId, actor } = context;
  if (await BatchItem.exists({ pharmacyId, batchKey: fields.batchKey }).session(session)) {
    throw new InventoryError(409, 'Batch number is already registered in this pharmacy');
  }
  // An earlier-expiring new delivery belongs in front of stock that expires later.
  const existingLater = await BatchItem.findOne({
    pharmacyId,
    itemKey: fields.itemKey,
    category: fields.category,
    status: 'active',
    quantity: { $gt: 0 },
    expiryDate: { $gt: fields.expiryDate },
  }).sort({ expiryDate: 1 }).session(session);
  const [batch] = await BatchItem.create([{
    ...fields,
    pharmacyId,
    addedBy: actor,
    status: 'active',
  }], { session });

  await auditLogger({
    action,
    actor,
    pharmacyId,
    batchId: batch._id,
    details: {
      itemName: batch.itemName,
      batchNumber: batch.batchNumber,
      quantity: batch.quantity,
      expiryDate: batch.expiryDate,
    },
  }, session);

  const warning = existingLater
    ? 'Incoming batch "' + batch.batchNumber + '" expires before existing stock of "' + batch.itemName + '" (' +
      existingLater.batchNumber + '). Place the earlier-expiring batch in front and follow FEFO.'
    : null;
  return { batch, ...(warning && { outOfOrderWarning: true, warning }) };
};

const firstDispensableBatch = (batch, context) => {
  const { pharmacyId, session, now } = context;
  return BatchItem.findOne({
    pharmacyId,
    itemKey: batch.itemKey,
    category: batch.category,
    status: 'active',
    quantity: { $gt: 0 },
    expiryDate: { $gt: calendarCutoff(now, 30) },
  }).select('_id batchNumber expiryDate').sort({ expiryDate: 1, _id: 1 }).session(session);
};

module.exports = { receiveBatch, firstDispensableBatch };
