const express = require('express');
const { authenticateToken, authorizeRoles } = require('../middleware/auth');
const { getUsers, getUserById, approveUser, rejectUser, updateUser, deleteUser } = require('../controllers/userController');

const router = express.Router();
router.use(authenticateToken, authorizeRoles(['admin']));
router.get('/', getUsers);
router.post('/:id/approve', approveUser);
router.post('/:id/reject', rejectUser);
router.get('/:id', getUserById);
router.put('/:id', updateUser);
router.delete('/:id', deleteUser);
module.exports = router;
