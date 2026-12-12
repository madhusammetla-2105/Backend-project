import express from 'express';
import { authenticateToken, authorizeRoles } from '../middleware/auth.js';
import { getAuditSummary, exportAudit } from '../controllers/auditController.js';

const router = express.Router();

router.get('/summary', authenticateToken, authorizeRoles('pharmacist', 'admin'), getAuditSummary);
router.get('/export', authenticateToken, authorizeRoles('pharmacist', 'admin'), exportAudit);

export default router;
