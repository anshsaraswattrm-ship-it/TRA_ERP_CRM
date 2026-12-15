const Payroll = require('../models/Payroll');
const Attendance = require('../models/Attendance');
const Leave = require('../models/Leave');
const User = require('../models/User');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
const EIGHT_PLUS_THRESHOLD = 8.5;   // >= 8h 30m counts as 8.5h+
const HALF_DAY_MIN_HOURS = 3.75;    // ~3h 45m to 4h 45m -> Half Day (0.5 cut)
const HALF_DAY_MAX_HOURS = 4.75;
const SALARY_DIVISOR_DAYS = 30;     // Per-day salary = baseSalary / 30

const isManagementRole = (role = '') =>
  ['Super Admin', 'Founder and Director', 'Manager'].includes(role);

const isBeforePayrollStart = (month, year) => {
  const y = Number(year);
  const mIdx = MONTHS.indexOf(month);
  if (y < 2026) return true;
  if (y === 2026 && mIdx < 11) return true; // Index 11 = 'Dec'
  return false;
};

const toAttendanceDateStr = (isoOrDateStr) => {
  if (!isoOrDateStr) return '';
  if (/^\d{2}\s[A-Za-z]{3,4}\s\d{4}$/.test(isoOrDateStr.trim())) {
    return isoOrDateStr.trim();
  }
  const d = new Date(isoOrDateStr);
  if (isNaN(d.getTime())) return isoOrDateStr;
  const day = String(d.getDate()).padStart(2, '0');
  const month = MONTHS[d.getMonth()];
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
};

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

  const approvedAdjSum = (payroll.dayAdjustments || [])
    .filter((adj) => adj.status === 'Approved')
    .reduce((acc, adj) => acc + Number(adj.amountAdjustment || 0), 0);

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

