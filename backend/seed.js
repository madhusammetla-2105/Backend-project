const dotenv = require('dotenv');
dotenv.config();

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('./src/models/User');
const BatchItem = require('./src/models/BatchItem');

const run = async () => {
  const uri = process.env.MONGODB_URI;
  if (!uri || uri.includes('<user>')) {
    throw new Error('Please set a real MONGODB_URI in .env before seeding');
  }

  await mongoose.connect(uri, { dbName: 'pharmacy' });
  console.log('Connected to MongoDB');

  await User.deleteMany({});
  await BatchItem.deleteMany({});

  const salt = Number(process.env.BCRYPT_SALT_ROUNDS || 10);

  const admin = await User.create({
    name: 'Admin User',
    email: 'admin@pharmacy.local',
    password: await bcrypt.hash('Admin123!', salt),
    role: 'admin',
  });
  const pharmacist = await User.create({
    name: 'Pharmacist User',
    email: 'pharmacist@pharmacy.local',
    password: await bcrypt.hash('Pharm123!', salt),
    role: 'pharmacist',
  });
  const clerk = await User.create({
    name: 'Clerk User',
    email: 'clerk@pharmacy.local',
    password: await bcrypt.hash('Clerk123!', salt),
    role: 'clerk',
  });

  console.log('Created users:', admin.email, pharmacist.email, clerk.email);

  const now = new Date();
  const addDays = (d) => new Date(now.getTime() + d * 24 * 60 * 60 * 1000);

  const batches = [
    {
      itemName: 'Paracetamol 500mg',
      category: 'medicine',
      batchNumber: 'PAR-2025-001',
      supplier: 'MediSupply Co',
      shelfLocation: 'A-1-01',
      quantity: 120,
      expiryDate: addDays(200),
      status: 'active',
      addedBy: clerk._id,
    },
    {
      itemName: 'Amoxicillin 250mg',
      category: 'medicine',
      batchNumber: 'AMX-2025-010',
      supplier: 'PharmaDist',
      shelfLocation: 'A-2-03',
      quantity: 60,
      expiryDate: addDays(45),
      status: 'active',
      addedBy: clerk._id,
    },
    {
      itemName: 'COVID Test Kit',
      category: 'lab_kit',
      batchNumber: 'CV-2025-005',
      supplier: 'LabKit Inc',
      shelfLocation: 'B-1-10',
      quantity: 40,
      expiryDate: addDays(10),
      status: 'active',
      addedBy: clerk._id,
    },
    {
      itemName: 'Sterile Gauze',
      category: 'consumable',
      batchNumber: 'SG-2025-020',
      supplier: 'MedConsumables',
      shelfLocation: 'C-3-02',
      quantity: 200,
      expiryDate: addDays(5),
      status: 'active',
      addedBy: clerk._id,
    },
    {
      itemName: 'Insulin Pen',
      category: 'medicine',
      batchNumber: 'INS-2024-090',
      supplier: 'MediSupply Co',
      shelfLocation: 'A-1-05',
      quantity: 30,
      expiryDate: addDays(-10),
      status: 'quarantined',
      addedBy: pharmacist._id,
    },
  ];

  await BatchItem.insertMany(batches);
  console.log('Seeded', batches.length, 'batches');

  await mongoose.disconnect();
  console.log('Seed complete');
};

run().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
