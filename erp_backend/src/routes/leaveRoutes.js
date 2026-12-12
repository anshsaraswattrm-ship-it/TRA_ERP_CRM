const express = require('express');
const router = express.Router();
const {
  applyLeave,
  getMyLeaves,
  getAllLeaves,
  updateLeaveStatus,
} = require('../controllers/leaveController');
const { protect } = require('../middlewares/authMiddleware');

const requireManagerOrFounder = (req, res, next) => {
  if (req.user && ['Super Admin', 'Founder and Director', 'Manager'].includes(req.user.role)) {
    return next();
  }
  return res.status(403).json({ message: 'Access restricted to Founder / Admin / Manager.' });
};

router.post('/apply', protect, applyLeave);
router.get('/my-leaves', protect, getMyLeaves);
router.get('/all', protect, requireManagerOrFounder, getAllLeaves);
router.put('/:id/status', protect, requireManagerOrFounder, updateLeaveStatus);

module.exports = router;