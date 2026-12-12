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
} from 'lucide-react';

const API_BASE = 'https://tra-erp-crm.onrender.com';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];

const formatINR = (num) => `₹${Number(num || 0).toLocaleString('en-IN')}`;

export default function Payroll() {
  const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
  const userRole = userInfo?.role || '';
  const isManagement = ['Super Admin', 'Founder and Director', 'Manager'].includes(userRole);

  const now = new Date();
  const [selectedMonth, setSelectedMonth] = useState(MONTHS[now.getMonth()]);
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());

  const [payrolls, setPayrolls] = useState([]);
  const [salaryDrafts, setSalaryDrafts] = useState({}); // { [userId]: number | string }
  const [savingSalaryUserId, setSavingSalaryUserId] = useState(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState(null);

  // Selected Payroll Drawer / Modal for Per-Day Adjustment & Two-Way Messages
  const [activeRecord, setActiveRecord] = useState(null);

  // Management Meta Form (Incentives / Status)
  const [incentivesInput, setIncentivesInput] = useState('');
  const [incentiveNoteInput, setIncentiveNoteInput] = useState('');
  const [statusInput, setStatusInput] = useState('Draft');

  // Per-Day Adjustment Form ("why to adjust")
  const [adjDate, setAdjDate] = useState('');
  const [adjWorkedHours, setAdjWorkedHours] = useState('');
  const [adjType, setAdjType] = useState('Extra Hours Offset');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');

  // Inline review inputs per adjustment id
  const [reviewNotes, setReviewNotes] = useState({});
  const [reviewAmounts, setReviewAmounts] = useState({});

  // Two-Way Message Input
  const [chatText, setChatText] = useState('');
  const [selectedAdjIdForMsg, setSelectedAdjIdForMsg] = useState('');

  const getAuthHeaders = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${userInfo?.token}`,
  });

  const showBanner = (type, text) => {
    setBanner({ type, text });
  };

  const syncActiveRecord = (list, targetId) => {
    if (!targetId) return;
    const found = list.find((item) => item._id === targetId);
    if (found) {
      setActiveRecord(found);
      setIncentivesInput(found.incentives ?? 0);
      setIncentiveNoteInput(found.incentiveNote || '');
      setStatusInput(found.status || 'Draft');
    }
  };

  const fetchPayrolls = async (preserveId = null) => {
    setLoading(true);
    try {
      const res = await fetch(
        `${API_BASE}/api/payroll?month=${encodeURIComponent(selectedMonth)}&year=${selectedYear}`,
        { headers: getAuthHeaders() }
      );
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : [];
        setPayrolls(list);

        const nextDrafts = {};
        list.forEach((item) => {
          const uid = item.employee?._id || item.employee;
          if (uid) nextDrafts[uid] = item.baseSalary ?? 25000;
        });
        setSalaryDrafts(nextDrafts);

        if (preserveId) {
          syncActiveRecord(list, preserveId);
        }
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
      fetchPayrolls(activeRecord?._id || null);
    }
  }, [selectedMonth, selectedYear, userInfo?.token]);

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
        await fetchPayrolls(activeRecord?._id || null);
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
    setActiveRecord(record);
    setIncentivesInput(record.incentives ?? 0);
    setIncentiveNoteInput(record.incentiveNote || '');
    setStatusInput(record.status || 'Draft');
    setAdjDate('');
    setAdjWorkedHours('');
    setAdjAmount('');
    setAdjReason('');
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
        await fetchPayrolls(activeRecord._id);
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
          requiredHours: 8,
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
        await fetchPayrolls(activeRecord._id);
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
        await fetchPayrolls(activeRecord._id);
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
        }),
      });
      if (res.ok) {
        setChatText('');
        await fetchPayrolls(activeRecord._id);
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

  return (
    <div className="w-full px-4 sm:px-6 lg:px-8 pb-12 pt-4 relative overflow-x-hidden">
      {/* Header + Month/Year Filter */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#084e8d] tracking-tight flex items-center gap-2">
            <Calculator size={26} /> Automated Payroll Engine
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            {isManagement
              ? `Founder / Admin / Manager workspace: Set employee salaries and auto-calculate ${selectedMonth} ${selectedYear} payroll.`
              : `Month-wise salary statement for ${selectedMonth} ${selectedYear} synced with attendance, leaves & adjustments.`}
          </p>
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-[#084e8d]/30"
          >
            {MONTHS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-xs sm:text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-[#084e8d]/30"
          >
            {[2025, 2026, 2027].map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>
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

      {/* Founder / Admin Base Salary Setup Dashboard */}
      {isManagement && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 sm:p-6 mb-7">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 mb-4 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="bg-[#084e8d]/10 p-2 rounded-lg text-[#084e8d]">
                <Wallet size={20} />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-800">
                  Employee Base Salary Setup ({selectedMonth} {selectedYear})
                </h3>
                <p className="text-xs text-slate-500">
                  Enter base salary next to each employee; {selectedMonth} {selectedYear} payout recalculates automatically from attendance & leaves.
                </p>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                    Employee
                  </th>
                  <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                    Role & ID
                  </th>
                  <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                    Base Salary (₹ / Month)
                  </th>
                  <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                    Auto {selectedMonth} Net Payout
                  </th>
                  <th className="px-4 py-3 text-right text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                    Save Salary
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {payrolls.map((item) => {
                  const uid = item.employee?._id || item.employee;
                  return (
                    <tr key={`sal-${item._id}`} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 whitespace-nowrap font-bold text-slate-800 text-xs sm:text-sm">
                        {item.employee?.name || 'Employee'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-500">
                        {item.employee?.role} • {item.employeeId}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <input
                          type="number"
                          min="0"
                          value={salaryDrafts[uid] ?? item.baseSalary ?? 25000}
                          onChange={(e) =>
                            setSalaryDrafts((prev) => ({ ...prev, [uid]: e.target.value }))
                          }
                          className="w-36 sm:w-44 px-3 py-1.5 border border-slate-300 rounded-lg text-xs sm:text-sm font-bold text-slate-800 focus:ring-2 focus:ring-[#084e8d]/30 outline-none"
                        />
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-extrabold text-[#084e8d] text-xs sm:text-sm">
                        {formatINR(item.netPayable)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-right">
                        <button
                          type="button"
                          disabled={savingSalaryUserId === uid}
                          onClick={() => handleSaveEmployeeBaseSalary(uid)}
                          className="px-3.5 py-1.5 bg-[#084e8d] hover:bg-[#063a6b] text-white text-xs font-bold rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                        >
                          {savingSalaryUserId === uid ? 'Saving...' : 'Save & Recalculate'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Automated Monthly Payroll Ledger */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-[#084e8d] text-white">
              <tr>
                <th className="px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  Employee
                </th>
                <th className="px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  8h+ Days / &lt;8h / Leave
                </th>
                <th className="px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  Base Salary
                </th>
                <th className="px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  Incentives
                </th>
                <th className="px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  LWP / Adj
                </th>
                <th className="px-4 py-3.5 text-left text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  Net Payout
                </th>
                <th className="px-4 py-3.5 text-right text-[11px] font-bold uppercase tracking-wider whitespace-nowrap">
                  Adjust & Chat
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
                payrolls.map((row) => (
                  <tr key={row._id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-4 py-4 whitespace-nowrap">
                      <div className="flex flex-col">
                        <span className="font-bold text-slate-800 text-xs sm:text-sm">
                          {row.employee?.name || userInfo?.name}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {row.employeeId} ({row.employee?.role || userRole})
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap text-xs">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-bold text-emerald-700">8h+ Days: {row.presentDays}</span>
                        <span className="text-amber-700 font-medium">&lt;8h Days: {row.underEightHourDays}</span>
                        <span className="text-blue-700 font-medium">Paid Leave: {row.approvedPaidLeaves}/1</span>
                      </div>
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap font-semibold text-slate-800">
                      {formatINR(row.baseSalary)}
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
                        <span className="text-[10px] uppercase font-bold text-slate-500">
                          {row.status}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap text-right">
                      <button
                        type="button"
                        onClick={() => openPayrollDrawer(row)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#084e8d] hover:bg-[#063a6b] text-white text-xs font-bold rounded-xl shadow-sm transition-colors cursor-pointer"
                      >
                        <SlidersHorizontal size={14} />
                        {isManagement ? 'Adjust & Approve' : 'Request Adj / Chat'}
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="7" className="px-6 py-10 text-center text-xs sm:text-sm text-slate-500">
                    No payroll records found for {selectedMonth} {selectedYear}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Per-Day Adjustment + Incentives + Two-Way Message Drawer/Modal */}
      {activeRecord && (
        <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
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
                Employee ID: {activeRecord.employeeId} • Base: {formatINR(activeRecord.baseSalary)} • Net
                Payable: <strong className="text-[#084e8d]">{formatINR(activeRecord.netPayable)}</strong>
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
                        placeholder="e.g., 12 Dec 2026"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Worked Hours (8h req)
                      </label>
                      <input
                        type="number"
                        step="0.25"
                        value={adjWorkedHours}
                        onChange={(e) => setAdjWorkedHours(e.target.value)}
                        placeholder="e.g., 6.5 or 9.5"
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
                        placeholder="+800 or -800"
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

                {/* Existing Day Adjustments List */}
                <div className="space-y-2.5">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                    Day Adjustments ({activeRecord.dayAdjustments?.length || 0})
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
                          Hours: <strong>{adj.workedHours}h</strong> / {adj.requiredHours}h • Amount:{' '}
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
                    <p className="text-xs text-slate-400">No per-day adjustments logged for this month.</p>
                  )}
                </div>
              </div>

              {/* Right Column: Two-Way Message Thread */}
              <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/60 p-4 h-full min-h-[380px]">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#084e8d] flex items-center gap-1.5 mb-3 pb-2 border-b border-slate-200">
                  <MessageSquare size={14} /> Two-Way Adjustment & Salary Discussion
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
                      No messages yet. Share details on leave waivers, extra hours, or day adjustments.
                    </div>
                  )}
                </div>

                <form onSubmit={handleSendMessage} className="space-y-2 pt-2 border-t border-slate-200">
                  {(activeRecord.dayAdjustments || []).length > 0 && (
                    <select
                      value={selectedAdjIdForMsg}
                      onChange={(e) => setSelectedAdjIdForMsg(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-[11px] text-slate-700"
                    >
                      <option value="">General Monthly Payroll Thread</option>
                      {activeRecord.dayAdjustments.map((a) => (
                        <option key={a._id} value={a._id}>
                          Day Adj: {a.date} ({a.status})
                        </option>
                      ))}
                    </select>
                  )}

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={chatText}
                      onChange={(e) => setChatText(e.target.value)}
                      placeholder="Write a message..."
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