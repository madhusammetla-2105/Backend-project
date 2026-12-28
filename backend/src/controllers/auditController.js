const fs = require('fs');
const path = require('path');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { createGzip } = require('zlib');

const LOG_FILE = path.resolve(process.cwd(), 'logs', 'batch_audit.log');
const TRACKED_ACTIONS = ['QUARANTINE_BATCH', 'BLOCKED_EXPIRED', 'RETURN_INITIATED'];
const getUserId = (req) => String(req.user.userId || req.user.id);

const parseUserAuditLine = (line, userId) => {
  if (!line.trim()) return null;
  try {
    const record = JSON.parse(line);
    return String(record.actor) === userId ? record : null;
  } catch {
    return null;
  }
};

const getAuditSummary = async (req, res, next) => {
  try {
    const userId = getUserId(req);
    const counts = Object.fromEntries(TRACKED_ACTIONS.map((a) => [a, 0]));
    if (!fs.existsSync(LOG_FILE)) {
      return res.json({ totalEvents: 0, counts, logSizeBytes: 0 });
    }

    let totalEvents = 0;
    let logSizeBytes = 0;
    let buffer = '';

    const tally = (line) => {
      const record = parseUserAuditLine(line, userId);
      if (!record) return;
      totalEvents++;
      logSizeBytes += Buffer.byteLength(`${line}\n`, 'utf8');
      if (record.action in counts) counts[record.action]++;
    };

    for await (const chunk of fs.createReadStream(LOG_FILE, { encoding: 'utf8' })) {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) tally(line);
    }
    tally(buffer);

    res.json({ totalEvents, counts, logSizeBytes });
  } catch (err) {
    next(err);
  }
};

const exportAudit = async (req, res, next) => {
  try {
    if (!fs.existsSync(LOG_FILE)) {
      return res.status(404).json({ message: 'Audit log not found' });
    }

    const userId = getUserId(req);
    let buffer = '';
    const filterByUser = new Transform({
      decodeStrings: false,
      transform(chunk, _encoding, callback) {
        buffer += chunk;
        const lines = buffer.split('\n');
        buffer = lines.pop();
        const out = lines
          .filter((line) => parseUserAuditLine(line, userId) !== null)
          .map((line) => `${line}\n`)
          .join('');
        callback(null, out);
      },
      flush(callback) {
        if (parseUserAuditLine(buffer, userId) !== null) {
          this.push(`${buffer}\n`);
        }
        callback();
      },
    });

    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', 'attachment; filename="batch_audit.log.gz"');
    await pipeline(fs.createReadStream(LOG_FILE, { encoding: 'utf8' }), filterByUser, createGzip(), res);
  } catch (err) {
    next(err);
  }
};

module.exports = { getAuditSummary, exportAudit };
