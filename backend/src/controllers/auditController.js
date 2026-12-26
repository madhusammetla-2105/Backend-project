const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const { createGzip } = require('zlib');

const LOG_FILE = path.resolve(process.cwd(), 'logs', 'batch_audit.log');
const TRACKED_ACTIONS = ['QUARANTINE_BATCH', 'BLOCKED_EXPIRED', 'RETURN_INITIATED'];

const countAuditLine = (line, counts) => {
  if (!line.trim()) return 0;
  try {
    const { action } = JSON.parse(line);
    if (action in counts) counts[action]++;
  } catch {
    // Ignore malformed log lines
  }
  return 1;
};

const getAuditSummary = async (req, res, next) => {
  try {
    const counts = Object.fromEntries(TRACKED_ACTIONS.map((a) => [a, 0]));
    if (!fs.existsSync(LOG_FILE)) {
      return res.json({ totalEvents: 0, counts, logSizeBytes: 0 });
    }

    const { size } = fs.statSync(LOG_FILE);
    let totalEvents = 0;
    let buffer = '';

    for await (const chunk of fs.createReadStream(LOG_FILE, { encoding: 'utf8' })) {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        totalEvents += countAuditLine(line, counts);
      }
    }
    totalEvents += countAuditLine(buffer, counts);

    res.json({ totalEvents, counts, logSizeBytes: size });
  } catch (err) {
    next(err);
  }
};

const exportAudit = async (req, res, next) => {
  try {
    if (!fs.existsSync(LOG_FILE)) {
      return res.status(404).json({ message: 'Audit log not found' });
    }

    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', 'attachment; filename="batch_audit.log.gz"');
    await pipeline(fs.createReadStream(LOG_FILE), createGzip(), res);
  } catch (err) {
    next(err);
  }
};

module.exports = { getAuditSummary, exportAudit };
