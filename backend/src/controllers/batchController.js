const mongoose = require('mongoose');
const BatchItem = require('../models/BatchItem');
const { auditLogger } = require('../utils/auditLogger');
const { withInventoryTransaction } = require('../utils/inventoryTransactions');
const { receiveBatch, firstDispensableBatch } = require('../utils/inventoryMutations');
const {
  CATEGORIES, STATUSES, InventoryError, normalizedKey, calendarCutoff, expiryBucket,
  validateBatch, positiveQuantity, readIntegerParam, readText, isDuplicateKey,
} = require('../utils/inventoryValidation');

const SORT_FIELDS = new Set([
  'expiryDate', 'itemName', 'batchNumber', 'quantity', 'status', 'category', 'createdAt', 'updatedAt',
]);

const pharmacyObjectId = (req) => {
  if (!mongoose.isObjectIdOrHexString(req.user?.pharmacyId)) {
    throw new InventoryError(403, 'Valid pharmacy membership is required');
  }
  return new mongoose.Types.ObjectId(req.user.pharmacyId);
};

const optionalEnum = (value, values, label) => {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || !values.includes(value)) {
    throw new InventoryError(400, 'Invalid ' + label);
  }
  return value;
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getSummary = async (pharmacyId, cutoff) => {
  const [totals] = await BatchItem.aggregate([
    { $match: { pharmacyId } },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        active: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } },
        quarantined: { $sum: { $cond: [{ $eq: ['$status', 'quarantined'] }, 1, 0] } },
        criticalExpired: { $sum: { $cond: [{ $and: [
          { $in: ['$status', ['active', 'quarantined']] },
          { $gt: ['$quantity', 0] },
          { $lte: ['$expiryDate', cutoff] },
        ] }, 1, 0] } },
      },
    },
  ]).option({ maxTimeMS: 5000 });
  return totals
    ? { total: totals.total, active: totals.active, quarantined: totals.quarantined, criticalExpired: totals.criticalExpired }
    : { total: 0, active: 0, quarantined: 0, criticalExpired: 0 };
};

const addEligibility = async (items, pharmacyId, now) => {
  const cutoff = calendarCutoff(now, 30);
  const productKeys = [...new Set(items.map((item) => item.itemKey).filter(Boolean))];
  const validFirst = productKeys.length
    ? await BatchItem.aggregate([
      { $match: {
        pharmacyId, itemKey: { $in: productKeys }, status: 'active', quantity: { $gt: 0 },
        expiryDate: { $gt: cutoff },
      } },
      { $group: { _id: { itemKey: '$itemKey', category: '$category' }, expiryDate: { $min: '$expiryDate' } } },
    ]).option({ maxTimeMS: 5000 })
    : [];
  const byKey = new Map(validFirst.map((first) => [
    JSON.stringify([first._id.itemKey, first._id.category]), first.expiryDate.getTime(),
  ]));

  return items.map(({ itemKey, batchKey: _batchKey, __v: _version, ...item }) => {
    const bucket = expiryBucket(item.expiryDate, now);
    let reason;
    if (item.status !== 'active') reason = 'Batch is ' + item.status.replace(/_/g, ' ');
    else if (item.quantity <= 0) reason = 'Batch is out of stock';
    else if (bucket === 'Expired') reason = 'Batch has expired';
    else if (bucket === 'Critical') reason = 'Batch expires within 30 days';
    else if (!itemKey) reason = 'Inventory record requires migration';
    else if (byKey.get(JSON.stringify([itemKey, item.category])) !== item.expiryDate.getTime()) {
      reason = 'Dispense an earlier eligible batch first (FEFO)';
    }
    return {
      ...item, expiryBucket: bucket, dispensable: !reason, fefoNext: !reason,
      ...(reason && { dispenseBlockedReason: reason }),
    };
  });
};

