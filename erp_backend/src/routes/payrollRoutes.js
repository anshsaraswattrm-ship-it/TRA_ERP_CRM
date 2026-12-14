const express = require('express');
const router = express.Router();
const {
  getPayrolls,
  updatePayrollMeta,
  updateEmployeeBaseSalary,
  addDayAdjustment,
  reviewDayAdjustment,
  deleteDayAdjustment,
  postPayrollMessage,
} = require('../controllers/payrollController');
const { protect } = require('../middlewares/authMiddleware');

router.get('/', protect, getPayrolls);
router.put('/base-salary/:userId', protect, updateEmployeeBaseSalary);
router.put('/:id/manage', protect, updatePayrollMeta);
router.post('/:id/day-adjustment', protect, addDayAdjustment);
router.put('/:id/day-adjustment/:adjId/status', protect, reviewDayAdjustment);
router.delete('/:id/day-adjustment/:adjId', protect, deleteDayAdjustment);
router.post('/:id/message', protect, postPayrollMessage);

module.exports = router;