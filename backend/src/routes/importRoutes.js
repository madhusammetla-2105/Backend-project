import express from 'express';
import multer from 'multer';
import { authenticateToken, authorizeRoles } from '../middleware/auth.js';
import { previewImport, confirmImport } from '../controllers/importController.js';

const router = express.Router();

// Memory storage for uploaded Excel buffer (previewed then confirmed)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
});

// Preview an Excel file (no DB writes) — clerk, pharmacist, admin
router.post('/preview', authenticateToken, authorizeRoles('clerk', 'pharmacist', 'admin'), upload.single('file'), previewImport);

// Confirm and create batches from validated rows — clerk, pharmacist, admin
router.post('/confirm', authenticateToken, authorizeRoles('clerk', 'pharmacist', 'admin'), confirmImport);

export default router;