const getBatches = async (req, res, next) => {
  try {
    const pharmacyId = pharmacyObjectId(req);
    const { search, category, maxDays, status, sortBy = 'expiryDate', order = 'asc', page, limit } = req.query;
    const pageNum = readIntegerParam(page, 1, 'page', 1, 10000);
    const limitNum = readIntegerParam(limit, 20, 'limit', 1, 100);
    const days = readIntegerParam(maxDays, undefined, 'maxDays', 0, 3650);
    const sort = typeof sortBy === 'string' && SORT_FIELDS.has(sortBy) ? sortBy : null;
    if (!sort || !['asc', 'desc'].includes(order)) throw new InventoryError(400, 'Invalid sort options');
    const now = new Date();
    const filter = { pharmacyId };
    const searchText = readText(search, 'Search', 120, true);
    if (searchText) {
      const literal = escapeRegex(searchText);
      filter.$or = [
        { itemName: { $regex: literal, $options: 'i' } },
        { batchNumber: { $regex: literal, $options: 'i' } },
      ];
    }
    const categoryValue = optionalEnum(category, CATEGORIES, 'category');
    const statusValue = optionalEnum(status, STATUSES, 'status');
    if (categoryValue) filter.category = categoryValue;
    if (statusValue) filter.status = statusValue;
    if (days !== undefined) filter.expiryDate = { $gte: now, $lte: calendarCutoff(now, days) };

    const [items, total, summary] = await Promise.all([
      BatchItem.find(filter).select('+itemKey').sort({ [sort]: order === 'asc' ? 1 : -1, _id: 1 })
        .skip((pageNum - 1) * limitNum).limit(limitNum).maxTimeMS(5000).lean(),
      BatchItem.countDocuments(filter).maxTimeMS(5000),
      getSummary(pharmacyId, calendarCutoff(now, 30)),
    ]);
    const eligibleItems = await addEligibility(items, pharmacyId, now);
    res.json({ items: eligibleItems, total, page: pageNum, pages: Math.ceil(total / limitNum), summary });
  } catch (err) {
    next(err);
  }
};

const createBatch = async (req, res, next) => {
  try {
    const fields = validateBatch(req.body);
    const received = await withInventoryTransaction(req.user, (context) => receiveBatch(fields, context));
    res.status(201).json({ message: 'Batch created', ...received });
  } catch (err) {
    if (isDuplicateKey(err)) return res.status(409).json({ message: 'Batch number is already registered in this pharmacy' });
    next(err);
  }
};

const findBatchForDispense = async (id, context) => {
  const { pharmacyId, session } = context;
  if (mongoose.isObjectIdOrHexString(id)) {
    const byId = await BatchItem.findOne({ pharmacyId, _id: id }).select('+itemKey').session(session);
    if (byId) return byId;
  }
  return BatchItem.findOne({ pharmacyId, batchKey: normalizedKey(id) }).select('+itemKey').session(session);
};

const blocked = (message, extra) => ({ status: 400, body: { message, ...extra } });
const notFound = () => ({ status: 404, body: { message: 'Batch not found' } });

