import { useState, useEffect } from 'react';
import { Calendar, CheckCircle2, XCircle, FileText, Loader2, Clock } from 'lucide-react';

const API_BASE = 'https://tra-erp-crm.onrender.com';

const formatTime12Hour = (time24) => {
  if (!time24 || !time24.includes(':')) return time24;
  const [hStr, mStr] = time24.split(':');
  let h = Number(hStr);
  if (isNaN(h)) return time24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${String(h).padStart(2, '0')}:${mStr} ${suffix}`;
};

export default function LeaveCenter() {
  const userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}');
  const userRole = userInfo?.role || '';
  const isAdmin = ['Super Admin', 'Founder and Director', 'Manager'].includes(userRole);

  const [loading, setLoading] = useState(false);
  const [actionId, setActionId] = useState(null);
  const [leaveType, setLeaveType] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [shortLeaveTime, setShortLeaveTime] = useState('');
  const [reason, setReason] = useState('');
  const [waiveNote, setWaiveNote] = useState('');

  const [banner, setBanner] = useState(null);
  const [myLeaves, setMyLeaves] = useState([]);
  const [allLeaves, setAllLeaves] = useState([]);

  const isShortLeave = leaveType === 'Short Leave';

  const getAuthHeaders = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${userInfo?.token}`,
  });

  const showBanner = (type, text) => {
    setBanner({ type, text });
  };

  const fetchLeaves = async () => {
    try {
      const resMy = await fetch(`${API_BASE}/api/leaves/my-leaves`, {
        headers: getAuthHeaders(),
      });
      if (resMy.ok) {
        const dataMy = await resMy.json();
        setMyLeaves(Array.isArray(dataMy) ? dataMy : []);
      }

      if (isAdmin) {
        const resAll = await fetch(`${API_BASE}/api/leaves/all`, {
          headers: getAuthHeaders(),
        });
        if (resAll.ok) {
          const dataAll = await resAll.json();
          setAllLeaves(Array.isArray(dataAll) ? dataAll : []);
        }
      }
    } catch (err) {
      console.error('Error fetching leaves:', err);
      showBanner('error', 'Unable to load leave records.');
    }
  };

  useEffect(() => {
    if (userInfo?.token) {
      fetchLeaves();
    }
  }, [userInfo?.token]);

  const handleLeaveTypeChange = (val) => {
    setLeaveType(val);
    if (val === 'Short Leave' && startDate) {
      setEndDate(startDate);
    }
  };

  const handleStartDateChange = (val) => {
    setStartDate(val);
    if (isShortLeave) {
      setEndDate(val);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const effectiveEndDate = isShortLeave ? startDate : endDate;

    if (!leaveType || !startDate || !effectiveEndDate || !reason.trim()) {
      showBanner('error', 'Please fill in leave type, date, and reason.');
      return;
    }

    if (isShortLeave && !shortLeaveTime) {
      showBanner('error', 'Please enter the time you are leaving for Short Leave.');
      return;
    }

    setLoading(true);
    setBanner(null);
    try {
      const res = await fetch(`${API_BASE}/api/leaves/apply`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          leaveType,
          startDate,
          endDate: effectiveEndDate,
          shortLeaveTime: isShortLeave ? formatTime12Hour(shortLeaveTime) : '',
          reason: reason.trim(),
          waiveDeductionNote: waiveNote.trim(),
        }),
      });
      const data = await res.json();

      if (res.ok) {
        showBanner('success', 'Leave application submitted and sent for approval.');
        setLeaveType('');
        setStartDate('');
        setEndDate('');
        setShortLeaveTime('');
        setReason('');
        setWaiveNote('');
        fetchLeaves();
      } else {
        showBanner('error', data.message || 'Failed to submit leave application.');
      }
    } catch (err) {
      console.error('Apply leave error:', err);
      showBanner('error', 'Network error while submitting leave request.');
    } finally {
      setLoading(false);
    }
  };

  const handleAction = async (id, status) => {
    setActionId(id);
    setBanner(null);
    try {
      const res = await fetch(`${API_BASE}/api/leaves/${id}/status`, {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (res.ok) {
        showBanner('success', `Leave request marked as ${status} & synced with Payroll.`);
        fetchLeaves();
      } else {
        showBanner('error', data.message || 'Failed to update leave status.');
      }
    } catch (err) {
      console.error('Status update error:', err);
      showBanner('error', 'Network error while updating status.');
    } finally {
      setActionId(null);
    }
  };

  const rows = isAdmin ? allLeaves : myLeaves;

  return (
    <div className="w-full max-w-full px-3 sm:px-6 lg:px-8 pb-10 sm:pb-12 pt-3 sm:pt-4 relative overflow-x-hidden">
      <div className="mb-5 sm:mb-8">
        <h2 className="text-xl sm:text-2xl lg:text-3xl font-extrabold text-[#084e8d] tracking-tight">
          Leave Action Center
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 mt-1 sm:mt-2 leading-relaxed">
          Manage your leave applications and team approvals. Approved leaves sync automatically with Payroll Engine.
        </p>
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

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 sm:gap-6 lg:gap-8 items-start">
        {/* Apply Leave Form */}
        <div className="xl:col-span-1 bg-white p-4 sm:p-6 rounded-2xl shadow-sm border border-slate-200/80 relative overflow-hidden h-fit w-full min-w-0">
          <div className="absolute top-0 left-0 w-full h-1 bg-[#084e8d]"></div>
          <div className="flex items-center mb-5 sm:mb-6">
            <div className="bg-[#084e8d]/10 p-2 rounded-lg mr-3 flex-shrink-0">
              <Calendar className="text-[#084e8d]" size={20} />
            </div>
            <h3 className="text-base sm:text-lg font-bold text-slate-800">Apply for Leave</h3>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
            <div className="min-w-0">
              <label className="block text-[11px] sm:text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5">
                Type of Leave
              </label>
              <select
                required
                value={leaveType}
                onChange={(e) => handleLeaveTypeChange(e.target.value)}
                className="block w-full max-w-full px-3.5 sm:px-4 py-2.5 sm:py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 focus:bg-white focus:ring-2 focus:ring-[#084e8d]/20 focus:border-[#084e8d] transition-all outline-none"
              >
                <option value="" disabled>
                  Select Leave Type
                </option>
                <option value="Paid Leave (1 p/m)">Paid Leave (1 p/m)</option>
                <option value="Short Leave">Short Leave (Early Exit 1–2 hrs)</option>
                <option value="Sick Leave (SL)">Sick Leave (SL)</option>
                <option value="Half-Day Leave">Half-Day Leave</option>
                <option value="Compensatory Off (Comp Off)">Compensatory Off (Comp Off)</option>
                <option value="Maternity Leave">Maternity Leave</option>
                <option value="Paternity Leave">Paternity Leave</option>
                <option value="Bereavement Leave">Bereavement Leave</option>
                <option value="Other">Other</option>
              </select>
            </div>

            {isShortLeave ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2 gap-4">
                <div className="min-w-0">
                  <label className="block text-[11px] sm:text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5">
                    Date
                  </label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => handleStartDateChange(e.target.value)}
                    className="block w-full min-w-0 max-w-full px-3.5 sm:px-4 py-2.5 sm:py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 focus:bg-white focus:ring-2 focus:ring-[#084e8d]/20 focus:border-[#084e8d] transition-all outline-none"
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-[11px] sm:text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5">
                    Leaving Time
                  </label>
                  <div className="relative min-w-0">
                    <input
                      type="time"
                      required
                      value={shortLeaveTime}
                      onChange={(e) => setShortLeaveTime(e.target.value)}
                      className="block w-full min-w-0 max-w-full px-3.5 sm:px-4 py-2.5 sm:py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 focus:bg-white focus:ring-2 focus:ring-[#084e8d]/20 focus:border-[#084e8d] transition-all outline-none"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2 gap-4">
                <div className="min-w-0">
                  <label className="block text-[11px] sm:text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5">
                    Start Date
                  </label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => handleStartDateChange(e.target.value)}
                    className="block w-full min-w-0 max-w-full px-3.5 sm:px-4 py-2.5 sm:py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 focus:bg-white focus:ring-2 focus:ring-[#084e8d]/20 focus:border-[#084e8d] transition-all outline-none"
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-[11px] sm:text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5">
                    End Date
                  </label>
                  <input
                    type="date"
                    required
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="block w-full min-w-0 max-w-full px-3.5 sm:px-4 py-2.5 sm:py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 focus:bg-white focus:ring-2 focus:ring-[#084e8d]/20 focus:border-[#084e8d] transition-all outline-none"
                  />
                </div>
              </div>
            )}

            <div className="min-w-0">
              <label className="block text-[11px] sm:text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5">
                Reason / Remarks
              </label>
              <textarea
                rows="3"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Briefly describe your reason..."
                className="block w-full max-w-full px-3.5 sm:px-4 py-2.5 sm:py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 focus:bg-white focus:ring-2 focus:ring-[#084e8d]/20 focus:border-[#084e8d] transition-all outline-none resize-none"
              ></textarea>
            </div>

            <div className="min-w-0">
              <label className="block text-[11px] sm:text-xs font-bold text-slate-500 uppercase tracking-widest mb-1.5">
                Extra Hours / Founder Discussion Note (Optional)
              </label>
              <input
                type="text"
                value={waiveNote}
                onChange={(e) => setWaiveNote(e.target.value)}
                placeholder="e.g., Worked extra hours earlier / discussed with founder"
                className="block w-full max-w-full px-3.5 sm:px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-800 focus:bg-white focus:ring-2 focus:ring-[#084e8d]/20 focus:border-[#084e8d] transition-all outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-[#084e8d] text-white py-3 rounded-xl hover:bg-[#063a6b] text-sm font-bold shadow-lg shadow-[#084e8d]/20 transition-all transform hover:-translate-y-0.5 mt-2 flex items-center justify-center cursor-pointer disabled:opacity-60"
            >
              {loading && <Loader2 className="animate-spin mr-2" size={18} />}
              {loading ? 'Submitting...' : 'Submit Application'}
            </button>
          </form>
        </div>

        {/* Approval Pipeline / History */}
        <div className="xl:col-span-2 bg-white p-4 sm:p-6 rounded-2xl shadow-sm border border-slate-200/80 w-full min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-5 sm:mb-6 pb-4 border-b border-slate-100 gap-3">
            <div className="flex items-center min-w-0">
              <div className="bg-[#084e8d]/10 p-2 rounded-lg mr-3 flex-shrink-0">
                <FileText className="text-[#084e8d]" size={20} />
              </div>
              <h3 className="text-base sm:text-lg font-bold text-slate-800 truncate">
                {isAdmin ? 'Approval Pipeline' : 'My Leave History'}
              </h3>
            </div>
            <span className="bg-amber-100 text-amber-800 text-[10px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider self-start sm:self-auto flex-shrink-0">
              {isAdmin ? 'Founder / Admin / TL Access' : 'Employee Portal'}
            </span>
          </div>

          <div className="overflow-x-auto -mx-1 px-1 sm:mx-0 sm:px-0 rounded-xl border border-slate-100">
            <table className="min-w-[620px] w-full divide-y divide-slate-100">
              <thead className="bg-slate-50/50">
                <tr>
                  <th className="px-3.5 sm:px-4 py-3 text-left text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">
                    Employee
                  </th>
                  <th className="px-3.5 sm:px-4 py-3 text-left text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">
                    Leave Type & Dates
                  </th>
                  <th className="px-3.5 sm:px-4 py-3 text-left text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">
                    Status
                  </th>
                  {isAdmin && (
                    <th className="px-3.5 sm:px-4 py-3 text-right text-[11px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">
                      Action
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {rows.length > 0 ? (
                  rows.map((item) => {
                    const isShortItem = (item.leaveType || '').toLowerCase().includes('short');
                    return (
                      <tr key={item._id} className="hover:bg-slate-50/50 transition-colors">
                        <td className="px-3.5 sm:px-4 py-3.5 sm:py-4 whitespace-nowrap align-top">
                          <div className="flex flex-col">
                            <span className="font-bold text-slate-800 text-xs sm:text-sm">
                              {item.employee?.name || userInfo?.name || 'Employee'}
                            </span>
                            <span className="text-[11px] sm:text-xs font-medium text-slate-500">
                              {item.employee?.role || userInfo?.role || '-'} ({item.employeeId})
                            </span>
                          </div>
                        </td>
                        <td className="px-3.5 sm:px-4 py-3.5 sm:py-4 align-top max-w-[260px]">
                          <div className="flex flex-col">
                            <span className="font-semibold text-[#084e8d] text-[11px] sm:text-xs mb-0.5 flex items-center gap-1.5 flex-wrap">
                              {item.leaveType || 'Paid Leave'}
                              {!isShortItem && ` • ${item.daysCount || 1}d`}
                              {isShortItem && <Clock size={12} className="text-amber-600 shrink-0" />}
                            </span>
                            <span className="text-slate-600 text-[11px] sm:text-xs whitespace-nowrap">
                              {item.startDate}
                              {item.endDate && item.endDate !== item.startDate ? ` to ${item.endDate}` : ''}
                            </span>
                            <span className="text-slate-500 text-[11px] italic mt-0.5 break-words">
                              {item.reason}
                            </span>
                            {item.waiveDeductionNote && (
                              <span className="text-indigo-700 text-[10px] font-semibold mt-0.5 break-words">
                                {item.waiveDeductionNote}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3.5 sm:px-4 py-3.5 sm:py-4 whitespace-nowrap align-top">
                          <span
                            className={`inline-block px-2.5 py-1 text-[10px] font-bold rounded-full uppercase ${
                              item.status === 'Approved'
                                ? 'bg-green-100 text-green-800'
                                : item.status === 'Rejected'
                                ? 'bg-red-100 text-red-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {item.status}
                          </span>
                        </td>
                        {isAdmin && (
                          <td className="px-3.5 sm:px-4 py-3.5 sm:py-4 whitespace-nowrap text-right align-top">
                            {item.status === 'Pending' ? (
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  disabled={actionId === item._id}
                                  onClick={() => handleAction(item._id, 'Approved')}
                                  className="flex items-center gap-1 px-2.5 sm:px-3 py-1.5 bg-emerald-50 text-emerald-600 border border-emerald-200 rounded-lg hover:bg-emerald-500 hover:text-white transition-colors text-[11px] sm:text-xs font-bold shadow-sm cursor-pointer shrink-0"
                                >
                                  <CheckCircle2 size={14} /> Accept
                                </button>
                                <button
                                  type="button"
                                  disabled={actionId === item._id}
                                  onClick={() => handleAction(item._id, 'Rejected')}
                                  className="flex items-center gap-1 px-2.5 sm:px-3 py-1.5 bg-[#e9272e]/10 text-[#e9272e] border border-[#e9272e]/30 rounded-lg hover:bg-[#e9272e] hover:text-white transition-colors text-[11px] sm:text-xs font-bold shadow-sm cursor-pointer shrink-0"
                                >
                                  <XCircle size={14} /> Reject
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400 font-medium">Processed</span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td
                      colSpan={isAdmin ? 4 : 3}
                      className="px-6 py-8 text-center text-xs text-slate-500 font-medium"
                    >
                      No leave applications found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}