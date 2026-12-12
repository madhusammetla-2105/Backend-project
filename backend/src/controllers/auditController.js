import fs from 'fs';
import path from 'path';
import { pipeline } from 'stream';
import { createReadStream } from 'fs';
import { createGzip } from 'zlib';
import { promisify } from 'util';

const LOG_FILE = path.resolve(process.cwd(), 'logs', 'batch_audit.log');
const pipelineAsync = promisify(pipeline);

/**
 * GET /api/batches/audit/summary
 * Streams the audit log and counts event types (QUARANTINE, BLOCKED_EXPIRED, RETURN_INITIATED)
 * without loading the whole file into memory.
 * Roles: pharmacist, admin
 */
export const getAuditSummary = async (req, res, next) => {
  try {
    if (!fs.existsSync(LOG_FILE)) {
      return res.json({
        totalEvents: 0,
        counts: { QUARANTINE_BATCH: 0, BLOCKED_EXPIRED: 0, RETURN_INITIATED: 0 },
        logSizeBytes: 0,
      });
    }

    const stats = fs.statSync(LOG_FILE);
    const counts = { QUARANTINE_BATCH: 0, BLOCKED_EXPIRED: 0, RETURN_INITIATED: 0 };
    let totalEvents = 0;

    const stream = createReadStream(LOG_FILE, { encoding: 'utf8' });
    let buffer = '';

    for await (const chunk of stream) {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop(); // keep incomplete line for next chunk

      for (const line of lines) {
        if (!line.trim()) continue;
        totalEvents++;
        try {
          const record = JSON.parse(line);
          const action = record.action;
          if (action === 'QUARANTINE_BATCH') counts.QUARANTINE_BATCH++;
          else if (action === 'BLOCKED_EXPIRED') counts.BLOCKED_EXPIRED++;
          else if (action === 'RETURN_INITIATED') counts.RETURN_INITIATED++;
        } catch (_) {
          // ignore malformed lines
        }
      }
    }

    // process trailing buffer
    if (buffer.trim()) {
      totalEvents++;
      try {
        const record = JSON.parse(buffer);
        if (record.action === 'QUARANTINE_BATCH') counts.QUARANTINE_BATCH++;
        else if (record.action === 'BLOCKED_EXPIRED') counts.BLOCKED_EXPIRED++;
        else if (record.action === 'RETURN_INITIATED') counts.RETURN_INITIATED++;
      } catch (_) {}
    }

    res.json({
      totalEvents,
      counts,
      logSizeBytes: stats.size,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/batches/audit/export
 * Pipes the audit log through zlib gzip and streams it as a .gz download.
 * Roles: pharmacist, admin
 */
export const exportAudit = async (req, res, next) => {
  try {
    if (!fs.existsSync(LOG_FILE)) {
      return res.status(404).json({ message: 'Audit log not found' });
    }

    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', 'attachment; filename="batch_audit.log.gz"');

    await pipelineAsync(
      createReadStream(LOG_FILE),
      createGzip(),
      res
    );
  } catch (err) {
    next(err);
  }
};
