const fs = require('fs');
const path = require('path');

const LOG_DIR = path.resolve(process.cwd(), 'logs');
const LOG_FILE = path.join(LOG_DIR, 'batch_audit.log');

const ensureLogDir = () => {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
};

const auditLogger = (record) => {
  ensureLogDir();
  const entry = { timestamp: new Date().toISOString(), ...record };
  fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + '\n');
};

module.exports = { ensureLogDir, auditLogger };
