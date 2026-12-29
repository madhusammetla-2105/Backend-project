require('dotenv').config();
const mongoose = require('mongoose');
const app = require('./src/app');
const connectDB = require('./src/config/db');

const PORT = process.env.PORT || 5001;
async function startServer() {
  try {
    await connectDB();
    const server = app.listen(PORT, () => console.log(`Server ready on port ${PORT}`));
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.on(signal, () => server.close(async () => { await mongoose.disconnect(); process.exit(0); }));
    }
  } catch (err) {
    console.error('Backend startup failed. Check configuration, database permissions, replica set and indexes.', { name: err.name });
    process.exit(1);
  }
}
startServer();
