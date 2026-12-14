import { useState, useEffect } from 'react';
import {
  Calculator,
  MessageSquare,
  SlidersHorizontal,
  CheckCircle2,
  XCircle,
  Send,
  X,
  Loader2,
  Clock,
  IndianRupee,
  Wallet,
  Download,
  CalendarDays,
  ChevronDown,
} from 'lucide-react';

const API_BASE = 'https://tra-erp-crm.onrender.com';
const ALL_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];

const formatINR = (num) => `₹${Number(num || 0).toLocaleString('en-IN')}`;

const getAvailableMonthsForYear = (yr) => {
  if (Number(yr) === 2026) return ['Dec'];
  return ALL_MONTHS;
};

const getBucketCategory = (log) => {
  if (log.bucket) return log.bucket;
  if (log.status === 'Absent') return 'short';
  const hrs = Number(log.workedHours || 0);
  if (log.status === 'Unpaid Half Day' || (hrs >= 3.75 && hrs <= 4.75)) return 'half';
  if (hrs >= 8.5) return 'full';
  return 'normal';
};

export default function Payroll() {
  const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
  const userRole = userInfo?.role || '';
  const isManagement = ['Super Admin', 'Founder and Director', 'Manager'].includes(userRole);

  const now = new Date();
  const initialYear = now.getFullYear() < 2026 ? 2026 : now.getFullYear();
  const initialMonth = initialYear === 2026 ? 'Dec' : ALL_MONTHS[now.getMonth()];

  const [selectedMonth, setSelectedMonth] = useState(initialMonth);
  const [selectedYear, setSelectedYear] = useState(initialYear);

  const [payrolls, setPayrolls] = useState([]);
  const [salaryDrafts, setSalaryDrafts] = useState({});
  const [savingSalaryUserId, setSavingSalaryUserId] = useState(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState(null);

  const [salarySetupOpen, setSalarySetupOpen] = useState(false);
  const [attendanceModalRecord, setAttendanceModalRecord] = useState(null);
  const [openActionMenuId, setOpenActionMenuId] = useState(null);
  const [activeRecord, setActiveRecord] = useState(null);

  const [incentivesInput, setIncentivesInput] = useState('');
  const [incentiveNoteInput, setIncentiveNoteInput] = useState('');
  const [statusInput, setStatusInput] = useState('Draft');

  const [adjDate, setAdjDate] = useState('');
  const [adjWorkedHours, setAdjWorkedHours] = useState('');
  const [adjType, setAdjType] = useState('Extra Hours Offset');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');

  const [reviewNotes, setReviewNotes] = useState({});
  const [reviewAmounts, setReviewAmounts] = useState({});

  // Per-day Late / Early Leave Dialogue & Two-Way Chat
  const [perDayNoteDate, setPerDayNoteDate] = useState('');
  const [chatText, setChatText] = useState('');
  const [selectedAdjIdForMsg, setSelectedAdjIdForMsg] = useState('');

  const getAuthHeaders = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${userInfo?.token}`,
  });

  const showBanner = (type, text) => {
    setBanner({ type, text });
  };

  const handleYearChange = (newYear) => {
    const yr = Number(newYear);
    setSelectedYear(yr);
    const validMonths = getAvailableMonthsForYear(yr);
    if (!validMonths.includes(selectedMonth)) {
      setSelectedMonth(validMonths[0]);
    }
  };

  const syncOpenModals = (list, targetId, attId) => {
    if (targetId) {
      const found = list.find((item) => item._id === targetId);
      if (found) {
        setActiveRecord(found);
        setIncentivesInput(found.incentives ?? 0);
        setIncentiveNoteInput(found.incentiveNote || '');
        setStatusInput(found.status || 'Draft');
      }
    }
    if (attId) {
      const foundAtt = list.find((item) => item._id === attId);
      if (foundAtt) setAttendanceModalRecord(foundAtt);
    }
  };

  const fetchPayrolls = async (preserveId = null, preserveAttId = null) => {
    setLoading(true);
    try {
      const res = await fetch(
        `${API_BASE}/api/payroll?month=${encodeURIComponent(selectedMonth)}&year=${selectedYear}`,
        { headers: getAuthHeaders() }
      );
      if (res.ok) {
        const data = await res.json();
        const list = (Array.isArray(data) ? data : []).filter(
          (item) => item.employee?.isActive !== false
        );
        setPayrolls(list);

        const nextDrafts = {};
        list.forEach((item) => {
          const uid = item.employee?._id || item.employee;
          if (uid) nextDrafts[uid] = item.baseSalary ?? 25000;
        });
        setSalaryDrafts(nextDrafts);

        syncOpenModals(list, preserveId, preserveAttId);
      } else {
        const err = await res.json();
        showBanner('error', err.message || 'Failed to load payroll records.');
      }
    } catch (error) {
      console.error('Payroll fetch error:', error);
      showBanner('error', 'Network error while syncing payroll.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (userInfo?.token) {
      fetchPayrolls(activeRecord?._id || null, attendanceModalRecord?._id || null);
    }
  }, [selectedMonth, selectedYear, userInfo?.token]);

  const downloadEmployeePayrollCSV = (record) => {
    const empName = record.employee?.name || userInfo?.name || 'Employee';
    const empRole = record.employee?.role || userRole || '';
    const escapeCSV = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

    const lines = [];
    lines.push(['RAPTOR ERP - MONTHLY ATTENDANCE & SALARY STATEMENT'].map(escapeCSV).join(','));
    lines.push(
      ['Employee Name', 'Employee ID', 'Role', 'Month', 'Year', 'Payroll Status']
        .map(escapeCSV)
        .join(',')
    );
    lines.push(
      [empName, record.employeeId, empRole, record.month, record.year, 'Approved']
        .map(escapeCSV)
        .join(',')
    );
    lines.push('');

    lines.push(['SALARY BREAKDOWN (PER DAY = BASE / 30)'].map(escapeCSV).join(','));
    lines.push(
      [
        'Base Salary (INR)',
        'Per Day Rate (Base/30)',
        '8h+ Days (8.5h+)',
        'Normal Shift Days',
        'Half Days (4-4.5h / 0.5 Cut)',
        'Approved Paid Leave',
        'Net LWP Cut Days',
        'LWP Deduction (INR)',
        'Incentives (INR)',
        'Approved Adjustments (INR)',
        'Net Payable (INR)',
      ]
        .map(escapeCSV)
        .join(',')
    );
    lines.push(
      [
        record.baseSalary,
        Math.round(Number(record.baseSalary || 0) / 30),
        record.presentDays,
        record.normalShiftDays ?? 0,
        record.halfDaysCount ?? 0,
        record.approvedPaidLeaves,
        record.lwpDays,
        record.lwpDeduction,
        record.incentives,
        record.netAdjustments,
        record.netPayable,
      ]
        .map(escapeCSV)
        .join(',')
    );
    lines.push('');

    lines.push(['DAILY ATTENDANCE LOGS'].map(escapeCSV).join(','));
    lines.push(
      ['Date', 'Clock In', 'Clock Out', 'Worked Duration', 'Day Deduction', 'Status']
        .map(escapeCSV)
        .join(',')
    );

    const logs = record.dailyLogs || [];
    if (logs.length > 0) {
      logs.forEach((lg) => {
        lines.push(
          [
            lg.date,
            lg.clockInTime,
            lg.clockOutTime,
            lg.workedFormatted || `${lg.workedHours}h`,
            lg.dayCut ? `${lg.dayCut} Day Cut` : '0 (No Auto Cut)',
            lg.status,
          ]
            .map(escapeCSV)
            .join(',')
        );
      });
    } else {
      lines.push(['No attendance logs recorded for this month'].map(escapeCSV).join(','));
    }

    if ((record.dayAdjustments || []).length > 0) {
      lines.push('');
      lines.push(['PER-DAY NOTES & ADJUSTMENTS'].map(escapeCSV).join(','));
      lines.push(
        ['Date', 'Type', 'Worked Hours', 'Amount (INR)', 'Reason / Note', 'Status']
          .map(escapeCSV)
          .join(',')
      );
      record.dayAdjustments.forEach((adj) => {
        lines.push(
          [
            adj.date,
            adj.adjustmentType,
            adj.workedHours,
            adj.amountAdjustment,
            adj.reason,
            adj.status,
          ]
            .map(escapeCSV)
            .join(',')
        );
      });
    }

    const csvContent = '\uFEFF' + lines.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName = empName.replace(/[^a-zA-Z0-9_-]/g, '_');
    link.href = url;
    link.download = `${safeName}_${record.month}_${record.year}_Payroll_Attendance.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDirectApproveSalary = async (record) => {
    setOpenActionMenuId(null);
    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch(`${API_BASE}/api/payroll/${record._id}/manage`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ status: 'Approved' }),
      });
      const data = await res.json();
      if (res.ok) {
        const mergedRecord = { ...record, ...(data.payroll || {}), status: 'Approved' };
        downloadEmployeePayrollCSV(mergedRecord);
        showBanner(
          'success',
          `Salary approved for ${record.employee?.name || record.employeeId} and CSV statement downloaded.`
        );
        await fetchPayrolls(activeRecord?._id || null, attendanceModalRecord?._id || null);
      } else {
        showBanner('error', data.message || 'Failed to approve salary.');
      }
    } catch (err) {
      console.error('Direct approve error:', err);
      showBanner('error', 'Network error approving salary.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEmployeeBaseSalary = async (userId) => {
    const val = Number(salaryDrafts[userId]);
    if (isNaN(val) || val < 0) {
      showBanner('error', 'Enter a valid base salary amount.');
      return;
    }

    setSavingSalaryUserId(userId);
    setBanner(null);
    try {
      const res = await fetch(`${API_BASE}/api/payroll/base-salary/${userId}`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          baseSalary: val,
          month: selectedMonth,
          year: selectedYear,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        showBanner(
          'success',
          data.message || `Salary updated and ${selectedMonth} ${selectedYear} payroll recalculated.`
        );
        await fetchPayrolls(activeRecord?._id || null, attendanceModalRecord?._id || null);
      } else {
        showBanner('error', data.message || 'Failed to update employee base salary.');
      }
    } catch (err) {
      console.error('Base salary update error:', err);
      showBanner('error', 'Network error while updating base salary.');
    } finally {
      setSavingSalaryUserId(null);
    }
  };

  const openPayrollDrawer = (record) => {
    setOpenActionMenuId(null);
    setActiveRecord(record);
    setIncentivesInput(record.incentives ?? 0);
    setIncentiveNoteInput(record.incentiveNote || '');
    setStatusInput(record.status || 'Draft');
    setAdjDate('');
    setAdjWorkedHours('');
    setAdjAmount('');
    setAdjReason('');
    setPerDayNoteDate(record.dailyLogs?.[record.dailyLogs.length - 1]?.date || '');
    setChatText('');
    setSelectedAdjIdForMsg('');
  };

  const handleSaveMeta = async (e) => {
    e.preventDefault();
    if (!activeRecord) return;
    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch(`${API_BASE}/api/payroll/${activeRecord._id}/manage`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          incentives: Number(incentivesInput),
          incentiveNote: incentiveNoteInput,
          status: statusInput,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        showBanner('success', 'Incentives and payroll status updated.');
        await fetchPayrolls(activeRecord._id, attendanceModalRecord?._id || null);
      } else {
        showBanner('error', data.message || 'Failed to update payroll.');
      }
    } catch (err) {
      console.error('Meta update error:', err);
      showBanner('error', 'Network error updating payroll.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddDayAdjustment = async (e) => {
    e.preventDefault();
    if (!activeRecord) return;
    if (!adjDate.trim() || !adjReason.trim()) {
      showBanner('error', 'Please enter the day/date and reason ("why to adjust").');
      return;
    }

    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch(`${API_BASE}/api/payroll/${activeRecord._id}/day-adjustment`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          date: adjDate.trim(),
          workedHours: Number(adjWorkedHours || 0),
          requiredHours: 8.5,
          adjustmentType: adjType,
          amountAdjustment: Number(adjAmount || 0),
          reason: adjReason.trim(),
          autoApprove: isManagement,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        showBanner('success', 'Per-day adjustment entry saved.');
        setAdjDate('');
        setAdjWorkedHours('');
        setAdjAmount('');
        setAdjReason('');
        await fetchPayrolls(activeRecord._id, attendanceModalRecord?._id || null);
      } else {
        showBanner('error', data.message || 'Failed to add adjustment.');
      }
    } catch (err) {
      console.error('Adjustment error:', err);
      showBanner('error', 'Network error adding adjustment.');
    } finally {
      setSaving(false);
    }
  };

  const handleReviewAdjustment = async (adjId, status) => {
    if (!activeRecord) return;
    setSaving(true);
    setBanner(null);
    try {
      const payload = {
        status,
        adminNote: reviewNotes[adjId] || '',
      };
      if (reviewAmounts[adjId] !== undefined && String(reviewAmounts[adjId]).trim() !== '') {
        payload.amountAdjustment = Number(reviewAmounts[adjId]);
      }

      const res = await fetch(
        `${API_BASE}/api/payroll/${activeRecord._id}/day-adjustment/${adjId}/status`,
        {
          method: 'PUT',
          headers: getAuthHeaders(),
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (res.ok) {
        showBanner('success', `Adjustment ${status} and payout recalculated.`);
        await fetchPayrolls(activeRecord._id, attendanceModalRecord?._id || null);
      } else {
        showBanner('error', data.message || 'Failed to review adjustment.');
      }
    } catch (err) {
      console.error('Review error:', err);
      showBanner('error', 'Network error reviewing adjustment.');
    } finally {
      setSaving(false);
    }
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!activeRecord || !chatText.trim()) return;

    setSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/payroll/${activeRecord._id}/message`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          text: chatText.trim(),
          adjId: selectedAdjIdForMsg || undefined,
          dayDate: !selectedAdjIdForMsg && perDayNoteDate ? perDayNoteDate : undefined,
        }),
      });
      if (res.ok) {
        setChatText('');
        await fetchPayrolls(activeRecord._id, attendanceModalRecord?._id || null);
      } else {
        const data = await res.json();
        showBanner('error', data.message || 'Failed to send message.');
      }
    } catch (err) {
      console.error('Message error:', err);
      showBanner('error', 'Network error sending message.');
    } finally {
      setSaving(false);
    }
  };

  const availableMonths = getAvailableMonthsForYear(selectedYear);

  return (
    <div className="w-full px-4 sm:px-6 lg:px-8 pb-12 pt-4 relative overflow-x-hidden">
      {/* Header + Top-Right Controls */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center mb-6 gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#084e8d] tracking-tight flex items-center gap-2">
            <Calculator size={26} /> Automated Payroll Engine
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Per-Day = Base ÷ 30 • Half Day only on ~4–4.5h shift (0.5d cut) • Late/Early has no auto half-day cut.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 bg-white p-2.5 rounded-2xl border border-slate-200 shadow-xs w-full lg:w-auto justify-end">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-[#084e8d]/30"
          >
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <select
            value={selectedYear}
            onChange={(e) => handleYearChange(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-[#084e8d]/30"
          >
            {[2026, 2027].map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>

          {isManagement && (
            <button
              type="button"
              onClick={() => setSalarySetupOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#084e8d] hover:bg-[#063a6b] text-white rounded-xl text-xs sm:text-sm font-bold shadow-xs transition-colors cursor-pointer"
            >
              <Wallet size={15} /> Base Salary Setup
            </button>
          )}
        </div>
      </div>

      {banner && (
        <div
          className={`mb-6 px-4 py-3 rounded-xl border text-xs sm:text-sm font-semibold flex items-center justify-between ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs font-bold opacity-70 hover:opacity-100 ml-4 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Automated Monthly Payroll Ledger */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-visible">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-[#084e8d] text-white">
              <tr>
                <th className="px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  Employee (Click for Sheet)
                </th>
                <th className="px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  8h+ / Normal / Half &amp; Absent
                </th>
                <th className="px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  Base Salary (÷30)
                </th>
                <th className="px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  Incentives
                </th>
                <th className="px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  LWP Cut / Adj
                </th>
                <th className="px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  Net Payout
                </th>
                <th className="px-4 py-3.5 text-right text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loading ? (
                <tr>
                  <td colSpan="7" className="px-6 py-10 text-center text-slate-500">
                    <Loader2 className="animate-spin inline mr-2" size={18} /> Calculating {selectedMonth}{' '}
                    {selectedYear} payroll...
                  </td>
                </tr>
              ) : payrolls.length > 0 ? (
                payrolls.map((row) => {
                  const perDay = Math.round(Number(row.baseSalary || 0) / 30);
                  return (
                    <tr
                      key={row._id}
                      onClick={() => setAttendanceModalRecord(row)}
                      className="hover:bg-blue-50/40 transition-colors cursor-pointer"
                    >
                      <td className="px-4 py-4 whitespace-nowrap">
                        <div className="flex flex-col">
                          <span className="font-bold text-[#084e8d] underline decoration-[#084e8d]/30 underline-offset-2 text-xs sm:text-sm">
                            {row.employee?.name || userInfo?.name}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {row.employeeId} ({row.employee?.role || userRole})
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap text-xs">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-bold text-emerald-700">
                            8h+ (8.5h+): {row.presentDays}d
                          </span>
                          <span className="font-semibold text-slate-700">
                            Normal / Flex: {row.normalShiftDays ?? 0}d
                          </span>
                          <span className="text-red-600 font-bold">
                            Half Day (4–4.5h): {row.halfDaysCount ?? 0}d • Absent/Short: {row.underEightHourDays}d
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <div className="flex flex-col">
                          <span className="font-semibold text-slate-800">{formatINR(row.baseSalary)}</span>
                          <span className="text-[11px] text-slate-500">{formatINR(perDay)} / day</span>
                        </div>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap font-bold text-emerald-600">
                        + {formatINR(row.incentives)}
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap text-xs">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-bold text-[#e9272e]">
                            LWP: - {formatINR(row.lwpDeduction)} ({row.lwpDays}d)
                          </span>
                          <span className="font-semibold text-[#084e8d]">
                            Adj: {row.netAdjustments >= 0 ? '+' : ''}
                            {formatINR(row.netAdjustments)}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <div className="flex flex-col">
                          <span className="font-extrabold text-[#084e8d] text-sm sm:text-base">
                            {formatINR(row.netPayable)}
                          </span>
                          <span
                            className={`text-[10px] uppercase font-bold ${
                              row.status === 'Approved' || row.status === 'Paid'
                                ? 'text-emerald-600'
                                : 'text-slate-500'
                            }`}
                          >
                            {row.status}
                          </span>
                        </div>
                      </td>
                      <td
                        className="px-4 py-4 whitespace-nowrap text-right relative"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {isManagement ? (
                          <div className="inline-block relative text-left">
                            <button
                              type="button"
                              onClick={() =>
                                setOpenActionMenuId((prev) => (prev === row._id ? null : row._id))
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#084e8d] hover:bg-[#063a6b] text-white text-xs font-bold rounded-xl shadow-sm transition-colors cursor-pointer"
                            >
                              <SlidersHorizontal size={14} />
                              Adjust & Approve
                              <ChevronDown size={13} />
                            </button>

                            {openActionMenuId === row._id && (
                              <div className="absolute right-0 mt-2 w-56 rounded-xl bg-white shadow-xl border border-slate-200 z-40 py-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleDirectApproveSalary(row)}
                                  className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-emerald-700 hover:bg-emerald-50 flex items-center gap-2 cursor-pointer"
                                >
                                  <CheckCircle2 size={15} />
                                  <div>
                                    <div>Approve Salary</div>
                                    <div className="text-[10px] font-normal text-slate-500">
                                      Approve & download .csv
                                    </div>
                                  </div>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openPayrollDrawer(row)}
                                  className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-[#084e8d] hover:bg-blue-50 flex items-center gap-2 border-t border-slate-100 cursor-pointer"
                                >
                                  <SlidersHorizontal size={15} />
                                  <div>
                                    <div>Adjust & Approve</div>
                                    <div className="text-[10px] font-normal text-slate-500">
                                      Incentives, day adj & chat
                                    </div>
                                  </div>
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openPayrollDrawer(row)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#084e8d] hover:bg-[#063a6b] text-white text-xs font-bold rounded-xl shadow-sm transition-colors cursor-pointer"
                          >
                            <SlidersHorizontal size={14} />
                            Request Adj / Chat
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan="7" className="px-6 py-10 text-center text-xs sm:text-sm text-slate-500">
                    Payroll starts from Dec 2026. No records found for {selectedMonth} {selectedYear}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* TOP-RIGHT MODAL: Base Salary Setup */}
      {isManagement && salarySetupOpen && (
        <div className="fixed inset-0 z-[75] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[88vh] overflow-y-auto p-4 sm:p-6 relative">
            <button
              type="button"
              onClick={() => setSalarySetupOpen(false)}
              className="absolute top-4 right-4 p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
            >
              <X size={18} />
            </button>

            <div className="flex items-center gap-2.5 pb-4 mb-4 border-b border-slate-100 pr-10">
              <div className="bg-[#084e8d]/10 p-2 rounded-lg text-[#084e8d]">
                <Wallet size={20} />
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-slate-800">
                  Base Salary Setup ({selectedMonth} {selectedYear})
                </h3>
                <p className="text-xs text-slate-500">
                  Per-day deduction is calculated as Base Salary ÷ 30. Only active employees are listed.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider">
                      Employee
                    </th>
                    <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider">
                      Base Salary (₹ / Month)
                    </th>
                    <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider">
                      Per Day (÷30) &amp; Net
                    </th>
                    <th className="px-4 py-3 text-right text-[11px] font-bold uppercase tracking-wider">
                      Save
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {payrolls.map((item) => {
                    const uid = item.employee?._id || item.employee;
                    const draftVal = Number(salaryDrafts[uid] ?? item.baseSalary ?? 25000);
                    return (
                      <tr key={`modal-sal-${item._id}`} className="hover:bg-slate-50/60">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-bold text-slate-800 text-xs sm:text-sm">
                            {item.employee?.name || 'Employee'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {item.employee?.role} • {item.employeeId}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <input
                            type="number"
                            min="0"
                            value={salaryDrafts[uid] ?? item.baseSalary ?? 25000}
                            onChange={(e) =>
                              setSalaryDrafts((prev) => ({ ...prev, [uid]: e.target.value }))
                            }
                            className="w-36 px-3 py-1.5 border border-slate-300 rounded-lg text-xs sm:text-sm font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#084e8d]/30"
                          />
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-xs">
                          <div className="font-bold text-slate-700">
                            {formatINR(Math.round(draftVal / 30))} / day
                          </div>
                          <div className="font-extrabold text-[#084e8d]">
                            Net: {formatINR(item.netPayable)}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-right">
                          <button
                            type="button"
                            disabled={savingSalaryUserId === uid}
                            onClick={() => handleSaveEmployeeBaseSalary(uid)}
                            className="px-3.5 py-1.5 bg-[#084e8d] hover:bg-[#063a6b] text-white text-xs font-bold rounded-lg cursor-pointer disabled:opacity-60"
                          >
                            {savingSalaryUserId === uid ? 'Saving...' : 'Save'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* EMPLOYEE ATTENDANCE SHEET & SALARY BREAKDOWN WINDOW */}
      {attendanceModalRecord && (
        <div className="fixed inset-0 z-[72] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] overflow-y-auto p-4 sm:p-6 relative my-auto">
            <button
              type="button"
              onClick={() => setAttendanceModalRecord(null)}
              className="absolute top-4 right-4 p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
            >
              <X size={18} />
            </button>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 pr-10">
              <div>
                <h3 className="text-lg sm:text-xl font-extrabold text-[#084e8d] flex items-center gap-2">
                  <CalendarDays size={20} />
                  {attendanceModalRecord.employee?.name || userInfo?.name} — {attendanceModalRecord.month}{' '}
                  {attendanceModalRecord.year} Attendance Sheet
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  ID: {attendanceModalRecord.employeeId} • Rate:{' '}
                  {formatINR(Math.round(Number(attendanceModalRecord.baseSalary || 0) / 30))}/day (Base ÷ 30)
                  • Net:{' '}
                  <strong className="text-[#084e8d]">
                    {formatINR(attendanceModalRecord.netPayable)}
                  </strong>
                </p>
              </div>

              {isManagement && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadEmployeePayrollCSV(attendanceModalRecord)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    <Download size={14} /> Download .CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDirectApproveSalary(attendanceModalRecord)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    <CheckCircle2 size={14} /> Approve & Download CSV
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-4">
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="text-[11px] font-bold text-emerald-700 uppercase">8h+ (8.5h+) Days</div>
                <div className="text-xl font-extrabold text-emerald-800 mt-0.5">
                  {attendanceModalRecord.presentDays} Days
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-100 border border-slate-200">
                <div className="text-[11px] font-bold text-slate-700 uppercase">Normal / Flex Days</div>
                <div className="text-xl font-extrabold text-slate-800 mt-0.5">
                  {attendanceModalRecord.normalShiftDays ?? 0} Days
                </div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <div className="text-[11px] font-bold text-amber-700 uppercase">Half Days (4–4.5h)</div>
                <div className="text-xl font-extrabold text-amber-800 mt-0.5">
                  {attendanceModalRecord.halfDaysCount ?? 0} Days
                </div>
              </div>
              <div className="p-3 rounded-xl bg-red-50 border border-red-200">
                <div className="text-[11px] font-bold text-red-700 uppercase">
                  LWP Cut ({attendanceModalRecord.lwpDays}d)
                </div>
                <div className="text-xl font-extrabold text-red-800 mt-0.5">
                  - {formatINR(attendanceModalRecord.lwpDeduction)}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-xs sm:text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="px-4 py-3 text-left text-[11px] font-bold uppercase">Date</th>
                    <th className="px-4 py-3 text-left text-[11px] font-bold uppercase">Clock In</th>
                    <th className="px-4 py-3 text-left text-[11px] font-bold uppercase">Clock Out</th>
                    <th className="px-4 py-3 text-left text-[11px] font-bold uppercase">Worked Time</th>
                    <th className="px-4 py-3 text-right text-[11px] font-bold uppercase">Shift / Deduction</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {(attendanceModalRecord.dailyLogs || []).length > 0 ? (
                    attendanceModalRecord.dailyLogs.map((log, i) => {
                      const bucket = getBucketCategory(log);
                      const isFull = bucket === 'full';
                      const isNormal = bucket === 'normal';
                      const isHalf = bucket === 'half';
                      return (
                        <tr
                          key={log._id || i}
                          className={
                            isFull
                              ? 'bg-emerald-50/50'
                              : isNormal
                              ? 'bg-white'
                              : isHalf
                              ? 'bg-amber-50/60'
                              : 'bg-red-50/60'
                          }
                        >
                          <td className="px-4 py-2.5 font-bold text-slate-800 whitespace-nowrap">
                            {log.date}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap">
                            {log.clockInTime}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap">
                            {log.clockOutTime}
                          </td>
                          <td className="px-4 py-2.5 font-bold text-slate-800 whitespace-nowrap">
                            {log.workedFormatted}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            {isFull ? (
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 uppercase">
                                8h+ (8.5h+ Qualified)
                              </span>
                            ) : isNormal ? (
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 uppercase">
                                {log.status} (No Auto Half-Day)
                              </span>
                            ) : isHalf ? (
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 uppercase">
                                Half Day • 0.5d Cut
                              </span>
                            ) : (
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-red-100 text-red-700 uppercase">
                                Absent • 1d Cut
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan="5" className="px-4 py-8 text-center text-xs text-slate-500">
                        No attendance entries recorded for {attendanceModalRecord.month}{' '}
                        {attendanceModalRecord.year}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Per-Day Adjustment + Incentives + Two-Way Late/Early Dialogue Drawer */}
      {activeRecord && (
        <div className="fixed inset-0 z-[74] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] overflow-y-auto p-4 sm:p-6 relative my-auto">
            <button
              type="button"
              onClick={() => setActiveRecord(null)}
              className="absolute top-4 right-4 p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
            >
              <X size={18} />
            </button>

            <div className="pb-4 border-b border-slate-100 pr-10">
              <h3 className="text-lg sm:text-xl font-extrabold text-[#084e8d]">
                {activeRecord.employee?.name || userInfo?.name} — {activeRecord.month} {activeRecord.year}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Employee ID: {activeRecord.employeeId} • Base: {formatINR(activeRecord.baseSalary)} (
                {formatINR(Math.round(Number(activeRecord.baseSalary || 0) / 30))}/day) • Net Payable:{' '}
                <strong className="text-[#084e8d]">{formatINR(activeRecord.netPayable)}</strong>
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-5">
              {/* Left Column: Incentives + Per-Day Adjustment Form & List */}
              <div className="space-y-5">
                {isManagement && (
                  <form
                    onSubmit={handleSaveMeta}
                    className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
                  >
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#084e8d] flex items-center gap-1.5">
                      <IndianRupee size={14} /> Incentives & Payroll Status
                    </h4>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Incentives (₹)
                        </label>
                        <input
                          type="number"
                          value={incentivesInput}
                          onChange={(e) => setIncentivesInput(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-bold text-emerald-700"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Payroll Status
                        </label>
                        <select
                          value={statusInput}
                          onChange={(e) => setStatusInput(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-bold"
                        >
                          <option value="Draft">Draft</option>
                          <option value="Pending Review">Pending Review</option>
                          <option value="Approved">Approved</option>
                          <option value="Paid">Paid</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Incentive Note
                      </label>
                      <input
                        type="text"
                        value={incentiveNoteInput}
                        onChange={(e) => setIncentiveNoteInput(e.target.value)}
                        placeholder="Target bonus / performance reason"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={saving}
                      className="w-full py-2 bg-[#084e8d] hover:bg-[#063a6b] text-white text-xs font-bold rounded-lg cursor-pointer"
                    >
                      {saving ? 'Saving...' : 'Save Incentives & Status'}
                    </button>
                  </form>
                )}

                {/* Per-Day Adjustment Form */}
                <form
                  onSubmit={handleAddDayAdjustment}
                  className="p-4 rounded-xl bg-blue-50/40 border border-blue-100 space-y-3"
                >
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#084e8d] flex items-center gap-1.5">
                    <Clock size={14} /> Per-Day Adjustment ("Why to Adjust")
                  </h4>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Day / Date
                      </label>
                      <input
                        type="text"
                        required
                        value={adjDate}
                        onChange={(e) => setAdjDate(e.target.value)}
                        placeholder="e.g., 14 Dec 2026"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Worked Hours (8.5h for 8h+)
                      </label>
                      <input
                        type="number"
                        step="0.25"
                        value={adjWorkedHours}
                        onChange={(e) => setAdjWorkedHours(e.target.value)}
                        placeholder="e.g., 7.5 or 9.0"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Adjustment Type
                      </label>
                      <select
                        value={adjType}
                        onChange={(e) => setAdjType(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-semibold"
                      >
                        <option value="Extra Hours Offset">Extra Hours Offset</option>
                        <option value="Founder Waiver">Founder Waiver</option>
                        <option value="Full Day Credit">Full Day Credit</option>
                        <option value="LWP Deduction">LWP Deduction</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Amount Adjustment (₹)
                      </label>
                      <input
                        type="number"
                        value={adjAmount}
                        onChange={(e) => setAdjAmount(e.target.value)}
                        placeholder="+833 or -833"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Why to Adjust (Reason / Extra Hours / Founder Discussion)
                    </label>
                    <textarea
                      rows="2"
                      required
                      value={adjReason}
                      onChange={(e) => setAdjReason(e.target.value)}
                      placeholder="Explain why this day should be adjusted..."
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs resize-none"
                    ></textarea>
                  </div>
                  <button
                    type="submit"
                    disabled={saving}
                    className="w-full py-2 bg-[#084e8d] hover:bg-[#063a6b] text-white text-xs font-bold rounded-lg cursor-pointer"
                  >
                    {isManagement ? 'Add Day Adjustment' : 'Submit Adjustment Request'}
                  </button>
                </form>

                {/* Existing Day Adjustments & Per-Day Late/Early Notes */}
                <div className="space-y-2.5">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                    Day Notes &amp; Adjustments ({activeRecord.dayAdjustments?.length || 0})
                  </h4>
                  {(activeRecord.dayAdjustments || []).length > 0 ? (
                    activeRecord.dayAdjustments.map((adj) => (
                      <div
                        key={adj._id}
                        className="p-3 rounded-xl border border-slate-200 bg-white text-xs space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-800">
                            {adj.date} • {adj.adjustmentType}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              adj.status === 'Approved'
                                ? 'bg-green-100 text-green-800'
                                : adj.status === 'Rejected'
                                ? 'bg-red-100 text-red-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {adj.status}
                          </span>
                        </div>
                        <p className="text-slate-600">
                          Hours: <strong>{adj.workedHours}h</strong> • Amount:{' '}
                          <strong>
                            {adj.amountAdjustment >= 0 ? '+' : ''}
                            {formatINR(adj.amountAdjustment)}
                          </strong>
                        </p>
                        <p className="text-slate-700 italic">"{adj.reason}"</p>

                        {isManagement && adj.status === 'Pending' && (
                          <div className="pt-1 space-y-2 border-t border-slate-100">
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="number"
                                value={reviewAmounts[adj._id] ?? adj.amountAdjustment}
                                onChange={(e) =>
                                  setReviewAmounts((prev) => ({
                                    ...prev,
                                    [adj._id]: e.target.value,
                                  }))
                                }
                                placeholder="Final ₹ adj"
                                className="px-2.5 py-1 border border-slate-300 rounded-lg text-[11px]"
                              />
                              <input
                                type="text"
                                value={reviewNotes[adj._id] || ''}
                                onChange={(e) =>
                                  setReviewNotes((prev) => ({ ...prev, [adj._id]: e.target.value }))
                                }
                                placeholder="Founder note..."
                                className="px-2.5 py-1 border border-slate-300 rounded-lg text-[11px]"
                              />
                            </div>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => handleReviewAdjustment(adj._id, 'Approved')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg font-bold text-[11px] hover:bg-emerald-600 hover:text-white cursor-pointer"
                              >
                                <CheckCircle2 size={12} /> Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReviewAdjustment(adj._id, 'Rejected')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-50 text-red-700 border border-red-200 rounded-lg font-bold text-[11px] hover:bg-red-600 hover:text-white cursor-pointer"
                              >
                                <XCircle size={12} /> Reject
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-slate-400">No per-day notes or adjustments logged yet.</p>
                  )}
                </div>
              </div>

              {/* Right Column: Two-Way Per-Day Late / Early Leave Dialogue Box */}
              <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/60 p-4 h-full min-h-[380px]">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#084e8d] flex items-center gap-1.5 mb-3 pb-2 border-b border-slate-200">
                  <MessageSquare size={14} /> Per-Day Late / Early Leave Dialogue
                </h4>

                <div className="flex-1 space-y-2.5 overflow-y-auto max-h-72 pr-1 mb-3">
                  {(activeRecord.threadMessages || []).length > 0 ? (
                    activeRecord.threadMessages.map((msg, idx) => {
                      const isSelf = msg.sender?.toString() === userInfo?._id;
                      return (
                        <div
                          key={msg._id || idx}
                          className={`p-3 rounded-xl text-xs max-w-[88%] ${
                            isSelf
                              ? 'ml-auto bg-[#084e8d] text-white'
                              : 'mr-auto bg-white border border-slate-200 text-slate-800'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3 mb-1">
                            <span className="font-bold text-[11px]">
                              {msg.senderName} ({msg.senderRole})
                            </span>
                          </div>
                          <p className="leading-relaxed">{msg.text}</p>
                        </div>
                      );
                    })
                  ) : (
                    <div className="text-center text-xs text-slate-400 py-10">
                      Late aane ya jaldi jaane par kisi bhi din ka reason yahan likhein—Founder ko us din ka note dikh jayega.
                    </div>
                  )}
                </div>

                <form onSubmit={handleSendMessage} className="space-y-2 pt-2 border-t border-slate-200">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={perDayNoteDate}
                      onChange={(e) => setPerDayNoteDate(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-[11px] font-semibold text-slate-700"
                    >
                      <option value="">Select Day (Late / Early Note)</option>
                      {(activeRecord.dailyLogs || []).map((lg) => (
                        <option key={lg._id || lg.date} value={lg.date}>
                          {lg.date} ({lg.clockInTime} - {lg.clockOutTime})
                        </option>
                      ))}
                    </select>

                    {(activeRecord.dayAdjustments || []).length > 0 && (
                      <select
                        value={selectedAdjIdForMsg}
                        onChange={(e) => setSelectedAdjIdForMsg(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-[11px] text-slate-700"
                      >
                        <option value="">General Day Thread</option>
                        {activeRecord.dayAdjustments.map((a) => (
                          <option key={a._id} value={a._id}>
                            Adj: {a.date} ({a.status})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={chatText}
                      onChange={(e) => setChatText(e.target.value)}
                      placeholder="Late aane ya jaldi jaane ka reason likhein..."
                      className="flex-1 px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs outline-none focus:ring-2 focus:ring-[#084e8d]/30"
                    />
                    <button
                      type="submit"
                      disabled={saving}
                      className="px-3.5 py-2 bg-[#084e8d] hover:bg-[#063a6b] text-white rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Send size={14} /> Send
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}