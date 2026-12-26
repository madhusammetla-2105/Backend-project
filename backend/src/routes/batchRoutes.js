const express = require('express');
const router = express.Router();
const { authenticateToken, authorizeRoles } = require('../middleware/auth');
const {
  getBatches,
  createBatch,
  dispenseBatch,
  quarantineBatch,
  returnBatch,
  deleteBatch,
} = require('../controllers/batchController');

router.get('/', authenticateToken, authorizeRoles(['clerk', 'pharmacist', 'admin']), getBatches);
router.post('/', authenticateToken, authorizeRoles(['clerk', 'pharmacist', 'admin']), createBatch);
router.put('/:id/dispense', authenticateToken, authorizeRoles(['pharmacist']), dispenseBatch);
router.put('/:id/quarantine', authenticateToken, authorizeRoles(['pharmacist']), quarantineBatch);
router.put('/:id/return', authenticateToken, authorizeRoles(['pharmacist']), returnBatch);
router.delete('/:id', authenticateToken, authorizeRoles(['admin']), deleteBatch);

module.exports = router;
