import mongoose from 'mongoose';
import BatchItem from '../models/BatchItem.js';
import { auditLogger } from '../utils/auditLogger.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * GET /api/batches — search, filter, sort (FEFO by default), and paginate batches.
 */
export async function getBatches(req, res, next) {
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

    const filter = { addedBy: req.user.userId };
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

    const ALLOWED_SORT_FIELDS = ['expiryDate', 'itemName', 'batchNumber', 'status', 'createdAt', 'updatedAt'];
    const safeSortBy = ALLOWED_SORT_FIELDS.includes(sortBy) ? sortBy : 'expiryDate';

    const pageNum = Number(page);
    const limitNum = Number(limit);
    const sortOrder = order === 'desc' ? -1 : 1;

    const [items, total] = await Promise.all([
      BatchItem.find(filter)
        .populate('addedBy', 'name email role')
        .sort({ [safeSortBy]: sortOrder })
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum),
      BatchItem.countDocuments(filter),
    ]);

    res.json({ items, total, page: pageNum, pages: Math.ceil(total / limitNum) });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/batches — create a batch and warn if earlier-expiring stock exists.
 */
export async function createBatch(req, res, next) {
  try {
    const { itemName, category, batchNumber, supplier, shelfLocation, quantity, expiryDate } = req.body;
    if (!itemName || !category || !batchNumber || !expiryDate || quantity == null) {
      return res.status(400).json({ message: 'itemName, category, batchNumber, quantity and expiryDate are required' });
    }

    const existingEarlier = await BatchItem.findOne({
      itemName,
      addedBy: req.user.userId,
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
      ...(existingEarlier && {
        outOfOrderWarning: true,
        warning: `Warning: existing active stock of "${itemName}" expires earlier (${existingEarlier.expiryDate.toISOString()}) — consider dispensing that first (FEFO).`,
      }),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * PUT /api/batches/:id/dispense — deduct quantity from an active, unexpired batch.
 */
export async function dispenseBatch(req, res, next) {
  try {
    const { id } = req.params;
    const qty = Number(req.body.quantity);
    if (!qty || qty <= 0) {
      return res.status(400).json({ message: 'A positive quantity is required' });
    }

    // Accept either a MongoDB _id or a human-readable batchNumber.
    const query = mongoose.Types.ObjectId.isValid(id)
      ? { _id: id, addedBy: req.user.userId }
      : { batchNumber: id, addedBy: req.user.userId };
    const batch = await BatchItem.findOne(query);
    if (!batch) {
      return res.status(404).json({ message: 'Batch not found' });
    }

    if (batch.status !== 'active') {
      return res.status(400).json({ message: `Cannot dispense: batch is ${batch.status}`, status: batch.status });
    }

    if (new Date(batch.expiryDate) <= new Date()) {
      auditLogger({
        action: 'BLOCKED_EXPIRED',
        actor: req.user.userId,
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
      actor: req.user.userId,
      batchId: batch._id,
      details: { itemName: batch.itemName, quantityDispensed: qty, remaining: batch.quantity },
    });

    res.json({ message: 'Dispensed successfully', batch });
  } catch (err) {
    next(err);
  }
}

async function updateBatchStatus(req, res, next, status, action, message) {
  try {
    const batch = await BatchItem.findOne({ _id: req.params.id, addedBy: req.user.userId });
    if (!batch) {
      return res.status(404).json({ message: 'Batch not found' });
    }

    batch.status = status;
    await batch.save();

    auditLogger({
      action,
      actor: req.user.userId,
      batchId: batch._id,
      details: { itemName: batch.itemName },
    });

    res.json({ message, batch });
  } catch (err) {
    next(err);
  }
}

export function quarantineBatch(req, res, next) {
  return updateBatchStatus(req, res, next, 'quarantined', 'QUARANTINE_BATCH', 'Batch quarantined');
}

export function returnBatch(req, res, next) {
  return updateBatchStatus(req, res, next, 'returned_to_distributor', 'RETURN_INITIATED', 'Batch returned to distributor');
}

/**
 * DELETE /api/batches/:id — remove a mistaken batch record (admin only).
 */
export async function deleteBatch(req, res, next) {
  try {
    const batch = await BatchItem.findOneAndDelete({ _id: req.params.id, addedBy: req.user.userId });
    if (!batch) {
      return res.status(404).json({ message: 'Batch not found' });
    }

    auditLogger({
      action: 'DELETE_BATCH',
      actor: req.user.userId,
      batchId: req.params.id,
      details: { itemName: batch.itemName, batchNumber: batch.batchNumber },
    });

    res.json({ message: 'Batch deleted' });
  } catch (err) {
    next(err);
  }
}
