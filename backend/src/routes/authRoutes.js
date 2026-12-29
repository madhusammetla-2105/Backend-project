const express = require('express');
const { registerUser, loginUser, me, logout } = require('../controllers/authController');
const { authenticateToken } = require('../middleware/auth');
const authRateLimit = require('../middleware/authRateLimit');

const router = express.Router();
router.post('/register', authRateLimit('register'), registerUser);
router.post('/login', authRateLimit('login'), loginUser);
router.get('/me', authenticateToken, me);
router.post('/logout', authenticateToken, logout);

module.exports = router;
