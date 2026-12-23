import express from 'express';
import { authenticateToken, authorizeRoles } from '../middleware/auth.js';
import { getAllProducts, createProduct } from '../controllers/productController.js';

const router = express.Router();

// List products — all authenticated roles
router.get('/', authenticateToken, getAllProducts);

// Add product — seller only
router.post('/add-product', authenticateToken, authorizeRoles('seller'), createProduct);

export default router;
