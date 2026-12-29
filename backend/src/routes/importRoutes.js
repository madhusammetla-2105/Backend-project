const express = require('express');
const multer = require('multer');
const router = express.Router();
const { authenticateToken, authorizeRoles } = require('../middleware/auth');
const { previewImport, confirmImport } = require('../controllers/importController');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0, parts: 2 },
});

router.post(
  '/preview',
  authenticateToken,
  authorizeRoles(['clerk', 'pharmacist', 'admin']),
  upload.single('file'),
  previewImport
);

router.post(
  '/confirm',
  authenticateToken,
  authorizeRoles(['clerk', 'pharmacist', 'admin']),
  confirmImport
);

module.exports = router;
