const express = require('express');
const router = express.Router();
const { authenticateToken, authorizeRoles } = require('../middleware/auth');
const { getAuditSummary, exportAudit } = require('../controllers/auditController');

router.get('/summary', authenticateToken, authorizeRoles(['pharmacist', 'admin']), getAuditSummary);
router.get('/export', authenticateToken, authorizeRoles(['pharmacist', 'admin']), exportAudit);

module.exports = router;