// Pure computation + optional preloaded logs/leaves so batch calls do zero extra queries
const computePayrollPayload = (
  targetUser,
  month,
  year,
  existingDoc,
  userLogs,
  userLeaves
) => {
  const monthIdx = MONTHS.indexOf(month);
  let approvedPaidLeaveQuotaUsed = 0;
  const approvedShortLeaveDates = new Map();
  const approvedPaidLeaveDates = new Set();

  (userLeaves || []).forEach((lv) => {
    const d = new Date(lv.startDate);
    if (!isNaN(d.getTime()) && d.getFullYear() === Number(year) && d.getMonth() === monthIdx) {
      const lType = (lv.leaveType || '').toLowerCase();
      if (lType.includes('short')) {
        const formattedDate = toAttendanceDateStr(lv.startDate);
        approvedShortLeaveDates.set(
          formattedDate,
          lv.waiveDeductionNote || 'Approved Short Leave'
        );
      } else if (lType.includes('paid')) {
        const isHalfLeave = lType.includes('half');
        const leaveUnits = isHalfLeave ? 0.5 : Number(lv.daysCount || 1);
        approvedPaidLeaveQuotaUsed += leaveUnits;
        approvedPaidLeaveDates.add(toAttendanceDateStr(lv.startDate));
      }
    }
  });

  const monthLogs = (userLogs || [])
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

  let presentDays = 0;
  let normalShiftDays = 0;
  let halfDaysCount = 0;
  let absentCount = 0;
  let paidLeaveDaysCount = 0;
  let underEightHourDays = 0;
  let rawDeductionDays = 0;

  const deductionDateUnits = new Map();

  const dailyLogs = monthLogs.map((log) => {
    const hasBothTimes =
      log.clockInTime &&
      log.clockInTime !== '--:--' &&
      log.clockOutTime &&
      log.clockOutTime !== '--:--';

    const hrs = hasBothTimes ? calculateWorkedHours(log.clockInTime, log.clockOutTime) : 0;
    let bucket = 'normal';
    let dayCut = 0;
    let displayStatus = log.status || 'Normal';

    const isFourToFourHalfShift =
      hasBothTimes && hrs >= HALF_DAY_MIN_HOURS && hrs <= HALF_DAY_MAX_HOURS;
    const hasApprovedShortLeave = approvedShortLeaveDates.has(log.date);
    const hasApprovedPaidLeave =
      approvedPaidLeaveDates.has(log.date) ||
      (log.status || '').toLowerCase().includes('paid leave');

    if (hasApprovedPaidLeave && paidLeaveDaysCount < 1) {
      paidLeaveDaysCount += 1;
      dayCut = 0;
      bucket = 'paid_leave';
      displayStatus = 'Paid Leave';
    } else if (hasApprovedShortLeave) {
      normalShiftDays += 1;
      dayCut = 0;
      bucket = 'normal';
      displayStatus = `Short Leave (${approvedShortLeaveDates.get(log.date)})`;
    } else if (log.status === 'Absent') {
      absentCount += 1;
      underEightHourDays += 1;
      dayCut = 1.0;
      bucket = 'absent';
      displayStatus = 'Absent';
    } else if (log.status === 'Unpaid Half Day' || isFourToFourHalfShift) {
      halfDaysCount += 1;
      underEightHourDays += 1;
      dayCut = 0.5;
      bucket = 'half';
      displayStatus = 'Half Day';
    } else if (hasBothTimes && hrs >= EIGHT_PLUS_THRESHOLD) {
      presentDays += 1;
      dayCut = 0;
      bucket = 'eight_plus';
      displayStatus = '8.5h+';
    } else {
      normalShiftDays += 1;
      dayCut = 0;
      bucket = 'normal';
      displayStatus = log.status || 'Normal';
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
      status: displayStatus,
      workedHours: hrs,
      workedFormatted: formatHoursMinutes(hrs),
      dayCut,
      bucket,
    };
  });

  const payrollDoc =
    existingDoc ||
    new Payroll({
      employee: targetUser._id,
      employeeId: targetUser.employeeId,
      month,
      year: Number(year),
      baseSalary: Number(targetUser.baseSalary || 25000),
    });

  payrollDoc.employeeId = targetUser.employeeId;
  if (!existingDoc) {
    payrollDoc.baseSalary = Number(targetUser.baseSalary || 25000);
  }
  payrollDoc.presentDays = presentDays;
  payrollDoc.underEightHourDays = underEightHourDays;
  payrollDoc.approvedPaidLeaves = Math.min(
    Math.max(approvedPaidLeaveQuotaUsed, paidLeaveDaysCount),
    1
  );

  let waivedByAdjDays = 0;
  (payrollDoc.dayAdjustments || []).forEach((adj) => {
    if (adj.status === 'Approved' && deductionDateUnits.has(adj.date)) {
      waivedByAdjDays += deductionDateUnits.get(adj.date);
    }
  });

  payrollDoc.rawDeductionDays = rawDeductionDays;
  payrollDoc.waivedByAdjDays = waivedByAdjDays;

  recalculatePayrollTotals(payrollDoc);

  const plain = payrollDoc.toObject ? payrollDoc.toObject() : { ...payrollDoc };
  plain.employee = {
    _id: targetUser._id,
    name: targetUser.name,
    employeeId: targetUser.employeeId,
    role: targetUser.role,
    email: targetUser.email,
    isActive: targetUser.isActive !== false,
  };
  plain.normalShiftDays = normalShiftDays;
  plain.halfDaysCount = halfDaysCount;
  plain.absentCount = absentCount;
  plain.perDayRate = Math.round(Number(payrollDoc.baseSalary || 0) / SALARY_DIVISOR_DAYS);
  plain.dailyLogs = dailyLogs;

  return { payrollDoc, payload: plain };
};

const buildOrSyncPayrollForUser = async (targetUser, month, year, existingDoc = null) => {
  const [userLogs, userLeaves] = await Promise.all([
    Attendance.find({ employee: targetUser._id }).lean(),
    Leave.find({ employee: targetUser._id, status: 'Approved' }).lean(),
  ]);

  const { payrollDoc, payload } = computePayrollPayload(
    targetUser,
    month,
    year,
    existingDoc,
    userLogs,
    userLeaves
  );

  await payrollDoc.save();
  return payload;
};

