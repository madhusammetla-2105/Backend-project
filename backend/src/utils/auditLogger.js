import fs from 'fs';
import path from 'path';

const LOG_DIR = path.resolve(process.cwd(), 'logs');
const LOG_FILE = path.join(LOG_DIR, 'batch_audit.log');

/**
 * Ensures the logs/ directory exists before first append.
 */
export const ensureLogDir = () => {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
};

/**
 * Appends a single JSON audit record to logs/batch_audit.log (one line per event).
 * Safe to call concurrently; fs.appendFile is atomic for small writes.
 *
 * @param {Object} record - audit event fields (action, actor, batchId, details, etc.)
 */
export const auditLogger = (record) => {
  ensureLogDir();
  const entry = {
    timestamp: new Date().toISOString(),
    ...record,
  };
  fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + '\n');
};
