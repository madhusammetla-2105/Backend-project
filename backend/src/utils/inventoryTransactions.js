const mongoose = require('mongoose');
const Pharmacy = require('../models/Pharmacy');
const { InventoryError } = require('./inventoryValidation');

/** A first write on the pharmacy document serializes all its inventory mutations.
 * MongoDB retries transient conflicts against a fresh snapshot, so two FEFO decisions
 * or concurrent deductions cannot independently commit against stale stock.
 */
const withInventoryTransaction = async (user, operation) => {
  const pharmacyId = user?.pharmacyId;
  const actor = user?.userId || user?.id;
  if (!mongoose.isObjectIdOrHexString(pharmacyId) || !mongoose.isObjectIdOrHexString(actor)) {
    throw new InventoryError(403, 'Valid pharmacy membership is required');
  }

  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      const pharmacy = await Pharmacy.findOneAndUpdate(
        { _id: pharmacyId },
        { $inc: { inventoryVersion: 1 } },
        { session, returnDocument: 'after', projection: { _id: 1 }, timestamps: false }
      );
      if (!pharmacy) throw new InventoryError(403, 'Valid pharmacy membership is required');

      return operation({ session, pharmacyId: pharmacy._id, actor, now: new Date() });
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } finally {
    await session.endSession();
  }
};

module.exports = { withInventoryTransaction };
