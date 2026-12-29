const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const Pharmacy = require('../models/Pharmacy');
const User = require('../models/User');
const { normalizeEmail, validateName, validatePassword } = require('./authValidation');

function signupData(body) {
  const pharmacyName = validateName(body.pharmacyName, 120);
  const name = validateName(body.name);
  const email = normalizeEmail(body.email);
  if (!pharmacyName || !name || !email || !validatePassword(body.password)) return null;
  return { pharmacyName, name, email, password: body.password };
}

async function provisionPharmacy(data) {
  const password = await bcrypt.hash(data.password, 12);
  const session = await mongoose.startSession();
  let created;
  try {
    await session.withTransaction(async () => {
      const [pharmacy] = await Pharmacy.create([{ name: data.pharmacyName }], { session });
      const [user] = await User.create([{
        name: data.name, email: data.email, password, role: 'admin', pharmacyId: pharmacy._id,
      }], { session });
      created = { user, pharmacy };
    });
    return created;
  } finally {
    await session.endSession();
  }
}

module.exports = { signupData, provisionPharmacy };