// GET /api/payroll?month=Dec&year=2026
const getPayrolls = async (req, res) => {
  try {
    const now = new Date();
    const month = req.query.month || MONTHS[now.getMonth()];
    const year = Number(req.query.year || now.getFullYear());

    if (isBeforePayrollStart(month, year)) {
      return res.json([]);
    }

    const canViewAll = isManagementRole(req.user.role);

    if (canViewAll) {
      const activeUsers = await User.find({ isActive: true, role: { $ne: 'Super Admin' } })
        .select('name employeeId role email baseSalary isActive')
        .lean();

      const activeIds = activeUsers.map((u) => u._id);

      // Batch fetch all logs, leaves, and existing payrolls in parallel
      const [, allLogs, allLeaves, existingPayrolls] = await Promise.all([
        Payroll.deleteMany({ month, year, employee: { $nin: activeIds } }),
        Attendance.find({ employee: { $in: activeIds } }).lean(),
        Leave.find({ employee: { $in: activeIds }, status: 'Approved' }).lean(),
        Payroll.find({ employee: { $in: activeIds }, month, year }),
      ]);

      const logsByUser = new Map();
      allLogs.forEach((lg) => {
        const key = String(lg.employee);
        if (!logsByUser.has(key)) logsByUser.set(key, []);
        logsByUser.get(key).push(lg);
      });

      const leavesByUser = new Map();
      allLeaves.forEach((lv) => {
        const key = String(lv.employee);
        if (!leavesByUser.has(key)) leavesByUser.set(key, []);
        leavesByUser.get(key).push(lv);
      });

      const payrollByUser = new Map();
      existingPayrolls.forEach((p) => {
        payrollByUser.set(String(p.employee), p);
      });

      const docsToSave = [];
      const results = activeUsers.map((u) => {
        const key = String(u._id);
        const { payrollDoc, payload } = computePayrollPayload(
          u,
          month,
          year,
          payrollByUser.get(key) || null,
          logsByUser.get(key) || [],
          leavesByUser.get(key) || []
        );
        docsToSave.push(payrollDoc);
        return payload;
      });

      if (docsToSave.length > 0) {
        const ops = docsToSave.map((doc) => ({
          updateOne: {
            filter: { _id: doc._id },
            update: {
              $set: {
                employee: doc.employee,
                employeeId: doc.employeeId,
                month: doc.month,
                year: doc.year,
                baseSalary: doc.baseSalary,
                incentives: doc.incentives,
                incentiveNote: doc.incentiveNote,
                totalWorkingDays: doc.totalWorkingDays,
                presentDays: doc.presentDays,
                normalShiftDays: doc.normalShiftDays,
                underEightHourDays: doc.underEightHourDays,
                approvedPaidLeaves: doc.approvedPaidLeaves,
                lwpDays: doc.lwpDays,
                lwpDeduction: doc.lwpDeduction,
                netAdjustments: doc.netAdjustments,
                netPayable: doc.netPayable,
                status: doc.status,
                dayAdjustments: doc.dayAdjustments,
                threadMessages: doc.threadMessages,
              },
            },
            upsert: true,
          },
        }));
        await Payroll.bulkWrite(ops, { ordered: false });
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
      return res.status(400).json({ message: 'Date and reason are required.' });
    }

    const autoStatus = isManagementRole(req.user.role) && req.body.autoApprove ? 'Approved' : 'Pending';
    let normalizedAmount = Number(amountAdjustment || 0);
    if (adjustmentType === 'LWP Deduction' && normalizedAmount > 0) {
      normalizedAmount = -normalizedAmount;
    }

    payroll.dayAdjustments.push({
      date,
      workedHours: Number(workedHours || 0),
      requiredHours: Number(requiredHours || EIGHT_PLUS_THRESHOLD),
      adjustmentType: adjustmentType || 'Full Day Credit',
      amountAdjustment: normalizedAmount,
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

    res.status(201).json({ message: 'Adjustment saved.', payroll: synced });
  } catch (error) {
    res.status(500).json({ message: 'Server error adding adjustment', error: error.message });
  }
};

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

const deleteDayAdjustment = async (req, res) => {
  try {
    const payroll = await Payroll.findById(req.params.id).populate('employee', 'name employeeId role email baseSalary');
    if (!payroll) {
      return res.status(404).json({ message: 'Payroll record not found.' });
    }

    const isOwner = payroll.employee._id.toString() === req.user._id.toString();
    if (!isOwner && !isManagementRole(req.user.role)) {
      return res.status(403).json({ message: 'Not authorized to delete this adjustment.' });
    }

    const adj = payroll.dayAdjustments.id(req.params.adjId);
    if (!adj) {
      return res.status(404).json({ message: 'Adjustment entry not found.' });
    }

    adj.deleteOne();

    const synced = await buildOrSyncPayrollForUser(
      payroll.employee,
      payroll.month,
      payroll.year,
      payroll
    );

    res.json({ message: 'Adjustment deleted.', payroll: synced });
  } catch (error) {
    res.status(500).json({ message: 'Server error deleting adjustment', error: error.message });
  }
};

const postPayrollMessage = async (req, res) => {
  try {
    const { text, adjId, dayDate } = req.body;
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
      text: dayDate ? `[${dayDate}] ${text.trim()}` : text.trim(),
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
  deleteDayAdjustment,
  postPayrollMessage,
};