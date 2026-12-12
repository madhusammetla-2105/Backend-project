import mongoose from 'mongoose';

const batchItemSchema = new mongoose.Schema(
  {
    itemName: {
      type: String,
      required: [true, 'Item name is required'],
      trim: true,
      index: true,
    },
    category: {
      type: String,
      enum: ['medicine', 'lab_kit', 'consumable'],
      required: [true, 'Category is required'],
      index: true,
    },
    batchNumber: {
      type: String,
      required: [true, 'Batch number is required'],
      trim: true,
      index: true,
    },
    supplier: {
      type: String,
      trim: true,
    },
    shelfLocation: {
      type: String,
      trim: true,
    },
    quantity: {
      type: Number,
      required: [true, 'Quantity is required'],
      min: [0, 'Quantity cannot be negative'],
    },
    expiryDate: {
      type: Date,
      required: [true, 'Expiry date is required'],
      index: true,
    },
    status: {
      type: String,
      enum: ['active', 'quarantined', 'returned_to_distributor', 'disposed'],
      default: 'active',
      index: true,
    },
    addedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true }
);

// Compound index for common query patterns
batchItemSchema.index({ itemName: 1, expiryDate: 1 });
batchItemSchema.index({ status: 1, expiryDate: 1 });

export default mongoose.model('BatchItem', batchItemSchema);
