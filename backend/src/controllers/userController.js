import User from '../models/User.js';

const ALLOWED_ROLES = ['clerk', 'pharmacist', 'admin'];

/**
 * GET /api/users — list all users without passwords (admin only).
 */
export async function getUsers(req, res, next) {
  try {
    const users = await User.find().select('-password').sort({ createdAt: -1 });
    res.json({ users });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/users/:id — fetch a single user without password (admin only).
 */
export async function getUserById(req, res, next) {
  try {
    const user = await User.findById(req.params.id).select('-password');
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({ user });
  } catch (err) {
    next(err);
  }
}

/**
 * PUT /api/users/:id — update a user's name, email, or role (admin only).
 */
export async function updateUser(req, res, next) {
  try {
    const { name, email, role } = req.body;
    const update = {};
    if (name) update.name = name;
    if (email) update.email = email.toLowerCase();
    if (ALLOWED_ROLES.includes(role)) update.role = role;

    const user = await User.findByIdAndUpdate(req.params.id, update, { new: true }).select('-password');
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({ message: 'User updated', user });
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /api/users/:id — remove a user (admin only).
 */
export async function deleteUser(req, res, next) {
  try {
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({ message: 'User deleted' });
  } catch (err) {
    next(err);
  }
}
