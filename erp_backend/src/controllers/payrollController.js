const Payroll = require('../models/Payroll');
const Attendance = require('../models/Attendance');
const Leave = require('../models/Leave');
const User = require('../models/User');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];

const isManagementRole = (role = '') =>
  ['Super Admin', 'Founder and Director', 'Manager'].includes(role);

// Parse "10:15 AM" / "6:45 PM" into minutes from midnight
const parseTimeToMinutes = (timeStr) => {
  if (!timeStr || timeStr === '--:--') return null;
  const parts = timeStr.trim().split(' ');
  if (parts.length !== 2) return null;
  const [hm, modifier] = parts;
  let [hours, minutes] = hm.split(':').map(Number);
  if (isNaN(hours) || isNaN(minutes)) return null;
  if (modifier === 'PM' && hours !== 12) hours += 12;
  if (modifier === 'AM' && hours === 12) hours = 0;
  return hours * 60 + minutes;
};

const calculateWorkedHours = (clockInTime, clockOutTime) => {
  const inMins = parseTimeToMinutes(clockInTime);
  const outMins = parseTimeToMinutes(clockOutTime);
  if (inMins === null || outMins === null || outMins <= inMins) return 0;
  return Number(((outMins - inMins) / 60).toFixed(2));
};

const recalculatePayrollTotals = (payroll) => {
  const perDayRate = payroll.baseSalary / (payroll.totalWorkingDays || 26);

  // Approved day adjustments sum
  const approvedAdjSum = (payroll.dayAdjustments || [])
    .filter((adj) => adj.status === 'Approved')
    .reduce((acc, adj) => acc + Number(adj.amountAdjustment || 0), 0);

  // Days under 8h that do NOT have an Approved adjustment
  const approvedAdjDates = new Set(
    (payroll.dayAdjustments || [])
      .filter((adj) => adj.status === 'Approved')
      .map((adj) => adj.date)
  );

  // Base full-day equivalent = presentDays (where >= 8h) + approved paid leaves (max 1)
  const effectivePaidLeaves = Math.min(Number(payroll.approvedPaidLeaves || 0), 1);
  const fullPaidDays = Number(payroll.presentDays || 0) + effectivePaidLeaves;

  // Unadjusted shortfall days count towards LWP if below target days
  const targetDays = Number(payroll.totalWorkingDays || 26);
  const rawShortfall = Math.max(0, targetDays - fullPaidDays);
  const unadjustedShortfall = Math.max(0, rawShortfall - approvedAdjDates.size);

  const lwpDays = Number((Number(payroll.lwpDays || 0) + unadjustedShortfall).toFixed(2));
  const lwpDeduction = Math.round(lwpDays * perDayRate);
  const netAdjustments = Math.round(approvedAdjSum);
  const incentives = Math.round(Number(payroll.incentives || 0));

  payroll.lwpDays = lwpDays;
  payroll.lwpDeduction = lwpDeduction;
  payroll.netAdjustments = netAdjustments;
  payroll.netPayable = Math.max(0, Math.round(payroll.baseSalary + incentives - lwpDeduction + netAdjustments));
};

// Sync or fetch monthly payroll for a target user
const buildOrSyncPayrollForUser = async (targetUser, month, year, existingDoc = null) => {
  const monthIdx = MONTHS.indexOf(month);
  const allLogs = await Attendance.find({ employee: targetUser._id });

  const monthLogs = allLogs.filter((log) => {
    if (!log.date) return false;
    const parts = log.date.split(' '); // DD MMM YYYY
    const logMonth = parts[1];
    const logYear = Number(parts[2]);
    const normalizedMonth = logMonth === 'Sep' ? 'Sept' : logMonth;
    return normalizedMonth === month && logYear === Number(year);
  });

  let presentDays = 0;
  let underEightHourDays = 0;

  monthLogs.forEach((log) => {
    if (log.clockInTime && log.clockInTime !== '--:--' && log.clockOutTime && log.clockOutTime !== '--:--') {
      const hrs = calculateWorkedHours(log.clockInTime, log.clockOutTime);
      if (hrs >= 8) {
        presentDays += 1;
      } else {
        underEightHourDays += 1;
      }
    } else if (log.status === 'Present' || log.status === 'Late') {
      // Clocked in without clock-out yet -> not full 8h completed
      underEightHourDays += 1;
    }
  });

  const leaves = await Leave.find({ employee: targetUser._id, status: 'Approved' });
  const approvedLeaveDays = leaves.reduce((sum, lv) => {
    const d = new Date(lv.startDate);
    if (!isNaN(d.getTime()) && d.getFullYear() === Number(year) && d.getMonth() === monthIdx) {
      return sum + Number(lv.daysCount || 1);
    }
    return sum;
  }, 0);

  const payroll =
    existingDoc ||
    new Payroll({
      employee: targetUser._id,
      employeeId: targetUser.employeeId,
      month,
      year: Number(year),
      baseSalary: Number(targetUser.baseSalary || 25000),
    });

  payroll.employeeId = targetUser.employeeId;
  if (!existingDoc) {
    payroll.baseSalary = Number(targetUser.baseSalary || 25000);
  }
  payroll.presentDays = presentDays;
  payroll.underEightHourDays = underEightHourDays;
  payroll.approvedPaidLeaves = Math.min(approvedLeaveDays, 1);

  recalculatePayrollTotals(payroll);
  await payroll.save();
  return payroll.populate('employee', 'name employeeId role email');
};

