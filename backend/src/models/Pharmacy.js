const mongoose = require('mongoose');

const pharmacySchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  inventoryVersion: { type: Number, default: 0 },
}, { timestamps: true });

module.exports = mongoose.model('Pharmacy', pharmacySchema);
