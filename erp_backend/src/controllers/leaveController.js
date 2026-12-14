const Leave = require('../models/Leave');

const calcDaysBetween = (startStr, endStr) => {
  const s = new Date(startStr);
  const e = new Date(endStr);
  if (isNaN(s.getTime()) || isNaN(e.getTime())) return 1;
  const diff = Math.ceil((e - s) / (1000 * 60 * 60 * 24)) + 1;
  return diff > 0 ? diff : 1;
};

// POST /api/leaves/apply
const applyLeave = async (req, res) => {
  try {
    const { leaveType, startDate, endDate, shortLeaveTime, reason, waiveDeductionNote } = req.body;
    const isShortLeave = (leaveType || '').toLowerCase().includes('short');

    const finalStart = startDate || req.body.date;
    const finalEnd = isShortLeave ? finalStart : endDate || startDate || req.body.date;

    if (!finalStart || !reason) {
      return res.status(400).json({ message: 'Date and reason are required.' });
    }

    if (isShortLeave && !shortLeaveTime) {
      return res.status(400).json({ message: 'Please specify the time you are leaving for Short Leave.' });
    }

    const daysCount = isShortLeave ? 0 : calcDaysBetween(finalStart, finalEnd);

    const noteParts = [];
    if (isShortLeave && shortLeaveTime) {
      noteParts.push(`Leaving Time: ${shortLeaveTime}`);
    }
    if (waiveDeductionNote && waiveDeductionNote.trim()) {
      noteParts.push(waiveDeductionNote.trim());
    }

    const leave = await Leave.create({
      employee: req.user._id,
      employeeId: req.user.employeeId,
      leaveType: leaveType || 'Paid Leave',
      startDate: finalStart,
      endDate: finalEnd,
      daysCount,
      reason,
      waiveDeductionNote: noteParts.join(' • '),
    });

    res.status(201).json({ message: 'Leave request submitted successfully.', leave });
  } catch (error) {
    res.status(500).json({ message: 'Server error applying leave', error: error.message });
  }
};

// GET /api/leaves/my-leaves
const getMyLeaves = async (req, res) => {
  try {
    const leaves = await Leave.find({ employee: req.user._id }).sort({ createdAt: -1 });
    res.json(leaves);
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching leaves', error: error.message });
  }
};

// GET /api/leaves/all (Founder / Super Admin / Manager)
const getAllLeaves = async (req, res) => {
  try {
    const leaves = await Leave.find()
      .populate('employee', 'name employeeId role email')
      .populate('reviewedBy', 'name role')
      .sort({ createdAt: -1 });
    res.json(leaves);
  } catch (error) {
    res.status(500).json({ message: 'Server error fetching all leaves', error: error.message });
  }
};

// PUT /api/leaves/:id/status
const updateLeaveStatus = async (req, res) => {
  try {
    const { status, adminRemark } = req.body;
    if (!['Approved', 'Rejected', 'Pending'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status value.' });
    }

    const leave = await Leave.findById(req.params.id);
    if (!leave) {
      return res.status(404).json({ message: 'Leave record not found.' });
    }

    leave.status = status;
    leave.reviewedBy = req.user._id;
    if (typeof adminRemark === 'string') leave.adminRemark = adminRemark;

    await leave.save();
    res.json({ message: `Leave ${status}.`, leave });
  } catch (error) {
    res.status(500).json({ message: 'Server error updating leave status', error: error.message });
  }
};

module.exports = {
  applyLeave,
  getMyLeaves,
  getAllLeaves,
  updateLeaveStatus,
};