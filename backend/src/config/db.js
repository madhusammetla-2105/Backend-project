const mongoose = require('mongoose');
const { assertAuthConfig } = require('../utils/authValidation');

let connecting;
const connectDB = async () => {
  assertAuthConfig();
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not configured');
  if (mongoose.connection.readyState === 1 && connecting) return connecting;
  if (!connecting) {
    const options = {
      maxPoolSize: 10, minPoolSize: 0, serverSelectionTimeoutMS: 7000, maxIdleTimeMS: 60000,
      ...(process.env.MONGODB_DB_NAME ? { dbName: process.env.MONGODB_DB_NAME } : {}),
    };
    connecting = (async () => {
      const conn = await mongoose.connect(process.env.MONGODB_URI, options);
      // Ensure unique/TTL indexes exist before accepting requests, never drop existing data.
      const models = ['Pharmacy', 'User', 'AuthRateLimit', 'BatchItem', 'AuditEvent'];
      await Promise.all(models.map(name => require(`../models/${name}`).init()));
      const hello = await conn.connection.db.admin().command({ hello: 1 });
      if (!hello.setName && hello.msg !== 'isdbgrid') throw new Error('MongoDB replica set or sharded cluster is required for transactions');
      return conn;
    })().catch(async err => {
      connecting = undefined;
      try { await mongoose.disconnect(); } catch { /* fail closed */ }
      throw err;
    });
  }
  return connecting;
};
module.exports = connectDB;
