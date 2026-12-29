import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CalendarCheck,
  CheckCircle2,
  Database,
  ExternalLink,
  FolderOpen,
  HardDrive,
  RefreshCw,
  Server,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  HealthCategory,
  HealthStatus,
  SystemHealthReport,
  systemHealthService,
} from '../../services/systemHealthService';

interface AdminSystemHealthModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type FilterTab = 'ALL' | 'ISSUES' | HealthCategory;

export const AdminSystemHealthModal: React.FC<AdminSystemHealthModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [report, setReport] = useState<SystemHealthReport | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isClearingCache, setIsClearingCache] = useState(false);
  const [cacheNotice, setCacheNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [filter, setFilter] = useState<FilterTab>('ALL');

  const handleClearCache = async () => {
    setIsClearingCache(true);
    setCacheNotice(null);
    try {
      const res = await systemHealthService.clearBackendCache();
      if (res.success) {
        setCacheNotice({
          ok: true,
          text: `Backend cache cleared${typeof res.clearedKeys === 'number' ? ` (${res.clearedKeys} keys + dynamic records)` : ''}. Next read fetches fresh data.`,
        });
      } else {
        setCacheNotice({ ok: false, text: res.error || 'Could not clear backend cache.' });
      }
    } finally {
      setIsClearingCache(false);
    }
  };

  const runCheck = async () => {
    setIsChecking(true);
    try {
      const res = await systemHealthService.runFullCheck();
      setReport(res);
    } finally {
      setIsChecking(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void runCheck();
    }
  }, [isOpen]);

  const filteredItems = useMemo(() => {
    if (!report) return [];
    return report.items.filter((item) => {
      if (filter === 'ALL') return true;
      if (filter === 'ISSUES') return item.status === 'error' || item.status === 'warning';
      return item.category === filter;
    });
  }, [report, filter]);

  if (!isOpen) return null;

  const getStatusBadge = (status: HealthStatus) => {
    switch (status) {
      case 'ok':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/40">
            <CheckCircle2 className="w-3 h-3" />
            Connected
          </span>
        );
      case 'warning':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/40">
            <AlertTriangle className="w-3 h-3" />
            Warning
          </span>
        );
      case 'error':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/40">
            <XCircle className="w-3 h-3" />
            Error
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-[#1C1C26] text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-zinc-800">
            Not Set
          </span>
        );
    }
  };

  const getCategoryIcon = (category: HealthCategory) => {
    switch (category) {
      case 'backend':
        return <Server className="w-3.5 h-3.5 text-[#8048A8] dark:text-[#D1A7FF]" />;
      case 'drive':
        return <HardDrive className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />;
      case 'marks':
        return <Database className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />;
      case 'attendance':
        return <CalendarCheck className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />;
      default:
        return <FolderOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/55 dark:bg-black/75 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl h-[86dvh] sm:h-[680px] max-h-[90dvh] bg-white dark:bg-[#0E0E14] border border-slate-200 dark:border-[#262632] rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 flex flex-col gap-3 sm:gap-4 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-[#222228] flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
              <Activity className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-black text-sm sm:text-base text-slate-900 dark:text-white truncate">
                System Health &amp; Connectivity
              </h3>
              <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 truncate">
                Live connectivity check for Apps Script, Google Sheets, Marks &amp; Drive folders.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => void handleClearCache()}
              disabled={isClearingCache}
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#1A1A24] dark:hover:bg-[#242434] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#2C2C3A] text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              title="Clear cached Sheet/Drive data so manual edits appear immediately"
            >
              <Trash2 className={`w-3.5 h-3.5 ${isClearingCache ? 'animate-pulse' : ''}`} />
              <span className="hidden sm:inline">{isClearingCache ? 'Clearing...' : 'Clear Cache'}</span>
            </button>
            <button
              type="button"
              onClick={() => void runCheck()}
              disabled={isChecking}
              className="px-3 py-1.5 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
              <span>{isChecking ? 'Checking...' : 'Re-check'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1A1A24] transition-all cursor-pointer"
            >
              <XCircle className="w-5 h-5" />
            </button>
          </div>
        </div>

        {cacheNotice && (
          <div
            className={`px-3 py-2 rounded-xl text-xs font-semibold border flex-shrink-0 ${
              cacheNotice.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/40 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/40 text-rose-700 dark:text-rose-300'
            }`}
          >
            {cacheNotice.text}
          </div>
        )}

        {/* Summary Cards */}
        {report && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 flex-shrink-0">
            <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-800/40">
              <p className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                Connected
              </p>
              <p className="text-lg font-black text-emerald-800 dark:text-emerald-200">
                {report.counts.ok}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-800/40">
              <p className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300">
                Warnings
              </p>
              <p className="text-lg font-black text-amber-800 dark:text-amber-200">
                {report.counts.warning}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/25 border border-rose-200/70 dark:border-rose-800/40">
              <p className="text-[10px] font-bold uppercase text-rose-700 dark:text-rose-300">
                Errors
              </p>
              <p className="text-lg font-black text-rose-800 dark:text-rose-200">
                {report.counts.error}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#14141C] border border-slate-200/80 dark:border-[#242430]">
              <p className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Optional / Unset
              </p>
              <p className="text-lg font-black text-slate-700 dark:text-slate-200">
                {report.counts.unconfigured}
              </p>
            </div>
          </div>
        )}

        {/* Filter Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 flex-shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'ALL', label: 'All' },
                { key: 'ISSUES', label: 'Issues Only' },
                { key: 'backend', label: 'Backend' },
                { key: 'sheet', label: 'Core Sheets' },
                { key: 'marks', label: 'Marks (1–8)' },
                { key: 'attendance', label: 'Attendance (1–8)' },
                { key: 'drive', label: 'Drive Folders' },
              ] as Array<{ key: FilterTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilter(tab.key)}
                className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  filter === tab.key
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                    : 'bg-slate-100 dark:bg-[#181822] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#222230]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {report && (
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              Checked {report.items.length} endpoints in {(report.durationMs / 1000).toFixed(2)}s
            </span>
          )}
        </div>

        {/* Results List */}
        <div className="flex-1 overflow-y-auto pr-1 space-y-2">
          {isChecking && !report && (
            <div className="py-16 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
              <RefreshCw className="w-6 h-6 animate-spin text-[#8048A8]" />
              <span>Probing Google Sheets, Drive folders, and Apps Script...</span>
            </div>
          )}

          {filteredItems.map((item) => (
            <div
              key={item.id}
              className="p-3 rounded-2xl border border-slate-200/80 dark:border-[#22222C] bg-slate-50/70 dark:bg-[#12121A] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-white dark:bg-[#1B1B26] border border-slate-200/80 dark:border-[#2A2A36] flex items-center justify-center flex-shrink-0 mt-0.5">
                  {getCategoryIcon(item.category)}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      {item.name}
                    </span>
                    {getStatusBadge(item.status)}
                    {typeof item.latencyMs === 'number' && (
                      <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                        {item.latencyMs} ms
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                    {item.detail}
                  </p>
                </div>
              </div>

              {item.openUrl && (
                <a
                  href={item.openUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="self-start sm:self-center inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-[#1B1B26] border border-slate-200 dark:border-[#2C2C3A] text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:border-[#8048A8] hover:text-[#8048A8] dark:hover:text-[#D1A7FF] transition-colors flex-shrink-0"
                >
                  <span>Open</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          ))}

          {report && filteredItems.length === 0 && (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              No items match this filter.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
