const mongoose = require('mongoose');
const { CATEGORIES, STATUSES, MAX_QUANTITY, normalizedKey } = require('../utils/inventoryValidation');

const batchItemSchema = new mongoose.Schema(
  {
    pharmacyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Pharmacy',
      required: true,
      immutable: true,
    },
    itemName: { type: String, required: true, trim: true, maxlength: 200 },
    itemKey: { type: String, required: true, select: false },
    category: { type: String, enum: CATEGORIES, required: true },
    batchNumber: { type: String, required: true, trim: true, maxlength: 120 },
    batchKey: { type: String, required: true, select: false },
    supplier: { type: String, trim: true, maxlength: 200 },
    shelfLocation: { type: String, trim: true, maxlength: 120 },
    quantity: {
      type: Number,
      required: true,
      min: 0,
      max: MAX_QUANTITY,
      validate: { validator: Number.isSafeInteger, message: 'Quantity must be a whole number' },
    },
    expiryDate: { type: Date, required: true },
    status: { type: String, enum: STATUSES, default: 'active' },
    addedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.itemKey;
        delete ret.batchKey;
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Keep import, receipt, seed scripts, and direct validated model writes consistent.
batchItemSchema.pre('validate', function () {
  if (this.itemName) this.itemKey = normalizedKey(this.itemName);
  if (this.batchNumber) this.batchKey = normalizedKey(this.batchNumber);
});

batchItemSchema.index({ pharmacyId: 1, expiryDate: 1, _id: 1 });
batchItemSchema.index({ pharmacyId: 1, status: 1, expiryDate: 1 });
batchItemSchema.index({ pharmacyId: 1, itemKey: 1, category: 1, status: 1, expiryDate: 1 });
batchItemSchema.index({ pharmacyId: 1, batchKey: 1 }, {
  unique: true,
  // Unscoped legacy records must be explicitly assigned to a pharmacy by a reviewed migration;
  // do not silently associate them or force a duplicate null key at startup.
  partialFilterExpression: { pharmacyId: { $type: 'objectId' }, batchKey: { $type: 'string' } },
});

module.exports = mongoose.model('BatchItem', batchItemSchema);
