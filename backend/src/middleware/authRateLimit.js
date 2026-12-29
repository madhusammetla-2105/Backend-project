const AuthRateLimit = require('../models/AuthRateLimit');
const { hashToken, normalizeEmail } = require('../utils/authValidation');

const WINDOW_MS = 15 * 60 * 1000;

async function hit(key, now) {
  const window = Math.floor(now / WINDOW_MS);
  const id = hashToken(`${key}:${window}`);
  try {
    return await AuthRateLimit.findOneAndUpdate({ _id: id }, {
      $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((window + 2) * WINDOW_MS) },
    }, { upsert: true, returnDocument: 'after' }).lean();
  } catch (err) {
    // Concurrent first request may race upsert; count it against the same window.
    if (err.code !== 11000) throw err;
    return AuthRateLimit.findOneAndUpdate({ _id: id }, { $inc: { count: 1 } }, { returnDocument: 'after' }).lean();
  }
}

const authRateLimit = (route) => async (req, res, next) => {
  try {
    const now = Date.now();
    const ip = req.ip || 'unknown';
    const email = normalizeEmail(req.body?.email) || 'invalid';
    const testOverride = process.env.NODE_ENV === 'test' ? Number(process.env.AUTH_RATE_LIMIT_MAX || 0) : 0;
    const ipLimit = testOverride || 80;
    const identityLimit = testOverride || 15;
    const [global, identity] = await Promise.all([
      hit(`auth:${ip}`, now),
      hit(`${route}:${ip}:${email}`, now),
    ]);
    if (global.count > ipLimit || identity.count > identityLimit) {
      res.setHeader('Retry-After', String(Math.ceil((WINDOW_MS - now % WINDOW_MS) / 1000)));
      return res.status(429).json({ message: 'Too many authentication attempts. Please try again later.' });
    }
    return next();
  } catch (err) {
    return next(err);
  }
};

module.exports = authRateLimit;
