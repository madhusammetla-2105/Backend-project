const jwt = require('jsonwebtoken');

const issuer = 'batch-tracker';
const audience = 'batch-tracker-web';

function publicUser(user, pharmacy) {
  const pharmacyId = pharmacy?._id ?? user.pharmacyId?._id ?? user.pharmacyId;
  return {
    id: String(user._id),
    _id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.status === 'pending' ? user.requestedRole : user.role,
    status: user.status ?? 'active',
    pharmacyId: String(pharmacyId),
    pharmacyName: pharmacy?.name ?? user.pharmacyId?.name,
    createdAt: user.createdAt,
  };
}

function buildAuthPayload(user, pharmacy) {
  return {
    user: publicUser(user, pharmacy),
    token: jwt.sign({ ver: user.authVersion ?? 0 }, process.env.JWT_SECRET, {
      algorithm: 'HS256', subject: String(user._id), issuer, audience, expiresIn: '1h',
    }),
  };
}

module.exports = { publicUser, buildAuthPayload, issuer, audience };
