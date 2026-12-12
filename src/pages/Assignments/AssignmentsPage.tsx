import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  ExternalLink,
  FileText,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { SemesterSelector } from '../../components/marks/SemesterSelector';
import { ALL_SEMESTERS } from '../../config/sheetsConfig';
import { ThemeToggle } from '../../components/common/ThemeToggle';
import { NotificationBell } from '../../components/common/NotificationBell';
import { Button } from '../../components/ui/Button';
import { LoadingState } from '../../components/common/LoadingState';
import { ROUTES } from '../../utils/constants';
import { activityService } from '../../services/activityService';
import { assignmentsService } from '../../services/assignmentsService';
import { AssignmentItem } from '../../types/assignments';

type DeadlineFilter = 'ALL' | 'UPCOMING' | 'DUE_SOON' | 'PAST_DUE';

const toISODateLocal = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const getDaysDiff = (iso: string, todayIso: string): number | null => {
  const m1 = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const m2 = todayIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m1 || !m2) return null;
  const d1 = new Date(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3])).getTime();
  const d2 = new Date(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3])).getTime();
  return Math.round((d1 - d2) / (1000 * 60 * 60 * 24));
};

const formatDisplayDate = (iso: string): string => {
  if (!iso) return 'No deadline set';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

export const AssignmentsPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [selectedSemester, setSelectedSemester] = useState<number>(() => {
    return user?.current_semester || 3;
  });

  const availableSemesters = ALL_SEMESTERS;

  const [assignments, setAssignments] = useState<AssignmentItem[]>(() =>
    assignmentsService.getCachedAssignments(selectedSemester) || []
  );
  const [isLoading, setIsLoading] = useState<boolean>(
    () => !assignmentsService.hasCachedAssignments(selectedSemester)
  );
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<DeadlineFilter>('ALL');
  const [selectedSubject, setSelectedSubject] = useState<string>('ALL');

  const todayIso = useMemo(() => toISODateLocal(new Date()), []);

  const loadAssignments = async (sem: number, forceRefresh: boolean = false) => {
    if (!forceRefresh) {
      const cached = assignmentsService.getCachedAssignments(sem);
      if (cached) {
        setAssignments(cached);
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }
    }

    if (forceRefresh) setIsRefreshing(true);
    else if (assignments.length === 0) setIsLoading(true);

    try {
      const res = await assignmentsService.fetchSemesterAssignments(sem, forceRefresh);
      setAssignments(res.success && res.data ? res.data : []);
    } catch (err) {
      console.warn('Failed to load assignments:', err);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    setSelectedSubject('ALL');
    setStatusFilter('ALL');
    void loadAssignments(selectedSemester, false);
  }, [selectedSemester]);

  useEffect(() => {
    if (searchQuery.trim()) {
      activityService.trackSearch('Assignments & Deadlines', searchQuery);
    }
  }, [searchQuery]);

  const subjectOptions = useMemo(() => {
    const set = new Set<string>();
    assignments.forEach((a) => {
      if (a.subject && a.subject.trim()) set.add(a.subject.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [assignments]);

  const statusCounts = useMemo(() => {
    let upcoming = 0;
    let dueSoon = 0;
    let pastDue = 0;
    for (const a of assignments) {
      const diff = getDaysDiff(a.deadline, todayIso);
      if (diff === null || diff >= 0) {
        upcoming++;
        if (diff !== null && diff <= 3) dueSoon++;
      } else {
        pastDue++;
      }
    }
    return { ALL: assignments.length, UPCOMING: upcoming, DUE_SOON: dueSoon, PAST_DUE: pastDue };
  }, [assignments, todayIso]);

  const filteredAssignments = useMemo(() => {
    let list = [...assignments];

    if (selectedSubject !== 'ALL') {
      list = list.filter((a) => a.subject.trim().toLowerCase() === selectedSubject.toLowerCase());
    }

    if (statusFilter !== 'ALL') {
      list = list.filter((a) => {
        const diff = getDaysDiff(a.deadline, todayIso);
        if (statusFilter === 'UPCOMING') return diff === null || diff >= 0;
        if (statusFilter === 'DUE_SOON') return diff !== null && diff >= 0 && diff <= 3;
        if (statusFilter === 'PAST_DUE') return diff !== null && diff < 0;
        return true;
      });
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          a.subject.toLowerCase().includes(q) ||
          (a.details || '').toLowerCase().includes(q) ||
          (a.documentRef || '').toLowerCase().includes(q) ||
          a.deadline.toLowerCase().includes(q)
      );
    }

    // Upcoming nearest first, then undated, then past due most-recent first
    return list.sort((a, b) => {
      const dA = getDaysDiff(a.deadline, todayIso);
      const dB = getDaysDiff(b.deadline, todayIso);
      const bucketA = dA === null ? 1 : dA >= 0 ? 0 : 2;
      const bucketB = dB === null ? 1 : dB >= 0 ? 0 : 2;
      if (bucketA !== bucketB) return bucketA - bucketB;
      if (bucketA === 0 && dA !== null && dB !== null) return dA - dB;
      if (bucketA === 2 && dA !== null && dB !== null) return dB - dA;
      return a.name.localeCompare(b.name);
    });
  }, [assignments, selectedSubject, statusFilter, searchQuery, todayIso]);

  const handleOpenDocument = (item: AssignmentItem) => {
    const doc = (item.documentRef || '').trim();
    if (!doc) return;
    activityService.trackItemOpen('Assignments Document', `${item.name} -> ${doc}`);
    if (/^https?:\/\//i.test(doc)) {
      window.open(doc, '_blank', 'noopener,noreferrer');
      return;
    }
    navigate(
      `${ROUTES.SEMESTER_DATA}?sem=${item.semester || selectedSemester}&q=${encodeURIComponent(doc)}&open=1`
    );
  };

  return (
    <div className="min-h-screen bg-transparent text-slate-900 dark:text-slate-100 flex flex-col justify-between transition-colors duration-200">
      {/* Top Sticky Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#000000]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#222228] px-3 sm:px-6 transition-colors duration-200">
        <div className="max-w-6xl mx-auto h-14 sm:h-[60px] flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-1.5 sm:gap-3 flex-shrink-0 min-w-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate(ROUTES.DASHBOARD)}
              leftIcon={<ArrowLeft className="w-4 h-4" />}
              className="hidden sm:inline-flex px-2 sm:px-3 text-xs flex-shrink-0 min-h-[36px]"
            >
              <span>Dashboard</span>
            </Button>
            <div className="hidden sm:block h-4 w-px bg-slate-200 dark:bg-zinc-800 flex-shrink-0" />

            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-slate-900 dark:bg-[#16161B] border border-slate-700/50 dark:border-[#8048A8]/40 flex items-center justify-center text-[#F8D299] shadow-sm flex-shrink-0">
                <ClipboardList className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#F8D299]" />
              </div>
              <div>
                <h1 className="hidden lg:block text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-tight truncate">
                  Assignments &amp; Deadlines
                </h1>
              </div>
            </div>
          </div>

          {/* Search Bar */}
          <div className="relative flex-1 min-w-0 max-w-xs sm:max-w-md mx-1 sm:mx-3">
            <div className="relative flex items-center min-w-0">
              <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400 dark:text-zinc-400 absolute left-3 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search assignment, subject, due date..."
                className="w-full min-w-0 pl-8 sm:pl-9 pr-8 py-1.5 sm:py-2 text-xs sm:text-sm rounded-full bg-slate-50 dark:bg-[#151621] border border-slate-200 dark:border-[#282A3A] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#8048A8]/40 focus:border-[#8048A8] transition-all shadow-sm"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 p-0.5 rounded-full hover:bg-slate-200 dark:hover:bg-zinc-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => void loadAssignments(selectedSemester, true)}
              disabled={isRefreshing}
              className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl border border-slate-200 dark:border-[#282A3A] hover:bg-slate-100 dark:hover:bg-[#1E202E] text-slate-700 dark:text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
              title="Refresh assignments"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#8048A8]' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <NotificationBell />
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto w-full px-3 sm:px-6 py-4 sm:py-6 pb-24 sm:pb-8 flex-1 space-y-4 sm:space-y-5">
        <SemesterSelector
          currentSemester={selectedSemester}
          availableSemesters={availableSemesters}
          onSelectSemester={(sem) => {
            if (sem !== selectedSemester) {
              activityService.trackItemOpen('Assignments & Deadlines', `Switched to Semester ${sem}`);
            }
            setSelectedSemester(sem);
          }}
          label="SELECT SEMESTER"
          badgeText={`${assignments.length} Assignment${assignments.length === 1 ? '' : 's'}`}
        />

        {isLoading ? (
          <div className="py-20 flex justify-center">
            <LoadingState message={`Loading Semester ${selectedSemester} assignments...`} />
          </div>
        ) : assignments.length === 0 ? (
          <div className="p-8 sm:p-12 rounded-2xl border border-dashed border-slate-300 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] shadow-[0_4px_20px_rgba(0,0,0,0.08)] dark:shadow-[0_8px_30px_rgba(0,0,0,0.6)] dark:ring-1 dark:ring-white/[0.07] text-center max-w-xl mx-auto">
            <div className="w-14 h-14 rounded-2xl bg-slate-100 dark:bg-[#1E202E] border border-slate-200 dark:border-[#2C2E40] flex items-center justify-center mx-auto mb-3">
              <ClipboardList className="w-7 h-7 text-[#8048A8] dark:text-[#D1A7FF]" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1">
              No assignments posted for Semester {selectedSemester}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Assignments, submission deadlines, and linked documents will appear here once added by Admin.
            </p>
          </div>
        ) : (
          <>
            {/* Status Filter Pills */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {(
                  [
                    { key: 'ALL', label: 'All' },
                    { key: 'UPCOMING', label: 'Upcoming' },
                    { key: 'DUE_SOON', label: 'Due Soon (≤ 3d)' },
                    { key: 'PAST_DUE', label: 'Past Due' },
                  ] as Array<{ key: DeadlineFilter; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStatusFilter(tab.key)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors whitespace-nowrap cursor-pointer ${
                      statusFilter === tab.key
                        ? 'bg-[#8048A8] text-white border-[#8048A8]'
                        : 'bg-white dark:bg-[#151621] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#282A3A] hover:border-[#8048A8]/50'
                    }`}
                  >
                    {tab.label} ({statusCounts[tab.key]})
                  </button>
                ))}
              </div>

              {subjectOptions.length > 1 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setSelectedSubject('ALL')}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border whitespace-nowrap cursor-pointer transition-colors ${
                      selectedSubject === 'ALL'
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                        : 'bg-white dark:bg-[#151621] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#282A3A]'
                    }`}
                  >
                    All Subjects
                  </button>
                  {subjectOptions.map((subj) => (
                    <button
                      key={subj}
                      type="button"
                      onClick={() => setSelectedSubject(subj)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border whitespace-nowrap cursor-pointer transition-colors ${
                        selectedSubject === subj
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                          : 'bg-white dark:bg-[#151621] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#282A3A]'
                      }`}
                    >
                      {subj}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {filteredAssignments.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] text-center space-y-2">
                <Search className="w-7 h-7 text-slate-400 mx-auto" />
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  No assignments matched your filters
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedSubject('ALL');
                    setStatusFilter('ALL');
                  }}
                  className="px-4 py-1.5 rounded-xl bg-[#8048A8] text-white text-xs font-bold cursor-pointer"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {filteredAssignments.map((item) => {
                  const diff = getDaysDiff(item.deadline, todayIso);
                  const isPastDue = diff !== null && diff < 0;
                  const isDueToday = diff === 0;
                  const isDueTomorrow = diff === 1;
                  const isDueSoon = diff !== null && diff > 1 && diff <= 3;

                  const badge = (() => {
                    if (isPastDue) {
                      return {
                        label: 'Past Due',
                        cls: 'bg-slate-100 dark:bg-[#1E1E28] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-[#2C2C38]',
                        icon: <CheckCircle2 className="w-3 h-3" />,
                      };
                    }
                    if (isDueToday) {
                      return {
                        label: 'Due Today',
                        cls: 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/50',
                        icon: <AlertCircle className="w-3 h-3" />,
                      };
                    }
                    if (isDueTomorrow) {
                      return {
                        label: 'Due Tomorrow',
                        cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/50',
                        icon: <Clock className="w-3 h-3" />,
                      };
                    }
                    if (isDueSoon && diff !== null) {
                      return {
                        label: `${diff} days left`,
                        cls: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/40',
                        icon: <Clock className="w-3 h-3" />,
                      };
                    }
                    if (diff !== null) {
                      return {
                        label: `${diff} days left`,
                        cls: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/40',
                        icon: <Clock className="w-3 h-3" />,
                      };
                    }
                    return null;
                  })();

                  return (
                    <div
                      key={item.id}
                      className={`rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-3.5 transition-all shadow-card dark:shadow-card-dark ${
                        isPastDue
                          ? 'bg-slate-50/80 dark:bg-[#0D0D12]/80 border-slate-200/70 dark:border-[#1E1E26] opacity-80'
                          : 'bg-white/95 dark:bg-[#11121A]/95 border-slate-200/90 dark:border-[#242534] hover:border-[#8048A8]/60'
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-50 dark:bg-purple-950/50 text-[#8048A8] dark:text-[#D1A7FF] border border-purple-200/80 dark:border-purple-800/40">
                            <BookOpen className="w-3 h-3" />
                            <span>{item.subject || 'General'}</span>
                          </span>

                          {badge && (
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${badge.cls}`}
                            >
                              {badge.icon}
                              <span>{badge.label}</span>
                            </span>
                          )}
                        </div>

                        <div>
                          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                            {item.name}
                          </h3>
                          <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                            <Calendar className="w-3.5 h-3.5 text-[#8048A8] dark:text-[#D1A7FF]" />
                            <span>Deadline: {formatDisplayDate(item.deadline)}</span>
                          </p>
                        </div>

                        {item.details && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line bg-slate-50/90 dark:bg-[#171824] border border-slate-200/70 dark:border-[#242638] rounded-xl p-3">
                            {item.details}
                          </p>
                        )}
                      </div>

                      {item.documentRef && (
                        <div className="pt-2 border-t border-slate-100 dark:border-[#1E1E2B]">
                          <button
                            type="button"
                            onClick={() => handleOpenDocument(item)}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-[#8048A8]/10 hover:bg-[#8048A8] text-[#8048A8] dark:text-[#D1A7FF] hover:text-white border border-[#8048A8]/30 text-xs font-bold transition-all cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span className="truncate max-w-[240px]">
                              Open in Semester Data ({item.documentRef})
                            </span>
                            <ExternalLink className="w-3 h-3 flex-shrink-0" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};

export default AssignmentsPage;
