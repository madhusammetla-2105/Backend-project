const mongoose = require('mongoose');
const BatchItem = require('../models/BatchItem');
const { auditLogger } = require('../utils/auditLogger');

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const getUserId = (req) => req.user.userId || req.user.id;

const getBatches = async (req, res, next) => {
  try {
    const {
      search,
      category,
      maxDays,
      status,
      sortBy = 'expiryDate',
      order = 'asc',
      page = 1,
      limit = 20,
    } = req.query;

    const filter = { addedBy: getUserId(req) };
    if (search) {
      filter.$or = [
        { itemName: { $regex: search, $options: 'i' } },
        { batchNumber: { $regex: search, $options: 'i' } },
      ];
    }
    if (category) filter.category = category;
    if (status) filter.status = status;
    if (maxDays) {
      const now = new Date();
      filter.expiryDate = {
        $gte: now,
        $lte: new Date(now.getTime() + Number(maxDays) * MS_PER_DAY),
      };
    }

    const pageNum = Number(page);
    const limitNum = Number(limit);
    const sortOrder = order === 'desc' ? -1 : 1;

    const [items, total] = await Promise.all([
      BatchItem.find(filter)
        .populate('addedBy', 'name email role')
        .sort({ [sortBy]: sortOrder })
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum),
      BatchItem.countDocuments(filter),
    ]);

    res.json({ items, total, page: pageNum, pages: Math.ceil(total / limitNum) });
  } catch (err) {
    next(err);
  }
};

const createBatch = async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const { itemName, category, batchNumber, supplier, shelfLocation, quantity, expiryDate } = req.body;
    if (!itemName || !category || !batchNumber || !expiryDate || quantity == null) {
      return res.status(400).json({ message: 'itemName, category, batchNumber, quantity and expiryDate are required' });
    }

    const existingEarlier = await BatchItem.findOne({
      addedBy: userId,
      itemName,
      status: 'active',
      expiryDate: { $lt: new Date(expiryDate) },
    });

    const batch = await BatchItem.create({
      itemName,
      category,
      batchNumber,
      supplier,
      shelfLocation,
      quantity: Number(quantity),
      expiryDate,
      status: 'active',
      addedBy: userId,
    });

    auditLogger({
      action: 'RECEIVE_BATCH',
      actor: userId,
      batchId: batch._id,
      details: { itemName, batchNumber, quantity: Number(quantity), expiryDate },
    });

    res.status(201).json({
      message: 'Batch created',
      batch,
      ...(existingEarlier && {
        outOfOrderWarning: true,
        warning: `Warning: existing active stock of "${itemName}" expires earlier (${existingEarlier.expiryDate.toISOString()}) — consider dispensing that first (FEFO).`,
      }),
    });
  } catch (err) {
    next(err);
  }
};

const dispenseBatch = async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const { id } = req.params;
    const qty = Number(req.body.quantity);
    if (!qty || qty <= 0) {
      return res.status(400).json({ message: 'A positive quantity is required' });
    }

    const lookup = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { batchNumber: id };
    const batch = await BatchItem.findOne({ ...lookup, addedBy: userId });
    if (!batch) {
      return res.status(404).json({ message: 'Batch not found' });
    }

    if (batch.status !== 'active') {
      return res.status(400).json({ message: `Cannot dispense: batch is ${batch.status}`, status: batch.status });
    }

    if (new Date(batch.expiryDate) <= new Date()) {
      auditLogger({
        action: 'BLOCKED_EXPIRED',
        actor: userId,
        batchId: batch._id,
        details: { itemName: batch.itemName, expiryDate: batch.expiryDate },
      });
      return res.status(400).json({ message: 'Cannot dispense: batch has expired', status: 'expired' });
    }

    if (qty > batch.quantity) {
      return res.status(400).json({
        message: `Requested quantity ${qty} exceeds available ${batch.quantity}`,
        available: batch.quantity,
      });
    }

    batch.quantity -= qty;
    if (batch.quantity === 0) batch.status = 'disposed';
    await batch.save();

    auditLogger({
      action: 'DISPENSE_BATCH',
      actor: userId,
      batchId: batch._id,
      details: { itemName: batch.itemName, quantityDispensed: qty, remaining: batch.quantity },
    });

    res.json({ message: 'Dispensed successfully', batch });
  } catch (err) {
    next(err);
  }
};

const updateBatchStatus = async (req, res, next, status, action, message) => {
  try {
    const userId = getUserId(req);
    const batch = await BatchItem.findOne({ _id: req.params.id, addedBy: userId });
    if (!batch) {
      return res.status(404).json({ message: 'Batch not found' });
    }

    batch.status = status;
    await batch.save();

    auditLogger({
      action,
      actor: userId,
      batchId: batch._id,
      details: { itemName: batch.itemName },
    });

    res.json({ message, batch });
  } catch (err) {
    next(err);
  }
};

const quarantineBatch = (req, res, next) =>
  updateBatchStatus(req, res, next, 'quarantined', 'QUARANTINE_BATCH', 'Batch quarantined');

const returnBatch = (req, res, next) =>
  updateBatchStatus(req, res, next, 'returned_to_distributor', 'RETURN_INITIATED', 'Batch returned to distributor');

const deleteBatch = async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const batch = await BatchItem.findOneAndDelete({ _id: req.params.id, addedBy: userId });
    if (!batch) {
      return res.status(404).json({ message: 'Batch not found' });
    }

    auditLogger({
      action: 'DELETE_BATCH',
      actor: userId,
      batchId: req.params.id,
      details: { itemName: batch.itemName, batchNumber: batch.batchNumber },
    });

    res.json({ message: 'Batch deleted' });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getBatches,
  createBatch,
  dispenseBatch,
  quarantineBatch,
  returnBatch,
  deleteBatch,
};
