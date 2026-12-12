import express from 'express';
import { authenticateToken, authorizeRoles } from '../middleware/auth.js';
import {
  getBatches,
  createBatch,
  dispenseBatch,
  quarantineBatch,
  returnBatch,
  deleteBatch,
} from '../controllers/batchController.js';

const router = express.Router();

// List batches — all authenticated roles
router.get('/', authenticateToken, authorizeRoles('clerk', 'pharmacist', 'admin'), getBatches);

// Create batch — clerk, pharmacist and admin
router.post('/', authenticateToken, authorizeRoles('clerk', 'pharmacist', 'admin'), createBatch);

// Dispense (FEFO) — pharmacist only
router.put('/:id/dispense', authenticateToken, authorizeRoles('pharmacist'), dispenseBatch);

// Quarantine — pharmacist only
router.put('/:id/quarantine', authenticateToken, authorizeRoles('pharmacist'), quarantineBatch);

// Return to distributor — pharmacist only
router.put('/:id/return', authenticateToken, authorizeRoles('pharmacist'), returnBatch);

// Delete mistaken record — admin only
router.delete('/:id', authenticateToken, authorizeRoles('admin'), deleteBatch);

export default router;
