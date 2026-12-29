const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Pharmacy = require('../models/Pharmacy');
const { normalizeEmail, validateName, validatePassword } = require('../utils/authValidation');
const { buildAuthPayload, publicUser } = require('../utils/authPayload');
const { signupData, provisionPharmacy } = require('../utils/provisionPharmacy');

// A valid dummy bcrypt digest equalizes the expensive path for unknown accounts.
const DUMMY_HASH = bcrypt.hashSync('not-an-account-' + require('crypto').randomBytes(12).toString('hex'), 12);
const ROLES = ['admin', 'pharmacist', 'clerk'];

async function registerUser(req, res, next) {
  try {
    const body = req.body || {};
    const { name, email, password, role, pharmacyId, pharmacyName } = body;
    const cleanName = validateName(name);
    const cleanEmail = normalizeEmail(email);
    const joining = Object.hasOwn(body, 'pharmacyId');
    const creating = Object.hasOwn(body, 'pharmacyName');
    if (Object.keys(body).some(key => !['name', 'email', 'password', 'role', 'pharmacyId', 'pharmacyName'].includes(key)) ||
        !cleanName || !cleanEmail || !validatePassword(password) || !ROLES.includes(role) || joining === creating) {
      return res.status(400).json({ message: 'Provide valid registration details, a role and exactly one pharmacy choice' });
    }
    if (creating) {
      if (role !== 'admin') return res.status(400).json({ message: 'Only an administrator can create a new pharmacy' });
      const data = signupData(body);
      if (!data) return res.status(400).json({ message: 'Invalid pharmacy name' });
      // A new pharmacy always gets a fresh ID and empty inventory, regardless of its display name.
      const created = await provisionPharmacy(data);
      return res.status(201).json({ message: 'Pharmacy created', ...buildAuthPayload(created.user, created.pharmacy) });
    }
    if (typeof pharmacyId !== 'string' || !/^[a-fA-F0-9]{24}$/.test(pharmacyId)) {
      return res.status(400).json({ message: 'Enter a valid pharmacy ID' });
    }
    const pharmacy = await Pharmacy.findById(pharmacyId).select('_id');
    if (!pharmacy) return res.status(404).json({ message: 'Pharmacy not found. Check with your administrator.' });
    const hashedPassword = await bcrypt.hash(password, 12);
    await User.create({ name: cleanName, email: cleanEmail, password: hashedPassword,
      role: 'pending', requestedRole: role, pharmacyId: pharmacy._id, status: 'pending' });
    return res.status(202).json({ pending: true, message: 'Registration request submitted. Your pharmacy administrator must approve your access before you can sign in.' });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ message: 'Email already registered' });
    return next(err);
  }
}

async function loginUser(req, res, next) {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;
    if (!email || typeof password !== 'string' || Buffer.byteLength(password, 'utf8') > 72 || !password) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }
    const user = await User.findOne({ email }).select('+password').populate('pharmacyId', 'name');
    const valid = await bcrypt.compare(password, user?.password || DUMMY_HASH);
    if (!valid || !user?.pharmacyId) return res.status(401).json({ message: 'Invalid credentials' });
    if (user.status === 'pending') return res.status(403).json({ message: 'Your registration is awaiting pharmacy administrator approval.' });
    if (user.status !== 'active' || !ROLES.includes(user.role)) return res.status(401).json({ message: 'Invalid credentials' });
    return res.json({ message: 'Login successful', ...buildAuthPayload(user, user.pharmacyId) });
  } catch (err) {
    return next(err);
  }
}

function me(req, res) {
  return res.json({ user: publicUser(req.authUser, req.authUser.pharmacyId) });
}

async function logout(req, res, next) {
  try {
    await User.updateOne({ _id: req.user.userId, pharmacyId: req.user.pharmacyId }, { $inc: { authVersion: 1 } });
    return res.json({ message: 'Signed out' });
  } catch (err) {
    return next(err);
  }
}

module.exports = { registerUser, loginUser, me, logout };
