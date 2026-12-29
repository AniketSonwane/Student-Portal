import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Download,
  Layers,
  LogIn,
  RefreshCw,
  Search,
  Smartphone,
  Users,
  XCircle,
} from 'lucide-react';
import {
  ActivityAnalyticsData,
  activityAnalyticsService,
} from '../../services/activityAnalyticsService';
import { adminSheetService } from '../../services/adminSheetService';
import { LoginLog } from '../../types/admin';

interface AdminAnalyticsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type AnalyticsTab = 'sections' | 'downloads' | 'searches' | 'logins' | 'students';

interface UserLoginStat {
  key: string;
  usn: string;
  name: string;
  email: string;
  loginCount: number;
  lastLoginAt: string;
}

export const AdminAnalyticsModal: React.FC<AdminAnalyticsModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [daysWindow, setDaysWindow] = useState<number>(30);
  const [activeTab, setActiveTab] = useState<AnalyticsTab>('sections');
  const [data, setData] = useState<ActivityAnalyticsData | null>(null);
  const [loginLogs, setLoginLogs] = useState<LoginLog[]>(() => adminSheetService.getLogs());
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = async (days: number, forceRefresh = false) => {
    setIsLoading(true);
    setError(null);
    try {
      const [res, adminRes] = await Promise.all([
        activityAnalyticsService.fetchAnalytics(days, forceRefresh),
        forceRefresh || loginLogs.length === 0
          ? adminSheetService.fetchLiveFromSheet().catch(() => null)
          : Promise.resolve(null),
      ]);
      if (res.success && res.data) {
        setData(res.data);
      } else {
        setError(res.error || 'Failed to load analytics.');
      }
      if (adminRes?.logs) {
        setLoginLogs(adminRes.logs);
      } else {
        setLoginLogs(adminSheetService.getLogs());
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void loadAnalytics(daysWindow);
    }
  }, [isOpen, daysWindow]);

  const topLogins = useMemo<UserLoginStat[]>(() => {
    const cutoffMs = daysWindow > 0 ? Date.now() - daysWindow * 24 * 60 * 60 * 1000 : 0;
    const map = new Map<string, UserLoginStat>();

    for (const log of loginLogs) {
      if (log.status && log.status !== 'SUCCESS') continue;
      const tsMs = log.timestamp ? new Date(log.timestamp).getTime() : 0;
      if (cutoffMs && tsMs && tsMs < cutoffMs) continue;

      const usn = String(log.usn || '').trim().toUpperCase();
      const email = String(log.email || '').trim();
      const key = usn || email.toLowerCase();
      if (!key) continue;

      const existing = map.get(key) || {
        key,
        usn: usn || '—',
        name: String(log.student_name || '').trim(),
        email,
        loginCount: 0,
        lastLoginAt: log.timestamp || '',
      };
      existing.loginCount++;
      if (!existing.name && log.student_name) existing.name = String(log.student_name).trim();
      if (!existing.email && email) existing.email = email;
      if (log.timestamp && (!existing.lastLoginAt || new Date(log.timestamp).getTime() > new Date(existing.lastLoginAt).getTime())) {
        existing.lastLoginAt = log.timestamp;
      }
      map.set(key, existing);
    }

    return Array.from(map.values()).sort((a, b) => b.loginCount - a.loginCount);
  }, [loginLogs, daysWindow]);

  if (!isOpen) return null;

  const maxSectionEvents = Math.max(
    1,
    ...(data?.topSections.map((s) => s.totalEvents) || [1])
  );
  const maxLoginCount = Math.max(1, ...(topLogins.map((u) => u.loginCount) || [1]));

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
            <div className="w-9 h-9 rounded-xl bg-purple-50 dark:bg-[#1A1626] border border-purple-200 dark:border-purple-800/40 text-[#8048A8] dark:text-[#D1A7FF] flex items-center justify-center flex-shrink-0">
              <BarChart3 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-black text-sm sm:text-base text-slate-900 dark:text-white truncate">
                Portal Usage &amp; Activity Statistics
              </h3>
              <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 truncate">
                Most used sections, top downloads, and top student searches from Drive activity logs.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => void loadAnalytics(daysWindow, true)}
              disabled={isLoading}
              className="px-3 py-1.5 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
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

        {/* Timeframe + Tabs */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 flex-shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'sections', label: 'Most Used Sections', icon: Layers },
                { key: 'downloads', label: 'Most Downloaded', icon: Download },
                { key: 'searches', label: 'Most Searched', icon: Search },
                { key: 'logins', label: 'Top Logins', icon: LogIn },
                { key: 'students', label: 'Students & Devices', icon: Users },
              ] as Array<{ key: AnalyticsTab; label: string; icon: React.ComponentType<any> }>
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                    activeTab === tab.key
                      ? 'bg-[#8048A8] text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-[#181822] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#222230]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1">
            {[
              { days: 7, label: '7D' },
              { days: 30, label: '30D' },
              { days: 0, label: 'All Time' },
            ].map((opt) => (
              <button
                key={opt.days}
                type="button"
                onClick={() => setDaysWindow(opt.days)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  daysWindow === opt.days
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-[#181822] text-slate-600 dark:text-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Summary KPI Strip */}
        {data && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 flex-shrink-0">
            <div className="p-2.5 rounded-xl bg-purple-50/70 dark:bg-purple-950/25 border border-purple-200/70 dark:border-purple-800/40">
              <p className="text-[10px] font-bold uppercase text-[#8048A8] dark:text-[#D1A7FF]">
                Active Students
              </p>
              <p className="text-lg font-black text-slate-900 dark:text-white">
                {data.summary.activeStudents}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#14141C] border border-slate-200/80 dark:border-[#242430]">
              <p className="text-[10px] font-bold uppercase text-slate-500">Total Events</p>
              <p className="text-lg font-black text-slate-900 dark:text-white">
                {data.summary.totalEvents}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/25 border border-blue-200/70 dark:border-blue-800/40">
              <p className="text-[10px] font-bold uppercase text-blue-700 dark:text-blue-300">
                Page Opens
              </p>
              <p className="text-lg font-black text-blue-800 dark:text-blue-200">
                {data.summary.pageOpens}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-800/40">
              <p className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                Downloads
              </p>
              <p className="text-lg font-black text-emerald-800 dark:text-emerald-200">
                {data.summary.downloads}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-800/40 col-span-2 sm:col-span-1">
              <p className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300">
                Searches
              </p>
              <p className="text-lg font-black text-amber-800 dark:text-amber-200">
                {data.summary.searches}
              </p>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto pr-1 space-y-2">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-semibold">
              {error}
            </div>
          )}

          {isLoading && !data && (
            <div className="py-16 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
              <RefreshCw className="w-6 h-6 animate-spin text-[#8048A8]" />
              <span>Aggregating student activity logs...</span>
            </div>
          )}

          {data && activeTab === 'sections' && (
            <div className="space-y-2">
              {data.topSections.length === 0 ? (
                <p className="py-12 text-center text-xs text-slate-500">
                  No section activity recorded in this timeframe yet.
                </p>
              ) : (
                data.topSections.map((sec, idx) => {
                  const pct = Math.max(4, Math.round((sec.totalEvents / maxSectionEvents) * 100));
                  return (
                    <div
                      key={sec.section}
                      className="p-3 rounded-2xl border border-slate-200/80 dark:border-[#22222C] bg-slate-50/70 dark:bg-[#12121A] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-md bg-purple-100 dark:bg-purple-950/60 text-[#8048A8] dark:text-[#D1A7FF] text-[10px] font-black flex items-center justify-center flex-shrink-0">
                            {idx + 1}
                          </span>
                          <span className="font-bold text-slate-900 dark:text-white truncate">
                            {sec.section}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 flex-shrink-0">
                          <span>{sec.pageOpens} opens</span>
                          <span>{sec.uniqueStudents} students</span>
                          <span className="font-black text-slate-900 dark:text-white">
                            {sec.totalEvents} events
                          </span>
                        </div>
                      </div>
                      <div className="h-2 rounded-full bg-slate-200/80 dark:bg-[#1E1E28] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#8048A8] to-[#B47EDE]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {data && activeTab === 'downloads' && (
            <div className="space-y-2">
              {data.topDownloads.length === 0 ? (
                <p className="py-12 text-center text-xs text-slate-500">
                  No file downloads recorded in this timeframe yet.
                </p>
              ) : (
                data.topDownloads.map((dl, idx) => (
                  <div
                    key={`${dl.item}-${dl.section}`}
                    className="p-3 rounded-2xl border border-slate-200/80 dark:border-[#22222C] bg-slate-50/70 dark:bg-[#12121A] flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-6 h-6 rounded-lg bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-black flex items-center justify-center flex-shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {dl.item}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {dl.section} • {dl.uniqueStudents} student{dl.uniqueStudents === 1 ? '' : 's'}
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/40 text-xs font-black flex-shrink-0">
                      {dl.count}x
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          {data && activeTab === 'searches' && (
            <div className="space-y-2">
              {data.topSearches.length === 0 ? (
                <p className="py-12 text-center text-xs text-slate-500">
                  No student searches recorded in this timeframe yet.
                </p>
              ) : (
                data.topSearches.map((sq, idx) => (
                  <div
                    key={`${sq.query}-${sq.section}`}
                    className="p-3 rounded-2xl border border-slate-200/80 dark:border-[#22222C] bg-slate-50/70 dark:bg-[#12121A] flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-6 h-6 rounded-lg bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-[11px] font-black flex items-center justify-center flex-shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          “{sq.query}”
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {sq.section} • {sq.uniqueStudents} student{sq.uniqueStudents === 1 ? '' : 's'}
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/40 text-xs font-black flex-shrink-0">
                      {sq.count}x
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'logins' && (
            <div className="space-y-2">
              {topLogins.length === 0 ? (
                <p className="py-12 text-center text-xs text-slate-500">
                  No login records found in this timeframe.
                </p>
              ) : (
                topLogins.map((u, idx) => {
                  const pct = Math.max(4, Math.round((u.loginCount / maxLoginCount) * 100));
                  const lastDate = u.lastLoginAt
                    ? new Date(u.lastLoginAt).toLocaleDateString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        month: 'short',
                        day: 'numeric',
                      })
                    : '';
                  return (
                    <div
                      key={u.key}
                      className="p-3 rounded-2xl border border-slate-200/80 dark:border-[#22222C] bg-slate-50/70 dark:bg-[#12121A] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-md bg-purple-100 dark:bg-purple-950/60 text-[#8048A8] dark:text-[#D1A7FF] text-[10px] font-black flex items-center justify-center flex-shrink-0">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 dark:text-white truncate">
                              {u.name || u.usn}
                            </p>
                            <p className="text-[10px] text-slate-500 font-mono truncate">
                              {u.usn}{lastDate ? ` • Last login ${lastDate}` : ''}
                            </p>
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-purple-50 dark:bg-purple-950/40 text-[#8048A8] dark:text-[#D1A7FF] border border-purple-200 dark:border-purple-800/40 text-xs font-black flex-shrink-0">
                          {u.loginCount} login{u.loginCount === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-200/80 dark:bg-[#1E1E28] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#8048A8] to-[#B47EDE]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {data && activeTab === 'students' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-2">
                <h4 className="text-xs font-black text-slate-700 dark:text-slate-300 px-1">
                  Most Active Students
                </h4>
                {data.topStudents.map((st, idx) => (
                  <div
                    key={st.usn}
                    className="p-2.5 rounded-xl border border-slate-200/80 dark:border-[#22222C] bg-slate-50/70 dark:bg-[#12121A] flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[11px] font-black text-slate-400 w-5">{idx + 1}.</span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {st.name || st.usn}
                        </p>
                        <p className="text-[10px] text-slate-500 font-mono">{st.usn}</p>
                      </div>
                    </div>
                    <span className="text-xs font-black text-[#8048A8] dark:text-[#D1A7FF]">
                      {st.count} events
                    </span>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-black text-slate-700 dark:text-slate-300 px-1 flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Devices Used</span>
                </h4>
                {data.devices.map((dev) => (
                  <div
                    key={dev.device}
                    className="p-2.5 rounded-xl border border-slate-200/80 dark:border-[#22222C] bg-slate-50/70 dark:bg-[#12121A] flex items-center justify-between gap-2"
                  >
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      {dev.device}
                    </span>
                    <span className="text-xs font-black text-slate-700 dark:text-slate-300">
                      {dev.count} events
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
