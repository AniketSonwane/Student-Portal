import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  RefreshCw,
  Search,
  Sparkles,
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
import { academicCalendarService } from '../../services/academicCalendarService';
import { AcademicCalendarEvent, AcademicEventCategory } from '../../types/academicCalendar';

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const CATEGORY_STYLES: Record<
  AcademicEventCategory,
  { badge: string; dot: string; chip: string }
> = {
  Exam: {
    badge: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20',
    dot: 'bg-rose-500',
    chip: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  },
  Holiday: {
    badge: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
    dot: 'bg-emerald-500',
    chip: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  Academic: {
    badge: 'bg-[#8048A8]/10 text-[#8048A8] dark:text-[#D1A7FF] border-[#8048A8]/25',
    dot: 'bg-[#8048A8] dark:bg-[#D1A7FF]',
    chip: 'bg-[#8048A8]/15 text-[#8048A8] dark:text-[#D1A7FF]',
  },
  Practical: {
    badge: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/20',
    dot: 'bg-cyan-500',
    chip: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
  },
  Deadline: {
    badge: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
    dot: 'bg-amber-500',
    chip: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  Event: {
    badge: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20',
    dot: 'bg-blue-500',
    chip: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  },
};

const toISODate = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const AcademicCalendarPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [selectedSemester, setSelectedSemester] = useState<number>(() => {
    return user?.current_semester || 3;
  });

  const availableSemesters = ALL_SEMESTERS;

  const [events, setEvents] = useState<AcademicCalendarEvent[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | AcademicEventCategory>('ALL');

  const todayIso = useMemo(() => toISODate(new Date()), []);
  const [viewMonth, setViewMonth] = useState<Date>(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedDateIso, setSelectedDateIso] = useState<string>(todayIso);

  const loadCalendar = async (sem: number, forceRefresh: boolean = false) => {
    if (forceRefresh) setIsRefreshing(true);
    else if (events.length === 0) setIsLoading(true);

    try {
      const merged = await academicCalendarService.fetchMergedSemesterCalendar(sem, forceRefresh);
      setEvents(merged);

      // Snap calendar month cleanly if current month has no events in this semester
      if (merged.length > 0 && !forceRefresh) {
        const curMonthKey = `${viewMonth.getFullYear()}-${String(viewMonth.getMonth() + 1).padStart(2, '0')}`;
        const hasInCurrentMonth = merged.some(
          (ev) => ev.date.startsWith(curMonthKey) || (ev.endDate && ev.endDate.startsWith(curMonthKey))
        );
        if (!hasInCurrentMonth) {
          const nextOrFirst = merged.find((ev) => (ev.endDate || ev.date) >= todayIso) || merged[0];
          const [y, m] = nextOrFirst.date.split('-').map(Number);
          if (!isNaN(y) && !isNaN(m)) {
            setViewMonth(new Date(y, m - 1, 1));
          }
        }
      }
    } catch (err) {
      console.warn('Failed to load academic calendar:', err);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadCalendar(selectedSemester, false);
  }, [selectedSemester]);

  useEffect(() => {
    if (searchQuery.trim()) {
      activityService.trackSearch('Academic Calendar', searchQuery);
    }
  }, [searchQuery]);

  const filteredEvents = useMemo(() => {
    let list = events;
    if (categoryFilter !== 'ALL') {
      list = list.filter((e) => e.category === categoryFilter);
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (e) =>
          e.title.toLowerCase().includes(q) ||
          e.category.toLowerCase().includes(q) ||
          e.formattedDate.toLowerCase().includes(q) ||
          (e.description || '').toLowerCase().includes(q) ||
          (e.subjectCode || '').toLowerCase().includes(q) ||
          (e.venue || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [events, categoryFilter, searchQuery]);

  // Build map of ISO Date -> matching events for fast calendar lookup
  const eventsByDate = useMemo(() => {
    const map = new Map<string, AcademicCalendarEvent[]>();
    const addToDate = (iso: string, ev: AcademicCalendarEvent) => {
      const existing = map.get(iso);
      if (existing) existing.push(ev);
      else map.set(iso, [ev]);
    };

    filteredEvents.forEach((ev) => {
      if (!ev.endDate || ev.endDate === ev.date) {
        addToDate(ev.date, ev);
        return;
      }
      const [sy, sm, sd] = ev.date.split('-').map(Number);
      const [ey, em, ed] = ev.endDate.split('-').map(Number);
      const cur = new Date(sy, sm - 1, sd);
      const end = new Date(ey, em - 1, ed);
      let guard = 0;
      while (cur <= end && guard < 45) {
        addToDate(toISODate(cur), ev);
        cur.setDate(cur.getDate() + 1);
        guard++;
      }
    });
    return map;
  }, [filteredEvents]);

  // Month grid cells (6 rows max, padded with leading/trailing empty days)
  const calendarCells = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const startWeekday = firstDay.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: Array<{ day: number | null; iso: string | null }> = [];
    for (let i = 0; i < startWeekday; i++) {
      cells.push({ day: null, iso: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, iso });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ day: null, iso: null });
    }
    return cells;
  }, [viewMonth]);

  const selectedDayEvents = useMemo(() => {
    return eventsByDate.get(selectedDateIso) || [];
  }, [eventsByDate, selectedDateIso]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: events.length };
    events.forEach((e) => {
      counts[e.category] = (counts[e.category] || 0) + 1;
    });
    return counts;
  }, [events]);

  const monthLabel = viewMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const selectedDayDisplay = useMemo(() => {
    const [y, m, d] = selectedDateIso.split('-').map(Number);
    if (!y || !m || !d) return selectedDateIso;
    return new Date(y, m - 1, d).toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }, [selectedDateIso]);

  return (
    <div className="min-h-screen bg-transparent text-slate-900 dark:text-slate-100 flex flex-col justify-between transition-colors duration-200">
      {/* Sticky Header Bar (Matches SemesterDataPage layout) */}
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
                <CalendarRange className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#F8D299]" />
              </div>
              <h1 className="hidden lg:block text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-tight truncate">
                Academic Calendar
              </h1>
            </div>
          </div>

          {/* Center: Search Bar matching SemesterDataPage */}
          <div className="relative flex-1 min-w-0 max-w-xs sm:max-w-md mx-1 sm:mx-3">
            <div className="relative flex items-center min-w-0">
              <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400 dark:text-zinc-400 absolute left-3 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search dates, exams, holidays..."
                className="w-full min-w-0 pl-8 sm:pl-9 pr-8 py-1.5 sm:py-2 text-xs sm:text-sm rounded-full bg-slate-50 dark:bg-[#151621] border border-slate-200 dark:border-[#282A3A] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#8048A8]/40 focus:border-[#8048A8] transition-all shadow-sm"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 p-0.5 rounded-full hover:bg-slate-200 dark:hover:bg-zinc-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Right Header Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => loadCalendar(selectedSemester, true)}
              disabled={isRefreshing}
              className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl border border-slate-200 dark:border-[#282A3A] hover:bg-slate-100 dark:hover:bg-[#1E202E] text-slate-700 dark:text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
              title="Refresh academic calendar"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#8048A8]' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <NotificationBell />
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Main Content Area (Matches SemesterDataPage) */}
      <main className="max-w-6xl mx-auto w-full px-3 sm:px-6 py-4 sm:py-6 pb-24 sm:pb-8 flex-1 space-y-4 sm:space-y-6">
        {/* Semester Selector */}
        <SemesterSelector
          currentSemester={selectedSemester}
          availableSemesters={availableSemesters}
          onSelectSemester={(sem) => {
            if (sem !== selectedSemester) {
              activityService.trackItemOpen('Academic Calendar', `Switched to Semester ${sem}`);
            }
            setSelectedSemester(sem);
          }}
          label="SELECT SEMESTER"
          badgeText={`${events.length} Date${events.length === 1 ? '' : 's'} in Sem ${selectedSemester}`}
        />

        {isLoading ? (
          <div className="py-20 flex justify-center">
            <LoadingState message="Loading academic calendar & exam dates..." />
          </div>
        ) : (
          <div className="space-y-5">
            {/* Category Filter Chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {(['ALL', 'Academic', 'Exam', 'Holiday', 'Practical', 'Deadline', 'Event'] as const).map(
                (cat) => {
                  const count = categoryCounts[cat] || 0;
                  const active = categoryFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap border transition-colors cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white dark:bg-white dark:text-black border-slate-900 dark:border-white shadow-xs'
                          : 'bg-white dark:bg-[#151621] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#2A2B3D] hover:border-[#8048A8]/50'
                      }`}
                    >
                      {cat === 'ALL' ? `All (${count})` : `${cat} (${count})`}
                    </button>
                  );
                }
              )}
            </div>

            {/* Interactive Month Calendar + Selected Date Panel */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              {/* Calendar Card */}
              <div className="lg:col-span-8 rounded-2xl border border-slate-200/90 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] p-4 sm:p-5 shadow-[0_4px_20px_rgba(0,0,0,0.08)] dark:shadow-[0_8px_30px_rgba(0,0,0,0.6)] dark:ring-1 dark:ring-white/[0.07] space-y-3.5">
                {/* Month Controls */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                      {monthLabel}
                    </h2>
                  </div>

                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const t = new Date();
                        setViewMonth(new Date(t.getFullYear(), t.getMonth(), 1));
                        setSelectedDateIso(toISODate(t));
                      }}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-purple-50 dark:bg-purple-950/40 text-[#8048A8] dark:text-[#D1A7FF] border border-purple-200 dark:border-purple-800/40 hover:bg-purple-100 dark:hover:bg-purple-950/60 transition-colors cursor-pointer"
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setViewMonth(
                          (prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1)
                        )
                      }
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-[#2A2B3D] hover:bg-slate-100 dark:hover:bg-[#1E202E] text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                      aria-label="Previous month"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setViewMonth(
                          (prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1)
                        )
                      }
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-[#2A2B3D] hover:bg-slate-100 dark:hover:bg-[#1E202E] text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                      aria-label="Next month"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Weekday Header */}
                <div className="grid grid-cols-7 gap-1 text-center">
                  {WEEKDAY_LABELS.map((w, idx) => (
                    <div
                      key={w}
                      className={`text-[10px] sm:text-[11px] font-bold uppercase tracking-wider py-1 ${
                        idx === 0
                          ? 'text-rose-500 dark:text-rose-400'
                          : 'text-slate-400 dark:text-zinc-500'
                      }`}
                    >
                      {w}
                    </div>
                  ))}
                </div>

                {/* Days Grid */}
                <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                  {calendarCells.map((cell, idx) => {
                    if (!cell.day || !cell.iso) {
                      return <div key={`empty-${idx}`} className="h-12 sm:h-16 rounded-xl" />;
                    }
                    const dayEvents = eventsByDate.get(cell.iso) || [];
                    const isTodayCell = cell.iso === todayIso;
                    const isSelectedCell = cell.iso === selectedDateIso;
                    const isSunday = idx % 7 === 0;

                    return (
                      <button
                        key={cell.iso}
                        type="button"
                        onClick={() => setSelectedDateIso(cell.iso!)}
                        className={`h-12 sm:h-16 p-1 sm:p-1.5 rounded-xl border text-left flex flex-col justify-between transition-all cursor-pointer relative ${
                          isSelectedCell
                            ? 'bg-purple-50 dark:bg-purple-950/35 border-[#8048A8] ring-1 ring-[#8048A8]/40'
                            : isTodayCell
                            ? 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-400/70 dark:border-amber-600/60'
                            : dayEvents.length > 0
                            ? 'bg-slate-50/90 dark:bg-[#1A1B28] border-slate-200 dark:border-[#2C2E40] hover:border-[#8048A8]/50'
                            : 'bg-white/60 dark:bg-[#12131C] border-slate-100 dark:border-[#1E202C] hover:border-slate-300 dark:hover:border-[#2E3042]'
                        }`}
                      >
                        <div className="flex items-center justify-between w-full">
                          <span
                            className={`text-[11px] sm:text-xs font-bold leading-none ${
                              isSelectedCell
                                ? 'text-[#8048A8] dark:text-[#D1A7FF]'
                                : isTodayCell
                                ? 'text-amber-700 dark:text-amber-300'
                                : isSunday
                                ? 'text-rose-500 dark:text-rose-400'
                                : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {cell.day}
                          </span>
                          {dayEvents.length > 0 && (
                            <span className="text-[9px] font-extrabold px-1 rounded bg-slate-200/80 dark:bg-[#252738] text-slate-700 dark:text-slate-200 sm:hidden">
                              {dayEvents.length}
                            </span>
                          )}
                        </div>

                        {/* Mobile dots / Desktop mini pill preview */}
                        {dayEvents.length > 0 && (
                          <div className="w-full space-y-0.5 overflow-hidden">
                            <div className="flex sm:hidden items-center gap-0.5 flex-wrap">
                              {dayEvents.slice(0, 3).map((ev) => (
                                <span
                                  key={ev.id}
                                  className={`w-1.5 h-1.5 rounded-full ${CATEGORY_STYLES[ev.category].dot}`}
                                />
                              ))}
                            </div>
                            <div className="hidden sm:flex flex-col gap-0.5">
                              {dayEvents.slice(0, 2).map((ev) => (
                                <span
                                  key={ev.id}
                                  className={`block truncate text-[9px] font-bold px-1 py-0.2 rounded ${CATEGORY_STYLES[ev.category].chip}`}
                                >
                                  {ev.isExam && ev.subjectCode ? ev.subjectCode : ev.title}
                                </span>
                              ))}
                              {dayEvents.length > 2 && (
                                <span className="text-[9px] font-semibold text-slate-400 px-0.5">
                                  +{dayEvents.length - 2} more
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Color Legend */}
                <div className="pt-2 border-t border-slate-100 dark:border-[#222434] flex flex-wrap items-center gap-3 text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400">
                  {(['Academic', 'Exam', 'Holiday', 'Practical', 'Deadline', 'Event'] as const).map(
                    (cat) => (
                      <span key={cat} className="inline-flex items-center gap-1.5 font-medium">
                        <span className={`w-2 h-2 rounded-full ${CATEGORY_STYLES[cat].dot}`} />
                        {cat}
                      </span>
                    )
                  )}
                </div>
              </div>

              {/* Selected Date Details Side Card */}
              <div className="lg:col-span-4 rounded-2xl border border-slate-200/90 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] p-4 sm:p-5 shadow-[0_4px_20px_rgba(0,0,0,0.08)] dark:shadow-[0_8px_30px_rgba(0,0,0,0.6)] dark:ring-1 dark:ring-white/[0.07] flex flex-col justify-between gap-3">
                <div className="space-y-3">
                  <div className="pb-2.5 border-b border-slate-100 dark:border-[#222434]">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-[#8048A8] dark:text-[#D1A7FF]" />
                      Selected Date
                    </span>
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white mt-0.5">
                      {selectedDayDisplay}
                    </h3>
                  </div>

                  {selectedDayEvents.length === 0 ? (
                    <div className="py-8 text-center space-y-1.5">
                      <CalendarDays className="w-8 h-8 text-slate-300 dark:text-zinc-700 mx-auto" />
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        No events or exams on this date
                      </p>
                      <p className="text-[11px] text-slate-400 dark:text-zinc-500">
                        Select any highlighted date on the calendar
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-[290px] overflow-y-auto overscroll-contain pr-0.5">
                      {selectedDayEvents.map((ev) => (
                        <div
                          key={ev.id}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-[#1A1B28] border border-slate-200/80 dark:border-[#2C2E40] space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full border ${CATEGORY_STYLES[ev.category].badge}`}
                            >
                              {ev.isExam && ev.examType ? ev.examType : ev.category}
                            </span>
                            {ev.subjectCode && (
                              <span className="text-[10px] font-mono font-bold text-[#8048A8] dark:text-[#D1A7FF]">
                                {ev.subjectCode}
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                            {ev.title}
                          </p>
                          {(ev.timings || ev.venue || ev.description) && (
                            <div className="space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                              {ev.timings && (
                                <p className="flex items-center gap-1">
                                  <Clock className="w-3 h-3 text-slate-400 flex-shrink-0" />
                                  <span>{ev.timings}</span>
                                </p>
                              )}
                              {ev.venue && (
                                <p className="flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-amber-500 flex-shrink-0" />
                                  <span>{ev.venue}</span>
                                </p>
                              )}
                              {ev.description && (
                                <p className="leading-relaxed">{ev.description}</p>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {selectedDayEvents.some((e) => e.isExam) && (
                  <button
                    type="button"
                    onClick={() => navigate(ROUTES.EXAM_DATES)}
                    className="w-full py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs transition-colors cursor-pointer"
                  >
                    Open Full Exam Schedule
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default AcademicCalendarPage;
