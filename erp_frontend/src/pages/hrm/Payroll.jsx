import { useState, useEffect } from 'react';
import {
  Calculator,
  SlidersHorizontal,
  CheckCircle2,
  XCircle,
  Trash2,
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

const formatDatePickerToLabel = (isoDate) => {
  if (!isoDate) return '';
  const parts = isoDate.split('-'); // YYYY-MM-DD
  if (parts.length !== 3) return isoDate;
  const year = Number(parts[0]);
  const monthIdx = Number(parts[1]) - 1;
  const day = String(Number(parts[2])).padStart(2, '0');
  const monthLabel = ALL_MONTHS[monthIdx] || parts[1];
  return `${day} ${monthLabel} ${year}`;
};

const getBucketCategory = (log) => {
  const st = (log.status || '').toLowerCase();
  if (st.includes('paid leave')) return 'paid_leave';
  if (st === 'absent') return 'absent';
  const hrs = Number(log.workedHours || 0);
  if (st.includes('half') || (hrs >= 3.75 && hrs <= 4.75)) return 'half';
  if (hrs >= 8.5) return 'eight_plus';
  if (hrs > 0 && hrs < 8.0) return 'less_than_8';
  if (log.bucket && log.bucket !== 'short') return log.bucket;
  return 'normal';
};

const getCacheKey = (month, year) => `payroll_cache_${month}_${year}`;

const readCachedPayrolls = (month, year) => {
  try {
    const raw = sessionStorage.getItem(getCacheKey(month, year));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const writeCachedPayrolls = (month, year, list) => {
  try {
    sessionStorage.setItem(getCacheKey(month, year), JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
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

  const initialCached = readCachedPayrolls(initialMonth, initialYear);
  const [payrolls, setPayrolls] = useState(initialCached || []);
  const [salaryDrafts, setSalaryDrafts] = useState(() => {
    const map = {};
    (initialCached || []).forEach((item) => {
      const uid = item.employee?._id || item.employee;
      if (uid) map[uid] = item.baseSalary ?? 25000;
    });
    return map;
  });
  const [savingSalaryUserId, setSavingSalaryUserId] = useState(null);

  const [loading, setLoading] = useState(!initialCached);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState(null);

  const [salarySetupOpen, setSalarySetupOpen] = useState(false);
  const [attendanceModalRecord, setAttendanceModalRecord] = useState(null);
  const [openActionMenuId, setOpenActionMenuId] = useState(null);
  const [activeRecord, setActiveRecord] = useState(null);

  // Founder Incentive Form (Amount + Reason + Save)
  const [incentivesInput, setIncentivesInput] = useState('');
  const [incentiveNoteInput, setIncentiveNoteInput] = useState('');

  // Founder Adjustment Form (Adjust / Deduct + Date + Amount + Reason + Save)
  const [founderAdjMode, setFounderAdjMode] = useState('Adjust');
  const [founderAdjDate, setFounderAdjDate] = useState('');
  const [founderAdjAmount, setFounderAdjAmount] = useState('');
  const [founderAdjReason, setFounderAdjReason] = useState('');

  // Employee Date Adjustment Form (Date + Calendar + Why to Adjust)
  const [adjDate, setAdjDate] = useState('');
  const [adjReason, setAdjReason] = useState('');

  // Reply inputs per adjustment id
  const [reviewNotes, setReviewNotes] = useState({});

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

  const applyPayrollList = (list, preserveId, preserveAttId) => {
    setPayrolls(list);
    writeCachedPayrolls(selectedMonth, selectedYear, list);

    const nextDrafts = {};
    list.forEach((item) => {
      const uid = item.employee?._id || item.employee;
      if (uid) nextDrafts[uid] = item.baseSalary ?? 25000;
    });
    setSalaryDrafts(nextDrafts);

    if (preserveId) {
      const found = list.find((item) => item._id === preserveId);
      if (found) {
        setActiveRecord(found);
        setIncentivesInput(found.incentives ?? '');
        setIncentiveNoteInput(found.incentiveNote || '');
      }
    }
    if (preserveAttId) {
      const foundAtt = list.find((item) => item._id === preserveAttId);
      if (foundAtt) setAttendanceModalRecord(foundAtt);
    }
  };

  const fetchPayrolls = async (preserveId = null, preserveAttId = null) => {
    const cached = readCachedPayrolls(selectedMonth, selectedYear);
    if (cached && cached.length > 0) {
      applyPayrollList(cached, preserveId, preserveAttId);
      setLoading(false);
    } else {
      setLoading(true);
    }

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
        applyPayrollList(list, preserveId, preserveAttId);
      } else {
        const err = await res.json();
        showBanner('error', err.message || 'Failed to load payroll records.');
      }
    } catch (error) {
      console.error('Payroll fetch error:', error);
      if (!cached) {
        showBanner('error', 'Network error while syncing payroll.');
      }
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
      [empName, record.employeeId, empRole, record.month, record.year, record.status || 'Approved']
        .map(escapeCSV)
        .join(',')
    );
    lines.push('');

    lines.push(['SALARY BREAKDOWN (PER DAY = BASE / 30)'].map(escapeCSV).join(','));
    lines.push(
      [
        'Base Salary (INR)',
        'Per Day Rate (Base/30)',
        '8.5h+ Days',
        'Normal Days',
        'Half Days (Orange)',
        'Absent Days (Red)',
        'Paid Leave (Indigo)',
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
        record.absentCount ?? 0,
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
            lg.dayCut ? `${lg.dayCut} Day Cut` : '0',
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
      lines.push(['ADJUSTMENTS & NOTES'].map(escapeCSV).join(','));
      lines.push(
        ['Date', 'Type', 'Amount (INR)', 'Reason', 'Reply', 'Status']
          .map(escapeCSV)
          .join(',')
      );
      record.dayAdjustments.forEach((adj) => {
        lines.push(
          [
            adj.date,
            adj.adjustmentType,
            adj.amountAdjustment,
            adj.reason,
            adj.adminNote || '',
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
    setIncentivesInput(record.incentives ?? '');
    setIncentiveNoteInput(record.incentiveNote || '');
    setFounderAdjMode('Adjust');
    setFounderAdjDate('');
    setFounderAdjAmount('');
    setFounderAdjReason('');
    setAdjDate('');
    setAdjReason('');
  };

  const handleSaveIncentive = async (e) => {
    e.preventDefault();
    if (!activeRecord) return;
    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch(`${API_BASE}/api/payroll/${activeRecord._id}/manage`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          incentives: Number(incentivesInput || 0),
          incentiveNote: incentiveNoteInput,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        showBanner('success', 'Incentive saved.');
        await fetchPayrolls(activeRecord._id, attendanceModalRecord?._id || null);
      } else {
        showBanner('error', data.message || 'Failed to save incentive.');
      }
    } catch (err) {
      console.error('Incentive update error:', err);
      showBanner('error', 'Network error saving incentive.');
    } finally {
      setSaving(false);
    }
  };

  const handleFounderSaveAdjustment = async (e) => {
    e.preventDefault();
    if (!activeRecord) return;
    if (!founderAdjDate.trim() || !founderAdjReason.trim()) {
      showBanner('error', 'Please enter date and reason.');
      return;
    }

    const rawAmt = Number(founderAdjAmount || 0);
    const isDeduct = founderAdjMode === 'Deduct';
    const finalAmount = isDeduct ? -Math.abs(rawAmt) : Math.abs(rawAmt);
    const adjustmentType = isDeduct ? 'LWP Deduction' : 'Full Day Credit';

    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch(`${API_BASE}/api/payroll/${activeRecord._id}/day-adjustment`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          date: founderAdjDate.trim(),
          adjustmentType,
          amountAdjustment: finalAmount,
          reason: founderAdjReason.trim(),
          autoApprove: true,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        showBanner('success', `${founderAdjMode} saved.`);
        setFounderAdjDate('');
        setFounderAdjAmount('');
        setFounderAdjReason('');
        await fetchPayrolls(activeRecord._id, attendanceModalRecord?._id || null);
      } else {
        showBanner('error', data.message || 'Failed to save adjustment.');
      }
    } catch (err) {
      console.error('Founder adjustment error:', err);
      showBanner('error', 'Network error saving adjustment.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddDayAdjustment = async (e) => {
    e.preventDefault();
    if (!activeRecord) return;
    if (!adjDate.trim() || !adjReason.trim()) {
      showBanner('error', 'Please enter date and reason.');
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
          reason: adjReason.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        showBanner('success', 'Adjustment request sent.');
        setAdjDate('');
        setAdjReason('');
        await fetchPayrolls(activeRecord._id, attendanceModalRecord?._id || null);
      } else {
        showBanner('error', data.message || 'Failed to send adjustment request.');
      }
    } catch (err) {
      console.error('Adjustment error:', err);
      showBanner('error', 'Network error sending adjustment request.');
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
        showBanner('success', `Adjustment ${status}.`);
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

  const handleDeleteAdjustment = async (adjId) => {
    if (!activeRecord) return;
    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch(
        `${API_BASE}/api/payroll/${activeRecord._id}/day-adjustment/${adjId}`,
        {
          method: 'DELETE',
          headers: getAuthHeaders(),
        }
      );
      const data = await res.json();
      if (res.ok) {
        showBanner('success', 'Adjustment deleted and salary updated.');
        await fetchPayrolls(activeRecord._id, attendanceModalRecord?._id || null);
      } else {
        showBanner('error', data.message || 'Failed to delete adjustment.');
      }
    } catch (err) {
      console.error('Delete adjustment error:', err);
      showBanner('error', 'Network error deleting adjustment.');
    } finally {
      setSaving(false);
    }
  };

  const availableMonths = getAvailableMonthsForYear(selectedYear);

  return (
    <div className="w-full max-w-full px-3 sm:px-6 lg:px-8 pb-10 sm:pb-12 pt-3 sm:pt-4 relative overflow-x-hidden">
      {/* Header + Top-Right Controls */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center mb-5 sm:mb-6 gap-4">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl lg:text-3xl font-extrabold text-[#084e8d] tracking-tight flex items-center gap-2">
            <Calculator size={24} className="shrink-0 sm:w-[26px] sm:h-[26px]" />
            <span>Automated Payroll Engine</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 leading-relaxed">
            Per-Day = Base ÷ 30 • 8.5h+ / Normal / Half Day (Orange) / Absent (Red) / Paid Leave (Indigo).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 bg-white p-2.5 rounded-2xl border border-slate-200 shadow-xs w-full lg:w-auto justify-between sm:justify-end">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="flex-1 sm:flex-none px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-[#084e8d]/30"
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
            className="flex-1 sm:flex-none px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-[#084e8d]/30"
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
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-[#084e8d] hover:bg-[#063a6b] text-white rounded-xl text-xs sm:text-sm font-bold shadow-xs transition-colors cursor-pointer"
            >
              <Wallet size={15} className="shrink-0" /> Base Salary Setup
            </button>
          )}
        </div>
      </div>

      {banner && (
        <div
          className={`mb-5 sm:mb-6 px-3.5 sm:px-4 py-3 rounded-xl border text-xs sm:text-sm font-semibold flex items-start sm:items-center justify-between gap-3 ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span className="break-words min-w-0">{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs font-bold opacity-70 hover:opacity-100 shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Automated Monthly Payroll Ledger */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-visible w-full max-w-full">
        <div className="overflow-x-auto rounded-2xl">
          <table className="min-w-[820px] w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-[#084e8d] text-white">
              <tr>
                <th className="px-3.5 sm:px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  Employee (Click for Sheet)
                </th>
                <th className="px-3.5 sm:px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  8.5h+ / Normal / Half &amp; Absent
                </th>
                <th className="px-3.5 sm:px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  Base Salary (÷30)
                </th>
                <th className="px-3.5 sm:px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  Incentives
                </th>
                <th className="px-3.5 sm:px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  LWP Cut / Adj
                </th>
                <th className="px-3.5 sm:px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  Net Payout
                </th>
                <th className="px-3.5 sm:px-4 py-3.5 text-right text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {loading && payrolls.length === 0 ? (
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
                      <td className="px-3.5 sm:px-4 py-3.5 sm:py-4 whitespace-nowrap">
                        <div className="flex flex-col">
                          <span className="font-bold text-[#084e8d] underline decoration-[#084e8d]/30 underline-offset-2 text-xs sm:text-sm">
                            {row.employee?.name || userInfo?.name}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {row.employeeId} ({row.employee?.role || userRole})
                          </span>
                        </div>
                      </td>
                      <td className="px-3.5 sm:px-4 py-3.5 sm:py-4 whitespace-nowrap text-xs">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-bold text-emerald-700">
                            8.5h+: {row.presentDays} • Normal: {row.normalShiftDays ?? 0}
                          </span>
                          <span className="font-bold text-orange-600">
                            Half Day: {row.halfDaysCount ?? 0} •{' '}
                            <span className="text-red-600">Absent: {row.absentCount ?? row.underEightHourDays ?? 0}</span>
                          </span>
                          <span className="font-bold text-indigo-700">
                            Paid Leave: {row.approvedPaidLeaves}/1
                          </span>
                        </div>
                      </td>
                      <td className="px-3.5 sm:px-4 py-3.5 sm:py-4 whitespace-nowrap">
                        <div className="flex flex-col">
                          <span className="font-semibold text-slate-800">{formatINR(row.baseSalary)}</span>
                          <span className="text-[11px] text-slate-500">{formatINR(perDay)} / day</span>
                        </div>
                      </td>
                      <td className="px-3.5 sm:px-4 py-3.5 sm:py-4 whitespace-nowrap font-bold text-emerald-600">
                        + {formatINR(row.incentives)}
                      </td>
                      <td className="px-3.5 sm:px-4 py-3.5 sm:py-4 whitespace-nowrap text-xs">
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
                      <td className="px-3.5 sm:px-4 py-3.5 sm:py-4 whitespace-nowrap">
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
                        className="px-3.5 sm:px-4 py-3.5 sm:py-4 whitespace-nowrap text-right relative"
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
                              <div className="absolute right-0 mt-2 w-52 sm:w-56 rounded-xl bg-white shadow-xl border border-slate-200 z-40 py-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleDirectApproveSalary(row)}
                                  className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-emerald-700 hover:bg-emerald-50 flex items-center gap-2 cursor-pointer"
                                >
                                  <CheckCircle2 size={15} className="shrink-0" />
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
                                  <SlidersHorizontal size={15} className="shrink-0" />
                                  <div>
                                    <div>Adjust & Approve</div>
                                    <div className="text-[10px] font-normal text-slate-500">
                                      Incentives & adjustments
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
                            Request Adj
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
        <div className="fixed inset-0 z-[75] bg-black/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-5">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] overflow-y-auto p-3.5 sm:p-6 relative">
            <button
              type="button"
              onClick={() => setSalarySetupOpen(false)}
              className="absolute top-3.5 right-3.5 sm:top-4 sm:right-4 p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
            >
              <X size={18} />
            </button>

            <div className="flex items-start sm:items-center gap-2.5 pb-4 mb-4 border-b border-slate-100 pr-10">
              <div className="bg-[#084e8d]/10 p-2 rounded-lg text-[#084e8d] shrink-0">
                <Wallet size={20} />
              </div>
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-extrabold text-slate-800 break-words">
                  Base Salary Setup ({selectedMonth} {selectedYear})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Per-day deduction is calculated as Base Salary ÷ 30. Only active employees are listed.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-[540px] w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3.5 sm:px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                      Employee
                    </th>
                    <th className="px-3.5 sm:px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                      Base Salary (₹ / Month)
                    </th>
                    <th className="px-3.5 sm:px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                      Per Day (÷30) &amp; Net
                    </th>
                    <th className="px-3.5 sm:px-4 py-3 text-right text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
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
                        <td className="px-3.5 sm:px-4 py-3 whitespace-nowrap">
                          <div className="font-bold text-slate-800 text-xs sm:text-sm">
                            {item.employee?.name || 'Employee'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {item.employee?.role} • {item.employeeId}
                          </div>
                        </td>
                        <td className="px-3.5 sm:px-4 py-3 whitespace-nowrap">
                          <input
                            type="number"
                            min="0"
                            value={salaryDrafts[uid] ?? item.baseSalary ?? 25000}
                            onChange={(e) =>
                              setSalaryDrafts((prev) => ({ ...prev, [uid]: e.target.value }))
                            }
                            className="w-28 sm:w-36 px-3 py-1.5 border border-slate-300 rounded-lg text-xs sm:text-sm font-bold text-slate-800 outline-none focus:ring-2 focus:ring-[#084e8d]/30"
                          />
                        </td>
                        <td className="px-3.5 sm:px-4 py-3 whitespace-nowrap text-xs">
                          <div className="font-bold text-slate-700">
                            {formatINR(Math.round(draftVal / 30))} / day
                          </div>
                          <div className="font-extrabold text-[#084e8d]">
                            Net: {formatINR(item.netPayable)}
                          </div>
                        </td>
                        <td className="px-3.5 sm:px-4 py-3 whitespace-nowrap text-right">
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
        <div className="fixed inset-0 z-[72] bg-black/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-5 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] overflow-y-auto p-3.5 sm:p-6 relative my-auto">
            <button
              type="button"
              onClick={() => setAttendanceModalRecord(null)}
              className="absolute top-3.5 right-3.5 sm:top-4 sm:right-4 p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
            >
              <X size={18} />
            </button>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-slate-100 pr-10">
              <div className="min-w-0">
                <h3 className="text-base sm:text-xl font-extrabold text-[#084e8d] flex items-start sm:items-center gap-2 break-words">
                  <CalendarDays size={20} className="shrink-0 mt-0.5 sm:mt-0" />
                  <span>
                    {attendanceModalRecord.employee?.name || userInfo?.name} — {attendanceModalRecord.month}{' '}
                    {attendanceModalRecord.year} Attendance Sheet
                  </span>
                </h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed break-words">
                  ID: {attendanceModalRecord.employeeId} • Rate:{' '}
                  {formatINR(Math.round(Number(attendanceModalRecord.baseSalary || 0) / 30))}/day (Base ÷ 30)
                  {' '}• Net:{' '}
                  <strong className="text-[#084e8d]">
                    {formatINR(attendanceModalRecord.netPayable)}
                  </strong>
                </p>
              </div>

              {isManagement && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => downloadEmployeePayrollCSV(attendanceModalRecord)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    <Download size={14} className="shrink-0" /> Download .CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDirectApproveSalary(attendanceModalRecord)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    <CheckCircle2 size={14} className="shrink-0" /> Approve & Download CSV
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 my-4">
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="text-[10px] font-bold text-emerald-700 uppercase">8.5h+ Days</div>
                <div className="text-lg font-extrabold text-emerald-800 mt-0.5">
                  {attendanceModalRecord.presentDays}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-100 border border-slate-200">
                <div className="text-[10px] font-bold text-slate-700 uppercase">Normal Days</div>
                <div className="text-lg font-extrabold text-slate-800 mt-0.5">
                  {attendanceModalRecord.normalShiftDays ?? 0}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-orange-50 border border-orange-200">
                <div className="text-[10px] font-bold text-orange-700 uppercase">Half Day</div>
                <div className="text-lg font-extrabold text-orange-800 mt-0.5">
                  {attendanceModalRecord.halfDaysCount ?? 0}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-red-50 border border-red-200">
                <div className="text-[10px] font-bold text-red-700 uppercase">Absent</div>
                <div className="text-lg font-extrabold text-red-800 mt-0.5">
                  {attendanceModalRecord.absentCount ?? attendanceModalRecord.underEightHourDays ?? 0}
                </div>
              </div>
              <div className="col-span-2 sm:col-span-1 p-3 rounded-xl bg-indigo-50 border border-indigo-200">
                <div className="text-[10px] font-bold text-indigo-700 uppercase">Paid Leave</div>
                <div className="text-lg font-extrabold text-indigo-800 mt-0.5">
                  {attendanceModalRecord.approvedPaidLeaves} / 1
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="min-w-[520px] w-full divide-y divide-slate-200 text-xs sm:text-sm">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="px-3.5 sm:px-4 py-3 text-left text-[11px] font-bold uppercase whitespace-nowrap">Date</th>
                    <th className="px-3.5 sm:px-4 py-3 text-left text-[11px] font-bold uppercase whitespace-nowrap">Clock In</th>
                    <th className="px-3.5 sm:px-4 py-3 text-left text-[11px] font-bold uppercase whitespace-nowrap">Clock Out</th>
                    <th className="px-3.5 sm:px-4 py-3 text-left text-[11px] font-bold uppercase whitespace-nowrap">Worked Time</th>
                    <th className="px-3.5 sm:px-4 py-3 text-right text-[11px] font-bold uppercase whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {(attendanceModalRecord.dailyLogs || []).length > 0 ? (
                    attendanceModalRecord.dailyLogs.map((log, i) => {
                      const bucket = getBucketCategory(log);
                      return (
                        <tr
                          key={log._id || i}
                          className={
                            bucket === 'eight_plus'
                              ? 'bg-emerald-50/50'
                              : bucket === 'paid_leave'
                              ? 'bg-indigo-50/50'
                              : bucket === 'half'
                              ? 'bg-orange-50/60'
                              : bucket === 'absent'
                              ? 'bg-red-50/60'
                              : bucket === 'less_than_8'
                              ? 'bg-amber-50/50'
                              : 'bg-white'
                          }
                        >
                          <td className="px-3.5 sm:px-4 py-2.5 font-bold text-slate-800 whitespace-nowrap">
                            {log.date}
                          </td>
                          <td className="px-3.5 sm:px-4 py-2.5 text-slate-700 whitespace-nowrap">
                            {log.clockInTime}
                          </td>
                          <td className="px-3.5 sm:px-4 py-2.5 text-slate-700 whitespace-nowrap">
                            {log.clockOutTime}
                          </td>
                          <td className="px-3.5 sm:px-4 py-2.5 font-bold text-slate-800 whitespace-nowrap">
                            {log.workedFormatted}
                          </td>
                          <td className="px-3.5 sm:px-4 py-2.5 text-right whitespace-nowrap">
                            {bucket === 'eight_plus' ? (
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 uppercase">
                                8.5h+
                              </span>
                            ) : bucket === 'paid_leave' ? (
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 uppercase">
                                Paid Leave
                              </span>
                            ) : bucket === 'half' ? (
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-orange-100 text-orange-800 uppercase">
                                Half Day
                              </span>
                            ) : bucket === 'absent' ? (
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-red-100 text-red-700 uppercase">
                                Absent
                              </span>
                            ) : bucket === 'less_than_8' ? (
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 uppercase">
                                Less than 8 hour
                              </span>
                            ) : (
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 uppercase">
                                Normal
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

      {/* DRAWER / MODAL FOR FOUNDER & EMPLOYEE */}
      {activeRecord && (
        <div className="fixed inset-0 z-[74] bg-black/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-5 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] overflow-y-auto p-3.5 sm:p-6 relative my-auto">
            <button
              type="button"
              onClick={() => setActiveRecord(null)}
              className="absolute top-3.5 right-3.5 sm:top-4 sm:right-4 p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
            >
              <X size={18} />
            </button>

            <div className="pb-4 border-b border-slate-100 pr-10">
              <h3 className="text-base sm:text-xl font-extrabold text-[#084e8d] break-words">
                {activeRecord.employee?.name || userInfo?.name} — {activeRecord.month} {activeRecord.year}
              </h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed break-words">
                Employee ID: {activeRecord.employeeId} • Base: {formatINR(activeRecord.baseSalary)} (
                {formatINR(Math.round(Number(activeRecord.baseSalary || 0) / 30))}/day) • Net Payable:{' '}
                <strong className="text-[#084e8d]">{formatINR(activeRecord.netPayable)}</strong>
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 mt-5">
              {/* Left Column: Incentive + Adjustment (Founder) OR Request Adjustment (Employee) */}
              <div className="space-y-4 sm:space-y-5 min-w-0">
                {isManagement ? (
                  <>
                    {/* Incentive Box */}
                    <form
                      onSubmit={handleSaveIncentive}
                      className="p-3.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
                    >
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#084e8d] flex items-center gap-1.5">
                        <IndianRupee size={14} className="shrink-0" /> Incentive
                      </h4>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Amount (₹)
                        </label>
                        <input
                          type="number"
                          value={incentivesInput}
                          onChange={(e) => setIncentivesInput(e.target.value)}
                          placeholder="0"
                          className="w-full min-w-0 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-bold text-emerald-700"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Reason
                        </label>
                        <input
                          type="text"
                          value={incentiveNoteInput}
                          onChange={(e) => setIncentiveNoteInput(e.target.value)}
                          placeholder="Reason for incentive"
                          className="w-full min-w-0 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={saving}
                        className="w-full py-2 bg-[#084e8d] hover:bg-[#063a6b] text-white text-xs font-bold rounded-lg cursor-pointer"
                      >
                        {saving ? 'Saving...' : 'Save'}
                      </button>
                    </form>

                    {/* Adjustment Box (Adjust / Deduct) */}
                    <form
                      onSubmit={handleFounderSaveAdjustment}
                      className="p-3.5 sm:p-4 rounded-xl bg-blue-50/40 border border-blue-100 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#084e8d]">
                          Adjustment
                        </h4>
                        <select
                          value={founderAdjMode}
                          onChange={(e) => setFounderAdjMode(e.target.value)}
                          className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-[11px] font-bold text-slate-700"
                        >
                          <option value="Adjust">Adjust</option>
                          <option value="Deduct">Deduct</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Date
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            required
                            value={founderAdjDate}
                            onChange={(e) => setFounderAdjDate(e.target.value)}
                            placeholder="e.g., 14 Dec 2026"
                            className="w-full sm:flex-1 min-w-0 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                          />
                          <input
                            type="date"
                            aria-label="Pick date"
                            onChange={(e) => setFounderAdjDate(formatDatePickerToLabel(e.target.value))}
                            className="w-full sm:w-auto min-w-0 max-w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg text-xs text-slate-700 cursor-pointer"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Amount (₹)
                        </label>
                        <input
                          type="number"
                          value={founderAdjAmount}
                          onChange={(e) => setFounderAdjAmount(e.target.value)}
                          placeholder="0"
                          className="w-full min-w-0 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-800"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Reason
                        </label>
                        <input
                          type="text"
                          required
                          value={founderAdjReason}
                          onChange={(e) => setFounderAdjReason(e.target.value)}
                          placeholder="Reason..."
                          className="w-full min-w-0 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={saving}
                        className="w-full py-2 bg-[#084e8d] hover:bg-[#063a6b] text-white text-xs font-bold rounded-lg cursor-pointer"
                      >
                        {saving ? 'Saving...' : 'Save'}
                      </button>
                    </form>
                  </>
                ) : (
                  /* Employee Adjustment Request */
                  <form
                    onSubmit={handleAddDayAdjustment}
                    className="p-3.5 sm:p-4 rounded-xl bg-blue-50/40 border border-blue-100 space-y-3"
                  >
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#084e8d] flex items-center gap-1.5">
                      <Clock size={14} className="shrink-0" /> Adjustment Request
                    </h4>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Date
                      </label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          required
                          value={adjDate}
                          onChange={(e) => setAdjDate(e.target.value)}
                          placeholder="e.g., 14 Dec 2026"
                          className="w-full sm:flex-1 min-w-0 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                        />
                        <input
                          type="date"
                          aria-label="Pick date from calendar"
                          onChange={(e) => setAdjDate(formatDatePickerToLabel(e.target.value))}
                          className="w-full sm:w-auto min-w-0 max-w-full px-2.5 py-2 bg-white border border-slate-300 rounded-lg text-xs text-slate-700 cursor-pointer"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Reason
                      </label>
                      <textarea
                        rows="3"
                        required
                        value={adjReason}
                        onChange={(e) => setAdjReason(e.target.value)}
                        placeholder="Why to adjust..."
                        className="w-full min-w-0 px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs resize-none"
                      ></textarea>
                    </div>
                    <button
                      type="submit"
                      disabled={saving}
                      className="w-full py-2 bg-[#084e8d] hover:bg-[#063a6b] text-white text-xs font-bold rounded-lg cursor-pointer"
                    >
                      {saving ? 'Sending...' : 'Send Adjustment Request'}
                    </button>
                  </form>
                )}
              </div>

              {/* Right Column: Adjustment Requests, Founder Reply, Approve/Reject & Delete */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 sm:p-4 h-fit lg:max-h-[520px] lg:overflow-y-auto min-w-0">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#084e8d] pb-2 border-b border-slate-200">
                  Adjustment Requests ({activeRecord.dayAdjustments?.length || 0})
                </h4>

                {(activeRecord.dayAdjustments || []).length > 0 ? (
                  activeRecord.dayAdjustments.map((adj) => {
                    const canDeleteAdj =
                      isManagement && (adj.status === 'Approved' || adj.status === 'Rejected');

                    return (
                      <div
                        key={adj._id}
                        className="p-3 rounded-xl border border-slate-200 bg-white text-xs space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-800 break-words">
                            {adj.date} • {adj.adjustmentType}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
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
                            {canDeleteAdj && (
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => handleDeleteAdjustment(adj._id)}
                                title="Delete"
                                className="p-1 text-red-600 hover:text-white hover:bg-red-600 border border-red-200 rounded-md transition-colors cursor-pointer"
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </div>
                        </div>

                        {Number(adj.amountAdjustment || 0) !== 0 && (
                          <div
                            className={`font-bold ${
                              Number(adj.amountAdjustment) < 0 ? 'text-red-600' : 'text-emerald-700'
                            }`}
                          >
                            Amount: {adj.amountAdjustment >= 0 ? '+' : ''}
                            {formatINR(adj.amountAdjustment)}
                          </div>
                        )}

                        <p className="text-slate-700 italic break-words">"{adj.reason}"</p>

                        {adj.adminNote && (
                          <p className="text-[11px] font-semibold text-[#084e8d] bg-blue-50 px-2.5 py-1.5 rounded-lg break-words">
                            Reply: {adj.adminNote}
                          </p>
                        )}

                        {isManagement && adj.status === 'Pending' && (
                          <div className="pt-2 space-y-2 border-t border-slate-100">
                            <input
                              type="text"
                              value={reviewNotes[adj._id] || ''}
                              onChange={(e) =>
                                setReviewNotes((prev) => ({ ...prev, [adj._id]: e.target.value }))
                              }
                              placeholder="Reply"
                              className="w-full min-w-0 px-2.5 py-1.5 border border-slate-300 rounded-lg text-[11px]"
                            />
                            <div className="flex flex-wrap gap-2">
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
                    );
                  })
                ) : (
                  <p className="text-xs text-slate-400 py-8 text-center">
                    No adjustment requests yet.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}