import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';

const SALT_ROUNDS = Number(process.env.BCRYPT_SALT_ROUNDS || process.env.SALT_ROUNDS || 10);
const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';
const ALLOWED_ROLES = ['clerk', 'pharmacist', 'admin'];

if (!JWT_SECRET) {
  throw new Error('JWT_SECRET is not defined in environment variables');
}

function buildAuthPayload(user) {
  const token = jwt.sign({ userId: user._id, role: user.role }, JWT_SECRET, {
    expiresIn: JWT_EXPIRES_IN,
  });
  return {
    user: { id: user._id, name: user.name, email: user.email, role: user.role },
    token,
  };
}

/**
 * POST /api/auth/register — create a new user (defaults to clerk role).
 */
export async function register(req, res, next) {
  try {
    const { name, email, password, role } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email and password are required' });
    }

    const normalizedEmail = email.toLowerCase();
    if (await User.findOne({ email: normalizedEmail })) {
      return res.status(409).json({ message: 'Email already registered' });
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    const user = await User.create({
      name,
      email: normalizedEmail,
      password: passwordHash,
      role: ALLOWED_ROLES.includes(role) ? role : 'clerk',
    });

    res.status(201).json({ message: 'User registered', ...buildAuthPayload(user) });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/auth/login — verify credentials and return a signed JWT.
 */
export async function login(req, res, next) {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
    const isMatch = user && (await bcrypt.compare(password, user.password));
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    res.json({ message: 'Login successful', ...buildAuthPayload(user) });
  } catch (err) {
    next(err);
  }
}
