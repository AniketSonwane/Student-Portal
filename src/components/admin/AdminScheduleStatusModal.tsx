import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck,
  CalendarOff,
  Check,
  CheckCircle2,
  Clock,
  RefreshCw,
  Save,
  Sun,
  XCircle,
} from 'lucide-react';
import { ScheduleOverrideMode } from '../../types/admin';
import { adminSheetService } from '../../services/adminSheetService';

interface AdminScheduleStatusModalProps {
  isOpen: boolean;
  currentSemester: number;
  onClose: () => void;
  onSaved?: (mode: ScheduleOverrideMode) => void;
}

const getTodayLocalISO = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const AdminScheduleStatusModal: React.FC<AdminScheduleStatusModalProps> = ({
  isOpen,
  currentSemester,
  onClose,
  onSaved,
}) => {
  const [mode, setMode] = useState<ScheduleOverrideMode>('auto');
  const [holidayDate, setHolidayDate] = useState<string>(getTodayLocalISO);
  const [resumeDate, setResumeDate] = useState<string>('');
  const [reason, setReason] = useState<string>('');
  const [addToCalendar, setAddToCalendar] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError?: boolean } | null>(null);

  useEffect(() => {
    if (isOpen) {
      const cur = adminSheetService.getScheduleStatus();
      setMode(cur.mode);
      setHolidayDate(cur.holidayDate || getTodayLocalISO());
      setResumeDate(cur.resumeDate || '');
      setReason(cur.reason || '');
      setAddToCalendar(true);
      setStatusMsg(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setStatusMsg(null);
    try {
      const targetHolidayDate = mode === 'holiday' ? holidayDate || getTodayLocalISO() : '';
      const targetResumeDate = mode === 'break' ? resumeDate : '';
      const targetReason =
        reason.trim() ||
        (mode === 'holiday'
          ? 'Declared Holiday'
          : mode === 'break'
          ? `Semester ${currentSemester} ended • Next semester classes starting soon`
          : '');

      const res = await adminSheetService.setScheduleStatus({
        mode,
        holidayDate: targetHolidayDate,
        resumeDate: targetResumeDate,
        reason: targetReason,
        addToCalendar: mode === 'holiday' && addToCalendar,
        semester: currentSemester,
      });

      onSaved?.(mode);
      if (res.success) {
        const extra =
          mode === 'holiday' && addToCalendar
            ? res.calendarAdded
              ? ` and added Holiday to Sem-${currentSemester} Academic Calendar`
              : ` (Academic Calendar checked)`
            : '';
        setStatusMsg({
          text: `Updated Today's Schedule mode to "${
            mode === 'auto' ? 'Regular Classes' : mode === 'holiday' ? 'Holiday Today' : 'Semester Break'
          }"${extra}.`,
        });
      } else {
        setStatusMsg({
          text: res.error || 'Applied locally, but Google Sheets sync failed.',
          isError: true,
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/55 dark:bg-black/75 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl h-[84dvh] sm:h-[640px] max-h-[90dvh] bg-white dark:bg-[#0E0E14] border border-slate-200 dark:border-[#262632] rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 flex flex-col gap-3 sm:gap-4 overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-[#202028] flex-shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/40 text-[#8048A8] dark:text-[#D1A7FF] flex items-center justify-center flex-shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                <span className="truncate">Classes Status &amp; Holidays</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100/80 dark:bg-purple-950/40 text-[#8048A8] dark:text-[#D1A7FF] border border-purple-200 dark:border-purple-800/40 flex-shrink-0">
                  {mode === 'auto' ? 'Regular' : mode === 'holiday' ? 'Holiday Today' : 'Sem Break'}
                </span>
              </h3>
              <p className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Control daily lecture display on Today&apos;s Schedule for breaks or sudden holidays.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer flex-shrink-0"
          >
            <XCircle className="w-5 h-5" />
          </button>
        </div>

        {statusMsg && (
          <div
            className={`px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2 border flex-shrink-0 ${
              statusMsg.isError
                ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300'
                : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {statusMsg.isError ? (
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
            ) : (
              <Check className="w-3.5 h-3.5 flex-shrink-0" />
            )}
            <span>{statusMsg.text}</span>
          </div>
        )}

        {/* Body */}
        <form onSubmit={handleSave} className="flex-1 min-h-0 flex flex-col gap-3">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 pr-1">
            {/* 1. Regular (Auto) */}
            <button
              type="button"
              onClick={() => setMode('auto')}
              className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-start justify-between gap-3 ${
                mode === 'auto'
                  ? 'border-[#8048A8] bg-purple-50/40 dark:bg-[#191426] ring-2 ring-[#8048A8]/25'
                  : 'border-slate-200/90 dark:border-[#242432] bg-slate-50/70 dark:bg-[#13131B] hover:border-[#8048A8]/45'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-purple-100 dark:bg-purple-950/50 text-[#8048A8] dark:text-[#D1A7FF] flex items-center justify-center flex-shrink-0 mt-0.5">
                  <CalendarCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Regular Classes (Auto)
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Shows live &amp; upcoming lectures normally, and automatically skips any Holiday date in Academic Calendar.
                  </p>
                </div>
              </div>
              <div
                className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 mt-1 ${
                  mode === 'auto'
                    ? 'border-[#8048A8] bg-[#8048A8] text-white'
                    : 'border-slate-300 dark:border-zinc-600'
                }`}
              >
                {mode === 'auto' && <CheckCircle2 className="w-3.5 h-3.5" />}
              </div>
            </button>

            {/* 2. Holiday Today (Single Date + Adds to Academic Calendar) */}
            <div
              onClick={() => setMode('holiday')}
              className={`p-4 rounded-2xl border transition-all cursor-pointer space-y-3 ${
                mode === 'holiday'
                  ? 'border-emerald-500 bg-emerald-50/35 dark:bg-emerald-950/20 ring-2 ring-emerald-500/25'
                  : 'border-slate-200/90 dark:border-[#242432] bg-slate-50/70 dark:bg-[#13131B] hover:border-emerald-500/50'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Sun className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                      Holiday Today (Single Date)
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Pauses lectures only for the chosen date (auto-resumes tomorrow) and optionally saves it into Academic Calendar.
                    </p>
                  </div>
                </div>
                <div
                  className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 mt-1 ${
                    mode === 'holiday'
                      ? 'border-emerald-500 bg-emerald-500 text-white'
                      : 'border-slate-300 dark:border-zinc-600'
                  }`}
                >
                  {mode === 'holiday' && <CheckCircle2 className="w-3.5 h-3.5" />}
                </div>
              </div>

              {mode === 'holiday' && (
                <div
                  className="pt-3 border-t border-emerald-200/60 dark:border-emerald-900/40 space-y-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                        Holiday Date
                      </label>
                      <input
                        type="date"
                        value={holidayDate}
                        onChange={(e) => setHolidayDate(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#2A2A38] bg-white dark:bg-[#0E0E14] text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                        Holiday Title / Reason
                      </label>
                      <input
                        type="text"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="e.g. Declared Rain Holiday / Local Holiday"
                        className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#2A2A38] bg-white dark:bg-[#0E0E14] text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={addToCalendar}
                      onChange={(e) => setAddToCalendar(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>Also add this holiday into Sem {currentSemester} Academic Calendar</span>
                  </label>
                </div>
              )}
            </div>

            {/* 3. Semester Break (Classes Paused Until Resume) */}
            <div
              onClick={() => setMode('break')}
              className={`p-4 rounded-2xl border transition-all cursor-pointer space-y-3 ${
                mode === 'break'
                  ? 'border-amber-500 bg-amber-50/35 dark:bg-amber-950/20 ring-2 ring-amber-500/25'
                  : 'border-slate-200/90 dark:border-[#242432] bg-slate-50/70 dark:bg-[#13131B] hover:border-amber-500/50'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <CalendarOff className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                      Semester Break (Pause Daily Classes)
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Use between semesters (e.g. Sem {currentSemester} ended, waiting for Sem{' '}
                      {Math.min(8, currentSemester + 1)}). Pauses daily lectures until switched back or resume date arrives.
                    </p>
                  </div>
                </div>
                <div
                  className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 mt-1 ${
                    mode === 'break'
                      ? 'border-amber-500 bg-amber-500 text-white'
                      : 'border-slate-300 dark:border-zinc-600'
                  }`}
                >
                  {mode === 'break' && <CheckCircle2 className="w-3.5 h-3.5" />}
                </div>
              </div>

              {mode === 'break' && (
                <div
                  className="pt-3 border-t border-amber-200/60 dark:border-amber-900/40 grid grid-cols-1 sm:grid-cols-3 gap-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                      Message Shown on Today&apos;s Schedule
                    </label>
                    <input
                      type="text"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder={`e.g. Sem ${currentSemester} ended • Sem ${Math.min(8, currentSemester + 1)} starting soon`}
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#2A2A38] bg-white dark:bg-[#0E0E14] text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                      Resume Date (Optional)
                    </label>
                    <input
                      type="date"
                      value={resumeDate}
                      onChange={(e) => setResumeDate(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#2A2A38] bg-white dark:bg-[#0E0E14] text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Footer Action */}
          <div className="pt-2.5 border-t border-slate-200 dark:border-[#202028] flex items-center justify-end gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A38] text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-4 py-2 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-60"
            >
              {isSaving ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>{isSaving ? 'Saving...' : 'Save Schedule Status'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
