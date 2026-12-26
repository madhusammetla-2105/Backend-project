const express = require('express');
const router = express.Router();
const { authenticateToken, authorizeRoles } = require('../middleware/auth');
const { getAllProducts, createProduct } = require('../controllers/productController');

router.get('/', authenticateToken, getAllProducts);
router.post('/add-product', authenticateToken, authorizeRoles(['seller']), createProduct);

module.exports = router;
