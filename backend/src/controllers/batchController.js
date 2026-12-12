import mongoose from 'mongoose';
import BatchItem from '../models/BatchItem.js';
import User from '../models/User.js';
import { auditLogger } from '../utils/auditLogger.js';

const now = () => new Date();

/**
 * Helper: classify a batch into an expiry bucket.
 * Safe > 180d; Monitor/Return Window 31–180d; Critical/Expired ≤30d or past expiry.
 */
const expiryBucket = (expiryDate) => {
  const days = Math.ceil((new Date(expiryDate) - now()) / (1000 * 60 * 60 * 24));
  if (days <= 0) return 'Expired';
  if (days <= 30) return 'Critical';
  if (days <= 180) return 'Monitor';
  return 'Safe';
};

/**
 * GET /api/batches
 * List batches with search ($regex on itemName+batchNumber), category filter,
 * maxDays cutoff, status filter, sort (default FEFO expiryDate asc), pagination.
 * Roles: clerk, pharmacist, admin
 */
export const getBatches = async (req, res, next) => {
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

    const filter = {};

    if (search) {
      filter.$or = [
        { itemName: { $regex: search, $options: 'i' } },
        { batchNumber: { $regex: search, $options: 'i' } },
      ];
    }
    if (category) filter.category = category;
    if (status) filter.status = status;

    // maxDays: only batches expiring within N days from now
    if (maxDays) {
      const cutoff = new Date(Date.now() + Number(maxDays) * 24 * 60 * 60 * 1000);
      filter.expiryDate = { $lte: cutoff, $gte: now() };
    }

    const sortOrder = order === 'desc' ? -1 : 1;
    const skip = (Number(page) - 1) * Number(limit);

    const [items, total] = await Promise.all([
      BatchItem.find(filter)
        .populate('addedBy', 'name email role')
        .sort({ [sortBy]: sortOrder })
        .skip(skip)
        .limit(Number(limit)),
      BatchItem.countDocuments(filter),
    ]);

    res.json({
      items,
      total,
      page: Number(page),
      pages: Math.ceil(total / Number(limit)),
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/batches
 * Create a new batch. Flags out-of-order warning when the new batch expires
 * earlier than existing active stock of the same itemName.
 * Roles: clerk, pharmacist, admin
 */
export const createBatch = async (req, res, next) => {
  try {
    const {
      itemName, category, batchNumber, supplier, shelfLocation, quantity, expiryDate,
    } = req.body;

    if (!itemName || !category || !batchNumber || !expiryDate || quantity == null) {
      return res.status(400).json({ message: 'itemName, category, batchNumber, quantity and expiryDate are required' });
    }

    // Out-of-order check: earlier-expiry active stock already on shelf
    const existingEarlier = await BatchItem.findOne({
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
      addedBy: req.user.userId,
    });

    auditLogger({
      action: 'RECEIVE_BATCH',
      actor: req.user.userId,
      batchId: batch._id,
      details: { itemName, batchNumber, quantity: Number(quantity), expiryDate },
    });

    res.status(201).json({
      message: 'Batch created',
      batch,
      ...(existingEarlier
        ? {
            outOfOrderWarning: true,
            warning: `Warning: existing active stock of "${itemName}" expires earlier (${existingEarlier.expiryDate.toISOString()}) — consider dispensing that first (FEFO).`,
          }
        : {}),
    });
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /api/batches/:id/dispense
 * FEFO dispense: deduct quantity from the earliest valid active batch.
 * Blocked (400) if status !== 'active' or expiryDate <= now.
 * Role: pharmacist
 */
export const dispenseBatch = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { quantity } = req.body;

    if (!quantity || Number(quantity) <= 0) {
      return res.status(400).json({ message: 'A positive quantity is required' });
    }

    // Accept either a MongoDB _id (ObjectId) or a human-friendly batchNumber string.
    const isObjectId = mongoose.Types.ObjectId.isValid(id);
    const batch = await BatchItem.findOne(isObjectId ? { _id: id } : { batchNumber: id });
    if (!batch) {
      return res.status(404).json({ message: 'Batch not found' });
    }

    if (batch.status !== 'active') {
      return res.status(400).json({
        message: `Cannot dispense: batch is ${batch.status}`,
        status: batch.status,
      });
    }

    if (new Date(batch.expiryDate) <= now()) {
      auditLogger({
        action: 'BLOCKED_EXPIRED',
        actor: req.user.userId,
        batchId: batch._id,
        details: { itemName: batch.itemName, expiryDate: batch.expiryDate },
      });
      return res.status(400).json({
        message: 'Cannot dispense: batch has expired',
        status: 'expired',
      });
    }

    if (Number(quantity) > batch.quantity) {
      return res.status(400).json({
        message: `Requested quantity ${quantity} exceeds available ${batch.quantity}`,
        available: batch.quantity,
      });
    }

    batch.quantity = batch.quantity - Number(quantity);
    if (batch.quantity === 0) {
      batch.status = 'disposed';
    }
    await batch.save();

    auditLogger({
      action: 'DISPENSE_BATCH',
      actor: req.user.userId,
      batchId: batch._id,
      details: { itemName: batch.itemName, quantityDispensed: Number(quantity), remaining: batch.quantity },
    });

    res.json({
      message: 'Dispensed successfully',
      batch,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /api/batches/:id/quarantine
 * Quarantine a batch (blocks dispensing). Role: pharmacist
 */
export const quarantineBatch = async (req, res, next) => {
  try {
    const { id } = req.params;
    const batch = await BatchItem.findById(id);
    if (!batch) {
      return res.status(404).json({ message: 'Batch not found' });
    }

    batch.status = 'quarantined';
    await batch.save();

    auditLogger({
      action: 'QUARANTINE_BATCH',
      actor: req.user.userId,
      batchId: batch._id,
      details: { itemName: batch.itemName },
    });

    res.json({ message: 'Batch quarantined', batch });
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /api/batches/:id/return
 * Mark batch as returned to distributor. Role: pharmacist
 */
export const returnBatch = async (req, res, next) => {
  try {
    const { id } = req.params;
    const batch = await BatchItem.findById(id);
    if (!batch) {
      return res.status(404).json({ message: 'Batch not found' });
    }

    batch.status = 'returned_to_distributor';
    await batch.save();

    auditLogger({
      action: 'RETURN_INITIATED',
      actor: req.user.userId,
      batchId: batch._id,
      details: { itemName: batch.itemName },
    });

    res.json({ message: 'Batch returned to distributor', batch });
  } catch (err) {
    next(err);
  }
};

/**
 * DELETE /api/batches/:id
 * Delete a mistaken record. Role: admin
 */
export const deleteBatch = async (req, res, next) => {
  try {
    const { id } = req.params;
    const batch = await BatchItem.findByIdAndDelete(id);
    if (!batch) {
      return res.status(404).json({ message: 'Batch not found' });
    }

    auditLogger({
      action: 'DELETE_BATCH',
      actor: req.user.userId,
      batchId: id,
      details: { itemName: batch.itemName, batchNumber: batch.batchNumber },
    });

    res.json({ message: 'Batch deleted' });
  } catch (err) {
    next(err);
  }
};
