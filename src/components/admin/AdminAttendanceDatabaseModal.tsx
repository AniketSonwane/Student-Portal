import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Database,
  RefreshCw,
  Save,
  XCircle,
} from 'lucide-react';
import {
  ATTENDANCE_SCHEME_OPTIONS,
  AttendanceDatabaseConfig,
  AttendanceSheetMode,
} from '../../types/attendance';
import { adminSheetService } from '../../services/adminSheetService';
import { attendanceService } from '../../services/attendance';

interface AdminAttendanceDatabaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onModeSaved?: (mode: AttendanceSheetMode) => void;
}

export const AdminAttendanceDatabaseModal: React.FC<AdminAttendanceDatabaseModalProps> = ({
  isOpen,
  onClose,
  onModeSaved,
}) => {
  const [config, setConfig] = useState<AttendanceDatabaseConfig>(() =>
    adminSheetService.getAttendanceDatabaseConfig()
  );
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError?: boolean } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setConfig(adminSheetService.getAttendanceDatabaseConfig());
      setStatusMsg(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setStatusMsg(null);
    try {
      const res = await adminSheetService.setAttendanceDatabaseScheme(config);
      attendanceService.clearCache();
      onModeSaved?.(config.activeMode);
      const selectedMeta = ATTENDANCE_SCHEME_OPTIONS.find((o) => o.mode === config.activeMode);
      if (res.success) {
        setStatusMsg({
          text: `Switched Attendance format to ${selectedMeta?.shortLabel} (${selectedMeta?.title}) and synced to Google Sheets.`,
        });
      } else {
        setStatusMsg({
          text: res.error || 'Switched locally, but Google Sheets sync failed.',
          isError: true,
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const activeMeta = ATTENDANCE_SCHEME_OPTIONS.find((o) => o.mode === config.activeMode);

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
            <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/40 text-amber-600 dark:text-amber-400 flex items-center justify-center flex-shrink-0">
              <Database className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                <span className="truncate">Attendance Format Mode</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100/80 dark:bg-purple-950/40 text-[#8048A8] dark:text-[#D1A7FF] border border-purple-200 dark:border-purple-800/40 flex-shrink-0">
                  {activeMeta?.shortLabel}
                </span>
              </h3>
              <p className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Select which attendance database format (`TLN`, `TL`, or `T`) is shown to students.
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

        {/* Body Form */}
        <form onSubmit={handleSave} className="flex-1 min-h-0 flex flex-col gap-3">
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 pr-1">
            {ATTENDANCE_SCHEME_OPTIONS.map((opt, index) => {
              const isSelected = config.activeMode === opt.mode;

              return (
                <button
                  key={opt.mode}
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, activeMode: opt.mode }))}
                  className={`w-full text-left p-4 sm:p-5 rounded-2xl border transition-all cursor-pointer flex items-start justify-between gap-3 ${
                    isSelected
                      ? 'border-[#8048A8] bg-purple-50/40 dark:bg-[#191426] ring-2 ring-[#8048A8]/25 shadow-sm'
                      : 'border-slate-200/90 dark:border-[#242432] bg-slate-50/70 dark:bg-[#13131B] hover:border-[#8048A8]/45'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-xl text-xs font-black flex items-center justify-center flex-shrink-0 mt-0.5 ${
                        isSelected
                          ? 'bg-[#8048A8] text-white'
                          : 'bg-slate-200 dark:bg-[#222230] text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {index + 1}
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                          {opt.title}
                        </h4>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-[#222230] text-slate-700 dark:text-slate-200">
                          {opt.badgeText}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {opt.description}
                      </p>
                    </div>
                  </div>

                  <div
                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 mt-1 ${
                      isSelected
                        ? 'border-[#8048A8] bg-[#8048A8] text-white'
                        : 'border-slate-300 dark:border-zinc-600'
                    }`}
                  >
                    {isSelected && <CheckCircle2 className="w-3.5 h-3.5" />}
                  </div>
                </button>
              );
            })}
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
              <span>{isSaving ? 'Switching...' : `Apply ${activeMeta?.shortLabel || 'Mode'}`}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
