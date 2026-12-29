const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const { issuer, audience } = require('../utils/authPayload');

const authenticateToken = async (req, res, next) => {
  const match = req.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_.-]+)$/);
  if (!match) return res.status(401).json({ message: 'Authentication required' });
  let payload;
  try {
    payload = jwt.verify(match[1], process.env.JWT_SECRET, { algorithms: ['HS256'], issuer, audience });
  } catch {
    return res.status(401).json({ message: 'Invalid or expired session' });
  }

  if (!mongoose.isObjectIdOrHexString(payload.sub) || !Number.isSafeInteger(payload.ver)) {
    return res.status(401).json({ message: 'Invalid session' });
  }
  try {
    // Authorize against the current database record, not the role claimed in the JWT.
    const user = await User.findOne({ _id: payload.sub, authVersion: payload.ver }).populate('pharmacyId', 'name');
    if (!user?.pharmacyId || user.status !== 'active' || !['clerk', 'pharmacist', 'admin'].includes(user.role)) {
      return res.status(401).json({ message: 'Session no longer valid; sign in again' });
    }
    req.authUser = user;
    req.user = { userId: String(user._id), id: String(user._id), role: user.role,
      pharmacyId: String(user.pharmacyId._id), pharmacyName: user.pharmacyId.name };
    return next();
  } catch (err) {
    return next(err);
  }
};

const authorizeRoles = (allowedRoles) => (req, res, next) => {
  if (!req.user) return res.status(401).json({ message: 'Authentication required' });
  if (!allowedRoles.includes(req.user.role)) return res.status(403).json({ message: 'Forbidden: insufficient permissions' });
  return next();
};

module.exports = { authenticateToken, authorizeRoles };