const dispenseBatch = async (req, res, next) => {
  try {
    const id = readText(req.params.id, 'Batch ID or number', 120);
    const qty = positiveQuantity(req.body?.quantity);
    const result = await withInventoryTransaction(req.user, async (context) => {
      const { session, pharmacyId, actor, now } = context;
      const batch = await findBatchForDispense(id, context);
      if (!batch) return notFound();
      if (batch.status !== 'active') {
        return blocked('Cannot dispense: batch is ' + batch.status, { status: batch.status });
      }
      const bucket = expiryBucket(batch.expiryDate, now);
      if (bucket === 'Expired' || bucket === 'Critical') {
        await auditLogger({
          action: bucket === 'Expired' ? 'BLOCKED_EXPIRED' : 'BLOCKED_CRITICAL',
          actor, pharmacyId, batchId: batch._id,
          details: { itemName: batch.itemName, expiryDate: batch.expiryDate },
        }, session);
        return bucket === 'Expired'
          ? blocked('Cannot dispense: batch has expired', { status: 'expired' })
          : blocked('Cannot dispense: batch expires within 30 days', { status: 'critical' });
      }
      if (qty > batch.quantity) {
        return blocked('Requested quantity ' + qty + ' exceeds available ' + batch.quantity, { available: batch.quantity });
      }
      if (!batch.itemKey) return blocked('Inventory record requires migration');
      const earliest = await firstDispensableBatch(batch, context);
      if (!earliest) return blocked('No eligible stock is available');
      if (earliest.expiryDate < batch.expiryDate) {
        await auditLogger({
          action: 'BLOCKED_FEFO', actor, pharmacyId, batchId: batch._id,
          details: { itemName: batch.itemName, earliestBatch: earliest.batchNumber, attemptedBatch: batch.batchNumber },
        }, session);
        return blocked('FEFO: dispense earlier-expiring batch ' + earliest.batchNumber + ' first', {
          nextBatch: { id: earliest._id, batchNumber: earliest.batchNumber, expiryDate: earliest.expiryDate },
        });
      }

      // Keep the conditional stock guard even inside the serialized transaction.
      const updated = await BatchItem.findOneAndUpdate({
        _id: batch._id, pharmacyId, status: 'active',
        quantity: { $gte: qty }, expiryDate: { $gt: calendarCutoff(now, 30) },
      }, {
        $inc: { quantity: -qty },
        ...(qty === batch.quantity ? { $set: { status: 'disposed' } } : {}),
      }, { returnDocument: 'after', session, runValidators: true });
      if (!updated) return blocked('Stock changed; please refresh and retry');

      await auditLogger({
        action: 'DISPENSE_BATCH', actor, pharmacyId, batchId: updated._id,
        details: { itemName: updated.itemName, quantityDispensed: qty, remaining: updated.quantity },
      }, session);
      return { status: 200, body: { message: 'Dispensed successfully', batch: updated } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
};

const updateBatchStatus = async (req, res, next, status, action, message, allowedStatuses) => {
  try {
    const id = req.params.id;
    if (!mongoose.isObjectIdOrHexString(id)) return res.status(404).json(notFound().body);
    const result = await withInventoryTransaction(req.user, async ({ session, pharmacyId, actor }) => {
      const batch = await BatchItem.findOne({ _id: id, pharmacyId }).session(session);
      if (!batch) return notFound();
      if (!allowedStatuses.includes(batch.status) || batch.quantity <= 0) {
        return blocked('Cannot change status of a batch that is ' + batch.status);
      }
      const previousStatus = batch.status;
      const updated = await BatchItem.findOneAndUpdate(
        { _id: id, pharmacyId, status: previousStatus, quantity: { $gt: 0 } },
        { $set: { status } }, { returnDocument: 'after', session, runValidators: true }
      );
      if (!updated) return blocked('Stock changed; please refresh and retry');

      await auditLogger({
        action, actor, pharmacyId, batchId: updated._id,
        details: { itemName: updated.itemName, previousStatus, quantity: updated.quantity },
      }, session);
      return { status: 200, body: { message, batch: updated } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
};

const quarantineBatch = (req, res, next) =>
  updateBatchStatus(req, res, next, 'quarantined', 'QUARANTINE_BATCH', 'Batch quarantined', ['active']);

const returnBatch = (req, res, next) =>
  updateBatchStatus(req, res, next, 'returned_to_distributor', 'RETURN_INITIATED', 'Batch returned to distributor', ['active', 'quarantined']);

const deleteBatch = async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!mongoose.isObjectIdOrHexString(id)) return res.status(404).json(notFound().body);
    const result = await withInventoryTransaction(req.user, async ({ session, pharmacyId, actor }) => {
      const batch = await BatchItem.findOneAndDelete({ _id: id, pharmacyId }, { session });
      if (!batch) return notFound();
      await auditLogger({
        action: 'DELETE_BATCH', actor, pharmacyId, batchId: batch._id,
        details: { itemName: batch.itemName, batchNumber: batch.batchNumber, quantity: batch.quantity, status: batch.status },
      }, session);
      return { status: 200, body: { message: 'Batch deleted' } };
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
};

module.exports = { getBatches, createBatch, dispenseBatch, quarantineBatch, returnBatch, deleteBatch };
