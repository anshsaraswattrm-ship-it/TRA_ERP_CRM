const Payroll = require('../models/Payroll');
const Attendance = require('../models/Attendance');
const Leave = require('../models/Leave');
const User = require('../models/User');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
const EIGHT_PLUS_THRESHOLD = 8.5; // >= 8h 30m counts as 8h+
const MIN_FULL_SHIFT_HOURS = 8.0; // >= 8h to < 8.5h is Normal full shift
const HALF_DAY_MIN_HOURS = 4.0;   // >= 4h to < 8h is Half Day (0.5 day cut)
const SALARY_DIVISOR_DAYS = 30;   // Per-day salary = baseSalary / 30

const isManagementRole = (role = '') =>
  ['Super Admin', 'Founder and Director', 'Manager'].includes(role);

// Enforce Dec 2026 as the starting month of Payroll Engine
const isBeforePayrollStart = (month, year) => {
  const y = Number(year);
  const mIdx = MONTHS.indexOf(month);
  if (y < 2026) return true;
  if (y === 2026 && mIdx < 11) return true; // Index 11 = 'Dec'
  return false;
};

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

const formatHoursMinutes = (decimalHours) => {
  if (!decimalHours || decimalHours <= 0) return '0h 0m';
  const totalMins = Math.round(decimalHours * 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return `${h}h ${m}m`;
};

const recalculatePayrollTotals = (payroll) => {
  const perDayRate = Number(payroll.baseSalary || 0) / SALARY_DIVISOR_DAYS;

  // Approved day adjustments sum (+ or - INR)
  const approvedAdjSum = (payroll.dayAdjustments || [])
    .filter((adj) => adj.status === 'Approved')
    .reduce((acc, adj) => acc + Number(adj.amountAdjustment || 0), 0);

  // Dates waived/credited via Approved day adjustments
  const approvedAdjDates = new Set(
    (payroll.dayAdjustments || [])
      .filter((adj) => adj.status === 'Approved')
      .map((adj) => adj.date)
  );

  // Raw deduction days from actual attendance logs (Absent = 1, Half Day = 0.5)
  // Subtract 1 day for each approved adjustment date that falls on a deduction day
  const rawDeductionDays = Number(payroll.rawDeductionDays || 0);
  const waivedDaysCount = Number(payroll.waivedByAdjDays || 0);
  const effectivePaidLeaves = Math.min(Number(payroll.approvedPaidLeaves || 0), 1);

  const netLwpDays = Math.max(
    0,
    Number((rawDeductionDays - effectivePaidLeaves - waivedDaysCount).toFixed(2))
  );

  const lwpDeduction = Math.round(netLwpDays * perDayRate);
  const netAdjustments = Math.round(approvedAdjSum);
  const incentives = Math.round(Number(payroll.incentives || 0));

  payroll.totalWorkingDays = SALARY_DIVISOR_DAYS;
  payroll.lwpDays = netLwpDays;
  payroll.lwpDeduction = lwpDeduction;
  payroll.netAdjustments = netAdjustments;
  payroll.netPayable = Math.max(
    0,
    Math.round(Number(payroll.baseSalary || 0) + incentives - lwpDeduction + netAdjustments)
  );
};

// Sync or fetch monthly payroll + detailed daily attendance breakdown
const buildOrSyncPayrollForUser = async (targetUser, month, year, existingDoc = null) => {
  const monthIdx = MONTHS.indexOf(month);
  const allLogs = await Attendance.find({ employee: targetUser._id });

  const monthLogs = allLogs
    .filter((log) => {
      if (!log.date) return false;
      const parts = log.date.split(' '); // DD MMM YYYY
      const logMonth = parts[1];
      const logYear = Number(parts[2]);
      const normalizedMonth = logMonth === 'Sep' ? 'Sept' : logMonth;
      return normalizedMonth === month && logYear === Number(year);
    })
    .sort((a, b) => {
      const dayA = parseInt(a.date.split(' ')[0], 10) || 0;
      const dayB = parseInt(b.date.split(' ')[0], 10) || 0;
      return dayA - dayB;
    });

  let presentDays = 0;         // >= 8.5h (8h+)
  let normalShiftDays = 0;     // 8.0h to 8.49h (e.g., 8h 10m)
  let halfDaysCount = 0;       // Half Day (0.5 day cut)
  let underEightHourDays = 0;  // < 8h or Absent count for display
  let rawDeductionDays = 0;    // Exact days to deduct (1 for Absent / <4h, 0.5 for Half Day)

  const deductionDateUnits = new Map(); // date -> 0.5 or 1.0

  const dailyLogs = monthLogs.map((log) => {
    const hasBothTimes =
      log.clockInTime &&
      log.clockInTime !== '--:--' &&
      log.clockOutTime &&
      log.clockOutTime !== '--:--';

    const hrs = hasBothTimes ? calculateWorkedHours(log.clockInTime, log.clockOutTime) : 0;
    let bucket = 'normal'; // 'full' (>=8.5h), 'normal' (8-8.49h), 'half' (0.5 cut), 'short' (1.0 cut / Absent)
    let dayCut = 0;

    if (log.status === 'Absent') {
      underEightHourDays += 1;
      dayCut = 1.0;
      bucket = 'short';
    } else if (log.status === 'Unpaid Half Day') {
      halfDaysCount += 1;
      underEightHourDays += 1;
      dayCut = 0.5;
      bucket = 'half';
    } else if (log.status === 'Paid Half Day' || log.status === 'Paid Short Leave') {
      normalShiftDays += 1;
      dayCut = 0;
      bucket = 'normal';
    } else if (hasBothTimes) {
      if (hrs >= EIGHT_PLUS_THRESHOLD) {
        presentDays += 1;
        dayCut = 0;
        bucket = 'full';
      } else if (hrs >= MIN_FULL_SHIFT_HOURS) {
        normalShiftDays += 1;
        dayCut = 0;
        bucket = 'normal';
      } else if (hrs >= HALF_DAY_MIN_HOURS) {
        // Worked 4h to 7h 59m -> Half Day salary cut (0.5 day)
        halfDaysCount += 1;
        underEightHourDays += 1;
        dayCut = 0.5;
        bucket = 'half';
      } else {
        // Worked under 4h -> Full day cut (1.0 day)
        underEightHourDays += 1;
        dayCut = 1.0;
        bucket = 'short';
      }
    } else {
      // Clocked in today, clock-out pending -> don't deduct until day closes
      normalShiftDays += 1;
      dayCut = 0;
      bucket = 'normal';
    }

    if (dayCut > 0) {
      rawDeductionDays += dayCut;
      deductionDateUnits.set(log.date, dayCut);
    }

    return {
      _id: log._id,
      date: log.date,
      clockInTime: log.clockInTime || '--:--',
      clockOutTime: log.clockOutTime || '--:--',
      status: log.status || 'Absent',
      workedHours: hrs,
      workedFormatted: formatHoursMinutes(hrs),
      dayCut,
      bucket,
    };
  });

  // Check Approved Leaves in Leave Action Center for this month
  const leaves = await Leave.find({ employee: targetUser._id, status: 'Approved' });
  let approvedPaidLeaveQuotaUsed = 0;

  leaves.forEach((lv) => {
    const d = new Date(lv.startDate);
    if (!isNaN(d.getTime()) && d.getFullYear() === Number(year) && d.getMonth() === monthIdx) {
      const isHalfLeave = (lv.leaveType || '').toLowerCase().includes('half');
      const leaveUnits = isHalfLeave ? 0.5 : Number(lv.daysCount || 1);
      if ((lv.leaveType || '').toLowerCase().includes('paid')) {
        approvedPaidLeaveQuotaUsed += leaveUnits;
      }
    }
  });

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
  payroll.approvedPaidLeaves = Math.min(approvedPaidLeaveQuotaUsed, 1);

  // Calculate waived days from Approved day adjustments matching deduction dates
  let waivedByAdjDays = 0;
  (payroll.dayAdjustments || []).forEach((adj) => {
    if (adj.status === 'Approved' && deductionDateUnits.has(adj.date)) {
      waivedByAdjDays += deductionDateUnits.get(adj.date);
    }
  });

  // Attach transient calculation fields before recalculating
  payroll.rawDeductionDays = rawDeductionDays;
  payroll.waivedByAdjDays = waivedByAdjDays;

  recalculatePayrollTotals(payroll);
  await payroll.save();

  const populated = await payroll.populate('employee', 'name employeeId role email isActive');
  const obj = populated.toObject();
  obj.normalShiftDays = normalShiftDays;
  obj.halfDaysCount = halfDaysCount;
  obj.perDayRate = Math.round(Number(payroll.baseSalary || 0) / SALARY_DIVISOR_DAYS);
  obj.dailyLogs = dailyLogs;
  return obj;
};

// GET /api/payroll?month=Dec&year=2026
const getPayrolls = async (req, res) => {
  try {
    const now = new Date();
    const month = req.query.month || MONTHS[now.getMonth()];
    const year = Number(req.query.year || now.getFullYear());

    // Payroll starts from Dec 2026 onwards only
    if (isBeforePayrollStart(month, year)) {
      return res.json([]);
    }

    const canViewAll = isManagementRole(req.user.role);

    if (canViewAll) {
      // Strictly exclude deactivated users and Super Admin
      const activeUsers = await User.find({ isActive: true, role: { $ne: 'Super Admin' } }).select(
        'name employeeId role email baseSalary isActive'
      );
      const activeIds = activeUsers.map((u) => u._id);

      // Remove any payroll records for users who were deactivated
      await Payroll.deleteMany({ month, year, employee: { $nin: activeIds } });

      const results = [];
      for (const u of activeUsers) {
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
      message: `Base salary updated to ₹${numericSalary.toLocaleString('en-IN')} (₹${Math.round(
        numericSalary / SALARY_DIVISOR_DAYS
      ).toLocaleString('en-IN')}/day) for ${targetUser.name}.`,
      payroll: syncedPayroll,
    });
  } catch (error) {
    res.status(500).json({ message: 'Server error updating base salary', error: error.message });
  }
};

// PUT /api/payroll/:id/manage (Founder / Super Admin / Manager: incentives, baseSalary, status)
const updatePayrollMeta = async (req, res) => {
  try {
    if (!isManagementRole(req.user.role)) {
      return res.status(403).json({ message: 'Only Founder / Admin / Manager can modify salary or incentives.' });
    }

    const { baseSalary, incentives, incentiveNote, status } = req.body;
    const payroll = await Payroll.findById(req.params.id).populate('employee', 'name employeeId role email baseSalary');

    if (!payroll) {
      return res.status(404).json({ message: 'Payroll record not found.' });
    }

    if (baseSalary !== undefined) payroll.baseSalary = Number(baseSalary);
    if (incentives !== undefined) payroll.incentives = Number(incentives);
    if (incentiveNote !== undefined) payroll.incentiveNote = incentiveNote;
    if (status !== undefined) payroll.status = status;

    const synced = await buildOrSyncPayrollForUser(
      payroll.employee,
      payroll.month,
      payroll.year,
      payroll
    );

    res.json({ message: 'Payroll updated successfully.', payroll: synced });
  } catch (error) {
    res.status(500).json({ message: 'Server error updating payroll', error: error.message });
  }
};

// POST /api/payroll/:id/day-adjustment (Employee or Admin requests/logs per-day adjustment)
const addDayAdjustment = async (req, res) => {
  try {
    const { date, workedHours, requiredHours, adjustmentType, amountAdjustment, reason } = req.body;
    const payroll = await Payroll.findById(req.params.id).populate('employee', 'name employeeId role email baseSalary');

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
      requiredHours: Number(requiredHours || EIGHT_PLUS_THRESHOLD),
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

    const synced = await buildOrSyncPayrollForUser(
      payroll.employee,
      payroll.month,
      payroll.year,
      payroll
    );

    res.status(201).json({ message: 'Day adjustment request added.', payroll: synced });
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

    const payroll = await Payroll.findById(req.params.id).populate('employee', 'name employeeId role email baseSalary');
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

    const synced = await buildOrSyncPayrollForUser(
      payroll.employee,
      payroll.month,
      payroll.year,
      payroll
    );

    res.json({ message: `Adjustment ${status}.`, payroll: synced });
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

    const payroll = await Payroll.findById(req.params.id).populate('employee', 'name employeeId role email baseSalary');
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
    const synced = await buildOrSyncPayrollForUser(
      payroll.employee,
      payroll.month,
      payroll.year,
      payroll
    );

    res.status(201).json({ message: 'Message sent.', payroll: synced });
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