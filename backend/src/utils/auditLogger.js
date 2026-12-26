import fs from 'fs';
import path from 'path';

const LOG_DIR = path.resolve(process.cwd(), 'logs');
const LOG_FILE = path.join(LOG_DIR, 'batch_audit.log');

export function ensureLogDir() {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
}

/**
 * Appends one JSON-line audit record to logs/batch_audit.log.
 */
export function auditLogger(record) {
  ensureLogDir();
  const entry = { timestamp: new Date().toISOString(), ...record };
  fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + '\n');
}