// GET /api/payroll?month=Dec&year=2026
const getPayrolls = async (req, res) => {
  try {
    const now = new Date();
    const month = req.query.month || MONTHS[now.getMonth()];
    const year = Number(req.query.year || now.getFullYear());
    const canViewAll = isManagementRole(req.user.role);

    if (canViewAll) {
      // Only active employees are eligible for payroll
      const users = await User.find({ isActive: true, role: { $ne: 'Super Admin' } }).select(
        'name employeeId role email baseSalary'
      );
      const results = [];

      for (const u of users) {
        const existing = await Payroll.findOne({ employee: u._id, month, year });
        const synced = await buildOrSyncPayrollForUser(u, month, year, existing);
        results.push(synced);
      }

      return res.json(results);
    } else {
      if (req.user.isActive === false) {
        return res.json([]);
      }
      const existing = await Payroll.findOne({ employee: req.user._id, month, year });
      const synced = await buildOrSyncPayrollForUser(req.user, month, year, existing);
      return res.json([synced]);
    }
  } catch (error) {
    res.status(500).json({ message: 'Server error loading payrolls', error: error.message });
  }
};

// PUT /api/payroll/base-salary/:userId (Founder / Super Admin / Manager)
const updateEmployeeBaseSalary = async (req, res) => {
  try {
    if (!isManagementRole(req.user.role)) {
      return res.status(403).json({ message: 'Only Founder / Admin / Manager can set employee base salary.' });
    }

    const { baseSalary, month, year } = req.body;
    const numericSalary = Number(baseSalary);
    if (isNaN(numericSalary) || numericSalary < 0) {
      return res.status(400).json({ message: 'Please enter a valid base salary amount.' });
    }

    const targetUser = await User.findById(req.params.userId);
    if (!targetUser) {
      return res.status(404).json({ message: 'Employee not found.' });
    }

    if (targetUser.isActive === false) {
      return res.status(400).json({ message: 'Cannot configure payroll for a deactivated employee.' });
    }

    targetUser.baseSalary = numericSalary;
    await targetUser.save();

    const now = new Date();
    const targetMonth = month || MONTHS[now.getMonth()];
    const targetYear = Number(year || now.getFullYear());

    const existingPayroll = await Payroll.findOne({
      employee: targetUser._id,
      month: targetMonth,
      year: targetYear,
    });

    if (existingPayroll) {
      existingPayroll.baseSalary = numericSalary;
    }

    const syncedPayroll = await buildOrSyncPayrollForUser(
      targetUser,
      targetMonth,
      targetYear,
      existingPayroll
    );

    res.json({
      message: `Base salary updated to ₹${numericSalary.toLocaleString('en-IN')} for ${targetUser.name}.`,
      payroll: syncedPayroll,
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error updating base salary', error: error.message });
  }
};

// PUT /api/payroll/:id/manage (Founder / Super Admin / Manager: incentives, baseSalary, status, lwpDays)
const updatePayrollMeta = async (req, res) => {
  try {
    if (!isManagementRole(req.user.role)) {
      return res.status(403).json({ message: 'Only Founder / Admin / Manager can modify salary or incentives.' });
    }

    const { baseSalary, incentives, incentiveNote, lwpDays, status, totalWorkingDays } = req.body;
    const payroll = await Payroll.findById(req.params.id).populate('employee', 'name employeeId role email');

    if (!payroll) {
      return res.status(404).json({ message: 'Payroll record not found.' });
    }

    if (baseSalary !== undefined) payroll.baseSalary = Number(baseSalary);
    if (incentives !== undefined) payroll.incentives = Number(incentives);
    if (incentiveNote !== undefined) payroll.incentiveNote = incentiveNote;
    if (lwpDays !== undefined) payroll.lwpDays = Number(lwpDays);
    if (totalWorkingDays !== undefined) payroll.totalWorkingDays = Number(totalWorkingDays);
    if (status !== undefined) payroll.status = status;

    recalculatePayrollTotals(payroll);
    await payroll.save();

    res.json({ message: 'Payroll updated successfully.', payroll });
  } catch (error) {
    res.status(500).json({ message: 'Server error updating payroll', error: error.message });
  }
};

// POST /api/payroll/:id/day-adjustment (Employee or Admin requests/logs per-day adjustment)
const addDayAdjustment = async (req, res) => {
  try {
    const { date, workedHours, requiredHours, adjustmentType, amountAdjustment, reason } = req.body;
    const payroll = await Payroll.findById(req.params.id).populate('employee', 'name employeeId role email');

    if (!payroll) {
      return res.status(404).json({ message: 'Payroll record not found.' });
    }

    const isOwner = payroll.employee._id.toString() === req.user._id.toString();
    if (!isOwner && !isManagementRole(req.user.role)) {
      return res.status(403).json({ message: 'Not authorized for this payroll record.' });
    }

    if (!date || !reason) {
      return res.status(400).json({ message: 'Date and adjustment reason ("why to adjust") are required.' });
    }

    const autoStatus = isManagementRole(req.user.role) && req.body.autoApprove ? 'Approved' : 'Pending';

    payroll.dayAdjustments.push({
      date,
      workedHours: Number(workedHours || 0),
      requiredHours: Number(requiredHours || 8),
      adjustmentType: adjustmentType || 'Extra Hours Offset',
      amountAdjustment: Number(amountAdjustment || 0),
      reason,
      status: autoStatus,
      messages: [
        {
          sender: req.user._id,
          senderName: req.user.name,
          senderRole: req.user.role,
          text: reason,
        },
      ],
    });

    recalculatePayrollTotals(payroll);
    await payroll.save();

    res.status(201).json({ message: 'Day adjustment request added.', payroll });
  } catch (error) {
    res.status(500).json({ message: 'Server error adding day adjustment', error: error.message });
  }
};

// PUT /api/payroll/:id/day-adjustment/:adjId/status (Founder / Super Admin / Manager)
const reviewDayAdjustment = async (req, res) => {
  try {
    if (!isManagementRole(req.user.role)) {
      return res.status(403).json({ message: 'Only Founder / Admin / Manager can approve or reject adjustments.' });
    }

    const { status, amountAdjustment, adminNote } = req.body;
    if (!['Approved', 'Rejected', 'Pending'].includes(status)) {
      return res.status(400).json({ message: 'Invalid adjustment status.' });
    }

    const payroll = await Payroll.findById(req.params.id).populate('employee', 'name employeeId role email');
    if (!payroll) {
      return res.status(404).json({ message: 'Payroll record not found.' });
    }

    const adj = payroll.dayAdjustments.id(req.params.adjId);
    if (!adj) {
      return res.status(404).json({ message: 'Day adjustment entry not found.' });
    }

    adj.status = status;
    if (amountAdjustment !== undefined) adj.amountAdjustment = Number(amountAdjustment);
    if (adminNote !== undefined) adj.adminNote = adminNote;

    if (adminNote && adminNote.trim()) {
      adj.messages.push({
        sender: req.user._id,
        senderName: req.user.name,
        senderRole: req.user.role,
        text: `[${status}] ${adminNote.trim()}`,
      });
    }

    recalculatePayrollTotals(payroll);
    await payroll.save();

    res.json({ message: `Adjustment ${status}.`, payroll });
  } catch (error) {
    res.status(500).json({ message: 'Server error reviewing adjustment', error: error.message });
  }
};

// POST /api/payroll/:id/message (Two-way thread or per-day adjustment message)
const postPayrollMessage = async (req, res) => {
  try {
    const { text, adjId } = req.body;
    if (!text || !text.trim()) {
      return res.status(400).json({ message: 'Message text is required.' });
    }

    const payroll = await Payroll.findById(req.params.id).populate('employee', 'name employeeId role email');
    if (!payroll) {
      return res.status(404).json({ message: 'Payroll record not found.' });
    }

    const isOwner = payroll.employee._id.toString() === req.user._id.toString();
    if (!isOwner && !isManagementRole(req.user.role)) {
      return res.status(403).json({ message: 'Not authorized to message on this payroll.' });
    }

    const msgObj = {
      sender: req.user._id,
      senderName: req.user.name,
      senderRole: req.user.role,
      text: text.trim(),
    };

    if (adjId) {
      const adj = payroll.dayAdjustments.id(adjId);
      if (!adj) return res.status(404).json({ message: 'Adjustment item not found.' });
      adj.messages.push(msgObj);
    } else {
      payroll.threadMessages.push(msgObj);
    }

    await payroll.save();
    res.status(201).json({ message: 'Message sent.', payroll });
  } catch (error) {
    res.status(500).json({ message: 'Server error posting message', error: error.message });
  }
};

module.exports = {
  getPayrolls,
  updatePayrollMeta,
  updateEmployeeBaseSalary,
  addDayAdjustment,
  reviewDayAdjustment,
  postPayrollMessage,
};