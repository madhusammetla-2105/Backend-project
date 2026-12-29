const mongoose = require('mongoose');
const User = require('../models/User');
const { validateName } = require('../utils/authValidation');
const { publicUser } = require('../utils/authPayload');

const STAFF_ROLES = ['clerk', 'pharmacist'];
const validId = id => mongoose.isObjectIdOrHexString(id);
const tenant = req => ({ pharmacyId: req.user.pharmacyId });
const view = (req, u) => publicUser(u, { _id: req.user.pharmacyId, name: req.user.pharmacyName });

async function getUsers(req, res, next) {
  try {
    const users = await User.find(tenant(req)).sort({ createdAt: -1 }).lean();
    return res.json({ users: users.map(u => view(req, u)) });
  } catch (err) { return next(err); }
}

async function getUserById(req, res, next) {
  try {
    if (!validId(req.params.id)) return res.status(404).json({ message: 'User not found' });
    const user = await User.findOne({ ...tenant(req), _id: req.params.id });
    if (!user) return res.status(404).json({ message: 'User not found' });
    return res.json({ user: view(req, user) });
  } catch (err) { return next(err); }
}

async function approveUser(req, res, next) {
  try {
    if (!validId(req.params.id)) return res.status(404).json({ message: 'Pending request not found' });
    if (Object.keys(req.body || {}).length) return res.status(400).json({ message: 'Approval does not accept role or pharmacy overrides' });
    const pending = await User.findOne({ ...tenant(req), _id: req.params.id, status: 'pending', role: 'pending' });
    if (!pending || !['admin', ...STAFF_ROLES].includes(pending.requestedRole)) return res.status(404).json({ message: 'Pending request not found' });
    const user = await User.findOneAndUpdate(
      { ...tenant(req), _id: req.params.id, status: 'pending', role: 'pending', requestedRole: pending.requestedRole },
      { $set: { status: 'active', role: pending.requestedRole }, $unset: { requestedRole: 1 }, $inc: { authVersion: 1 } },
      { returnDocument: 'after', runValidators: true }
    );
    if (!user) return res.status(404).json({ message: 'Pending request not found' });
    return res.json({ message: 'Access approved', user: view(req, user) });
  } catch (err) { return next(err); }
}

async function rejectUser(req, res, next) {
  try {
    if (!validId(req.params.id)) return res.status(404).json({ message: 'Pending request not found' });
    const user = await User.findOneAndDelete({ ...tenant(req), _id: req.params.id, status: 'pending' });
    if (!user) return res.status(404).json({ message: 'Pending request not found' });
    return res.json({ message: 'Registration rejected' });
  } catch (err) { return next(err); }
}

async function updateUser(req, res, next) {
  try {
    if (!validId(req.params.id)) return res.status(404).json({ message: 'User not found' });
    const body = req.body || {};
    if (Object.keys(body).some(k => !['name', 'role'].includes(k))) {
      return res.status(400).json({ message: 'Only name and staff role may be updated' });
    }
    const target = await User.findOne({ ...tenant(req), _id: req.params.id });
    if (!target) return res.status(404).json({ message: 'User not found' });
    if (target.status !== 'active') return res.status(409).json({ message: 'Resolve the pending registration first' });
    const $set = {};
    if (Object.hasOwn(body, 'name')) {
      const name = validateName(body.name);
      if (!name) return res.status(400).json({ message: 'Invalid name' });
      $set.name = name;
    }
    if (Object.hasOwn(body, 'role')) {
      if (!STAFF_ROLES.includes(body.role) || target.role === 'admin' || String(target._id) === req.user.userId) {
        return res.status(403).json({ message: 'Administrator roles cannot be changed here' });
      }
      $set.role = body.role;
    }
    if (!Object.keys($set).length) return res.status(400).json({ message: 'No fields to update' });
    const update = { $set };
    if ($set.role && $set.role !== target.role) update.$inc = { authVersion: 1 };
    const user = await User.findOneAndUpdate({ ...tenant(req), _id: target._id, role: target.role, status: { $ne: 'pending' } }, update, { returnDocument: 'after', runValidators: true });
    if (!user) return res.status(409).json({ message: 'User changed; please refresh and retry' });
    return res.json({ message: 'User updated', user: view(req, user) });
  } catch (err) { return next(err); }
}

async function deleteUser(req, res, next) {
  try {
    if (!validId(req.params.id)) return res.status(404).json({ message: 'User not found' });
    const user = await User.findOne({ ...tenant(req), _id: req.params.id });
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (user.status !== 'active') return res.status(409).json({ message: 'Resolve the pending registration first' });
    if (String(user._id) === req.user.userId || user.role === 'admin') {
      return res.status(403).json({ message: 'Administrator accounts cannot be removed here' });
    }
    const deleted = await User.findOneAndDelete({ ...tenant(req), _id: user._id, role: { $in: STAFF_ROLES }, status: { $ne: 'pending' } });
    if (!deleted) return res.status(409).json({ message: 'User changed; please refresh and retry' });
    // Batches and audit records retain immutable actor IDs and remain in the pharmacy.
    return res.json({ message: 'User deleted' });
  } catch (err) { return next(err); }
}

module.exports = { getUsers, getUserById, approveUser, rejectUser, updateUser, deleteUser };
