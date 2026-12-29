const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  password: { type: String, required: true, select: false },
  role: { type: String, enum: ['clerk', 'pharmacist', 'admin', 'pending'], required: true, default: 'clerk' },
  pharmacyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Pharmacy', required: true, index: true },
  requestedRole: { type: String, enum: ['clerk', 'pharmacist', 'admin'] },
  status: { type: String, enum: ['pending', 'active'], default: 'active', required: true },
  authVersion: { type: Number, default: 0, required: true, min: 0 },
}, { timestamps: true });

userSchema.index({ pharmacyId: 1, role: 1 });
module.exports = mongoose.model('User', userSchema);
