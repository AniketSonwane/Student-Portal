import React, { useMemo, useState } from 'react';
import {
  Activity,
  ChevronDown,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';
import { Student } from '../../types/auth';
import { StudentActivityEvent } from '../../types/admin';

const IST_DATE_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  month: 'short',
  day: 'numeric',
});

const IST_TIME_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
});

const formatIstDate = (iso: string): string => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : IST_DATE_FMT.format(d);
};

const formatIstTime = (iso: string): string => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : IST_TIME_FMT.format(d);
};

interface GroupedSession {
  id: string;
  device: string;
  dateLabel: string;
  timeSpan: string;
  searchCount: number;
  downloadCount: number;
  items: Array<StudentActivityEvent & { repeatCount: number; timeLabel: string; cleanDetail: string }>;
}

interface StudentActivityModalProps {
  student: Student | null;
  events: StudentActivityEvent[];
  isLoading: boolean;
  error: string | null;
  onRefresh: (student: Student) => void;
  onClose: () => void;
}

export const StudentActivityModal: React.FC<StudentActivityModalProps> = React.memo(
  ({ student, events, isLoading, error, onRefresh, onClose }) => {
    const [activityFilter, setActivityFilter] = useState<'ALL' | 'OPENED' | 'SEARCH' | 'DOWNLOAD'>('ALL');
    const [activitySearchQuery, setActivitySearchQuery] = useState('');
    const [hideDashboardHops, setHideDashboardHops] = useState(true);
    const [expandedSessionIds, setExpandedSessionIds] = useState<Record<string, boolean>>({});
    const [sessionVisibleLimits, setSessionVisibleLimits] = useState<Record<string, number>>({});

    // Reset internal filter state cleanly whenever the selected student changes
    React.useEffect(() => {
      if (student) {
        setActivityFilter('ALL');
        setActivitySearchQuery('');
        setHideDashboardHops(true);
        setExpandedSessionIds({});
        setSessionVisibleLimits({});
      }
    }, [student?.usn]);

    // Auto-refresh live activity every 15s while modal is open
    React.useEffect(() => {
      if (!student) return;
      const timer = window.setInterval(() => {
        onRefresh(student);
      }, 15000);
      return () => window.clearInterval(timer);
    }, [student, onRefresh]);

    const activitySummary = useMemo(() => {
      const sessionSet = new Set<string>();
      const sectionCounts: Record<string, number> = {};
      const searchTerms: string[] = [];
      const seenSearches = new Set<string>();
      let downloadCount = 0;

      for (const ev of events) {
        const sKey = ev.sessionId || ev.timestamp.slice(0, 10);
        sessionSet.add(sKey);

        if (ev.section && ev.section !== 'Dashboard') {
          sectionCounts[ev.section] = (sectionCounts[ev.section] || 0) + 1;
        }

        if (ev.type === 'SEARCH') {
          const match = (ev.detail || '').match(/^Searched:\s*"(.+)"$/i);
          const term = (match ? match[1] : ev.detail || '').trim();
          const norm = term.toLowerCase();
          if (term && !seenSearches.has(norm) && searchTerms.length < 5) {
            seenSearches.add(norm);
            searchTerms.push(term);
          }
        } else if (ev.type === 'DOWNLOAD') {
          downloadCount++;
        }
      }

      const topSections = Object.entries(sectionCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3);

      return {
        sessionCount: sessionSet.size,
        topSections,
        searchTerms,
        downloadCount,
      };
    }, [events]);

    const filteredActivityEvents = useMemo(() => {
      const q = activitySearchQuery.trim().toLowerCase();
      return events.filter((ev) => {
        if (hideDashboardHops && activityFilter === 'ALL' && !q && ev.type === 'PAGE_OPEN' && ev.section === 'Dashboard') {
          return false;
        }
        if (activityFilter === 'OPENED' && ev.type !== 'PAGE_OPEN' && ev.type !== 'ITEM_OPEN') return false;
        if (activityFilter === 'SEARCH' && ev.type !== 'SEARCH') return false;
        if (activityFilter === 'DOWNLOAD' && ev.type !== 'DOWNLOAD') return false;
        if (q) {
          return (
            (ev.section || '').toLowerCase().includes(q) ||
            (ev.detail || '').toLowerCase().includes(q) ||
            (ev.type || '').toLowerCase().includes(q)
          );
        }
        return true;
      });
    }, [events, activityFilter, activitySearchQuery, hideDashboardHops]);

    const groupedActivitySessions = useMemo<GroupedSession[]>(() => {
      const rawGroups: Array<{
        id: string;
        device: string;
        startTime: string;
        endTime: string;
        searchCount: number;
        downloadCount: number;
        items: GroupedSession['items'];
      }> = [];
      const groupMap = new Map<string, number>();

      for (const ev of filteredActivityEvents) {
        const sKey = ev.sessionId || `day-${ev.timestamp.slice(0, 10)}`;
        let idx = groupMap.get(sKey);
        if (idx === undefined) {
          idx = rawGroups.length;
          groupMap.set(sKey, idx);
          rawGroups.push({
            id: sKey,
            device: ev.device || 'Web Browser',
            startTime: ev.timestamp,
            endTime: ev.timestamp,
            searchCount: 0,
            downloadCount: 0,
            items: [],
          });
        }

        const grp = rawGroups[idx];
        if (ev.timestamp < grp.startTime) grp.startTime = ev.timestamp;
        if (ev.timestamp > grp.endTime) grp.endTime = ev.timestamp;
        if (ev.type === 'SEARCH') grp.searchCount++;
        if (ev.type === 'DOWNLOAD') grp.downloadCount++;

        const cleanDetail =
          ev.type === 'PAGE_OPEN' && ev.detail === `Opened ${ev.section}`
            ? `Viewed ${ev.section}`
            : ev.detail;

        const prev = grp.items[grp.items.length - 1];
        if (prev && prev.type === ev.type && prev.section === ev.section && prev.cleanDetail === cleanDetail) {
          prev.repeatCount += 1;
        } else {
          grp.items.push({
            ...ev,
            cleanDetail,
            timeLabel: formatIstTime(ev.timestamp),
            repeatCount: 1,
          });
        }
      }

      return rawGroups.map((grp) => {
        const dateLabel = formatIstDate(grp.endTime);
        const startClock = formatIstTime(grp.startTime);
        const endClock = formatIstTime(grp.endTime);
        return {
          id: grp.id,
          device: grp.device,
          dateLabel,
          timeSpan: startClock === endClock ? startClock : `${startClock} – ${endClock}`,
          searchCount: grp.searchCount,
          downloadCount: grp.downloadCount,
          items: grp.items,
        };
      });
    }, [filteredActivityEvents]);

    if (!student) return null;

    const hasActiveFilter = activityFilter !== 'ALL' || Boolean(activitySearchQuery.trim());

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/55 dark:bg-black/75 backdrop-blur-[3px]"
        onClick={onClose}
      >
        <div
          className="w-full max-w-4xl h-[84dvh] sm:h-[640px] max-h-[90dvh] bg-white dark:bg-[#0E0E14] border border-slate-200 dark:border-[#262632] rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 flex flex-col gap-3 sm:gap-4 overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header (Fixed Height) */}
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-[#222228] flex-shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center flex-shrink-0">
                <Activity className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-black text-sm sm:text-base text-slate-900 dark:text-white flex items-center gap-2 truncate">
                  <span className="truncate">{student.name}</span>
                  <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#1C1C26] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#2A2A36] flex-shrink-0">
                    {student.usn}
                  </span>
                </h3>
                <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 truncate">
                  Recorded portal opens, searches, and file downloads
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button
                type="button"
                onClick={() => onRefresh(student)}
                disabled={isLoading}
                className="p-2 rounded-xl border border-slate-200 dark:border-[#262632] hover:bg-slate-100 dark:hover:bg-[#1A1A24] text-slate-600 dark:text-slate-300 transition-colors cursor-pointer disabled:opacity-50"
                title="Refresh student activity"
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-indigo-500' : ''}`} />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1A1A24] transition-colors cursor-pointer"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Overview Strip (Stable Fixed Height even during loading/empty) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 flex-shrink-0">
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#13131B] border border-slate-200/80 dark:border-[#22222E]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Sessions</span>
              <span className="text-sm font-black text-slate-900 dark:text-white">
                {isLoading ? '—' : activitySummary.sessionCount}
              </span>
              <span className="text-[10px] text-slate-500 ml-1">recorded</span>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#13131B] border border-slate-200/80 dark:border-[#22222E]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Downloads</span>
              <span className="text-sm font-black text-emerald-600 dark:text-emerald-400">
                {isLoading ? '—' : activitySummary.downloadCount}
              </span>
              <span className="text-[10px] text-slate-500 ml-1">files</span>
            </div>
            <div className="col-span-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#13131B] border border-slate-200/80 dark:border-[#22222E] min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                {activitySummary.searchTerms.length > 0 ? 'Recent Searches (click to filter)' : 'Top Sections'}
              </span>
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {isLoading ? (
                  <span className="text-[11px] text-slate-400">Loading...</span>
                ) : activitySummary.searchTerms.length > 0 ? (
                  activitySummary.searchTerms.map((term) => (
                    <button
                      key={term}
                      type="button"
                      onClick={() => {
                        setActivityFilter('ALL');
                        setActivitySearchQuery(term);
                      }}
                      className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors cursor-pointer whitespace-nowrap flex-shrink-0 max-w-[110px] truncate"
                      title={`Filter by "${term}"`}
                    >
                      &ldquo;{term}&rdquo;
                    </button>
                  ))
                ) : activitySummary.topSections.length > 0 ? (
                  activitySummary.topSections.map(([sec, count]) => (
                    <span
                      key={sec}
                      className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/40 whitespace-nowrap flex-shrink-0"
                    >
                      {sec} ({count})
                    </span>
                  ))
                ) : (
                  <span className="text-[11px] text-slate-400">No sections yet</span>
                )}
              </div>
            </div>
          </div>

          {/* Filters & Search Toolbar (Fixed Layout) */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 flex-shrink-0">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0">
              {(['ALL', 'OPENED', 'SEARCH', 'DOWNLOAD'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActivityFilter(tab)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    activityFilter === tab
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-[#1A1A24] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#242432]'
                  }`}
                >
                  {tab === 'ALL'
                    ? `All (${events.length})`
                    : tab === 'OPENED'
                      ? 'Opened'
                      : tab === 'SEARCH'
                        ? 'Searched'
                        : 'Downloads'}
                </button>
              ))}

              <button
                type="button"
                disabled={activityFilter !== 'ALL' || Boolean(activitySearchQuery.trim())}
                onClick={() => setHideDashboardHops((v) => !v)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold whitespace-nowrap border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  hideDashboardHops
                    ? 'bg-purple-50 dark:bg-purple-950/30 text-[#8048A8] dark:text-[#D1A7FF] border-purple-200 dark:border-purple-800/40'
                    : 'bg-white dark:bg-[#16161E] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-[#262632]'
                }`}
                title="Hide repetitive Dashboard navigation hops"
              >
                {hideDashboardHops ? 'Clean View' : 'Show All Hops'}
              </button>
            </div>

            <div className="relative w-full sm:w-52 flex-shrink-0">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={activitySearchQuery}
                onChange={(e) => setActivitySearchQuery(e.target.value)}
                placeholder="Filter activity..."
                className="w-full pl-8 pr-7 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A34] bg-slate-50 dark:bg-[#14141B] text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
              {activitySearchQuery && (
                <button
                  type="button"
                  onClick={() => setActivitySearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  title="Clear filter"
                >
                  <XCircle className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Scrollable Session-Grouped Timeline (Takes remaining fixed space) */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2.5 pr-1">
            {isLoading ? (
              <div className="h-full flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
                <RefreshCw className="w-5 h-5 animate-spin text-indigo-500" />
                <span>Loading activity timeline...</span>
              </div>
            ) : error ? (
              <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/40 text-rose-700 dark:text-rose-300 text-xs">
                {error}
              </div>
            ) : groupedActivitySessions.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center space-y-1.5 px-4">
                <Activity className="w-8 h-8 text-slate-300 dark:text-slate-700" />
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {events.length > 0 ? 'No matching activity events' : 'No activity events recorded yet'}
                </p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 max-w-sm">
                  {events.length > 0
                    ? 'Try clearing your filter or switching to "Show All Hops".'
                    : 'Student activity saves locally and uploads automatically after 2 minutes of inactivity or at session end.'}
                </p>
              </div>
            ) : (
              groupedActivitySessions.map((session, sIdx) => {
                const isExpanded =
                  expandedSessionIds[session.id] !== undefined
                    ? expandedSessionIds[session.id]
                    : hasActiveFilter || sIdx === 0;

                const visibleLimit = sessionVisibleLimits[session.id] || 20;
                const visibleItems = session.items.slice(0, visibleLimit);
                const hiddenCount = session.items.length - visibleItems.length;

                return (
                  <div
                    key={session.id}
                    className="rounded-2xl border border-slate-200/90 dark:border-[#242432] bg-slate-50/60 dark:bg-[#12121A] overflow-hidden"
                  >
                    {/* Collapsible Session Header */}
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedSessionIds((prev) => ({
                          ...prev,
                          [session.id]: !isExpanded,
                        }))
                      }
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white dark:bg-[#171722] hover:bg-slate-50 dark:hover:bg-[#1C1C29] transition-colors text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          {session.dateLabel} • {session.timeSpan}
                        </span>
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#222230] text-slate-600 dark:text-slate-300">
                          {session.device}
                        </span>
                        {sIdx === 0 && (
                          <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                            Latest
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-shrink-0">
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 hidden sm:inline">
                          {session.items.length} action{session.items.length === 1 ? '' : 's'}
                          {session.searchCount > 0 ? ` • ${session.searchCount} search` : ''}
                          {session.downloadCount > 0 ? ` • ${session.downloadCount} dl` : ''}
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 text-slate-400 transition-transform duration-150 ${
                            isExpanded ? 'rotate-180 text-indigo-500' : ''
                          }`}
                        />
                      </div>
                    </button>

                    {/* Compact Timeline Rows */}
                    {isExpanded && (
                      <div className="divide-y divide-slate-200/60 dark:divide-[#1E1E2B] border-t border-slate-200/70 dark:border-[#222230]">
                        {visibleItems.map((ev) => {
                          const badgeStyle =
                            ev.type === 'DOWNLOAD'
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/40'
                              : ev.type === 'SEARCH'
                                ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/40'
                                : ev.type === 'ITEM_OPEN'
                                  ? 'bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800/40'
                                  : 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800/40';
                          const typeLabel =
                            ev.type === 'DOWNLOAD'
                              ? 'Downloaded'
                              : ev.type === 'SEARCH'
                                ? 'Searched'
                                : ev.type === 'ITEM_OPEN'
                                  ? 'Opened'
                                  : 'Page';

                          return (
                            <div
                              key={ev.id}
                              className="px-3.5 py-2 flex items-center justify-between gap-2.5 text-xs hover:bg-white/80 dark:hover:bg-[#171722]/80"
                            >
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full border flex-shrink-0 w-[72px] text-center ${badgeStyle}`}
                                >
                                  {typeLabel}
                                </span>
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white dark:bg-[#1B1B26] text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-[#2A2A38] flex-shrink-0 hidden sm:inline">
                                  {ev.section}
                                </span>
                                <span
                                  className="text-slate-800 dark:text-slate-200 font-medium truncate"
                                  title={`${ev.section}: ${ev.cleanDetail}`}
                                >
                                  {ev.cleanDetail}
                                </span>
                                {ev.repeatCount > 1 && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-slate-200/80 dark:bg-[#252534] text-slate-700 dark:text-slate-300 flex-shrink-0">
                                    &times;{ev.repeatCount}
                                  </span>
                                )}
                              </div>

                              <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono whitespace-nowrap flex-shrink-0">
                                {ev.timeLabel}
                              </span>
                            </div>
                          );
                        })}

                        {hiddenCount > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setSessionVisibleLimits((prev) => ({
                                ...prev,
                                [session.id]: visibleLimit + 30,
                              }))
                            }
                            className="w-full py-2 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50/60 dark:hover:bg-indigo-950/20 transition-colors cursor-pointer"
                          >
                            Show {Math.min(hiddenCount, 30)} more ({hiddenCount} remaining)
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Footer (Fixed Height) */}
          <div className="pt-3 border-t border-slate-200/80 dark:border-[#222228] flex items-center justify-between text-[11px] text-slate-400 flex-shrink-0">
            <span>
              {groupedActivitySessions.length} session{groupedActivitySessions.length === 1 ? '' : 's'} • {filteredActivityEvents.length} shown ({events.length} total)
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E1E26] transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }
);
