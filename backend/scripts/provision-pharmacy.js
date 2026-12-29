require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const { signupData, provisionPharmacy } = require('../src/utils/provisionPharmacy');

(async () => {
  try {
    const data = signupData({ pharmacyName: process.env.PHARMACY_NAME, name: process.env.ADMIN_NAME,
      email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
    if (!data) throw new Error('Missing or invalid provisioning configuration');
    await connectDB();
    const result = await provisionPharmacy(data);
    console.log('Pharmacy administrator created:', result.pharmacy.name);
  } catch (err) {
    console.error('Provisioning failed. Verify input, database and whether the email already exists.', err.name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
})();
