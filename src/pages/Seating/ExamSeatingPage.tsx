import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Armchair,
  ArrowLeft,
  BookOpen,
  Calendar,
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
import {
  detectExamCategory,
  makeExamGroupKey,
  pickDefaultExamGroupKey,
  seatingService,
  stripExamCategoryPrefix,
} from '../../services/seatingService';
import { compareUsns } from '../../services/seatingParserService';
import { ExamCategory, SeatingEntry } from '../../types/seating';

const toISODateLocal = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const formatDisplayDate = (iso: string): string => {
  if (!iso) return '';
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

export const ExamSeatingPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [selectedSemester, setSelectedSemester] = useState<number>(() => {
    return user?.current_semester || 3;
  });

  const availableSemesters = ALL_SEMESTERS;

  const [entries, setEntries] = useState<SeatingEntry[]>(() =>
    seatingService.getCachedSeating(selectedSemester) || []
  );
  const [isLoading, setIsLoading] = useState<boolean>(
    () => !seatingService.hasCachedSeating(selectedSemester)
  );
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  const todayIso = useMemo(() => toISODateLocal(new Date()), []);
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<'ALL' | ExamCategory>('ALL');
  const [selectedExamKey, setSelectedExamKey] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedRoomFilter, setSelectedRoomFilter] = useState<string>('ALL');

  const loadSeating = async (sem: number, forceRefresh: boolean = false) => {
    if (!forceRefresh) {
      const cached = seatingService.getCachedSeating(sem);
      if (cached) {
        setEntries(cached);
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }
    }

    if (forceRefresh) setIsRefreshing(true);
    else if (entries.length === 0) setIsLoading(true);

    try {
      const res = await seatingService.fetchSemesterSeating(sem, forceRefresh);
      setEntries(res.success && res.data ? res.data : []);
    } catch (err) {
      console.warn('Failed to load seating:', err);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    setSelectedCategoryFilter('ALL');
    setSelectedExamKey(null);
    setSelectedRoomFilter('ALL');
    void loadSeating(selectedSemester, false);
  }, [selectedSemester]);

  useEffect(() => {
    if (searchQuery.trim()) {
      activityService.trackSearch('Exam Seating', searchQuery);
    }
  }, [searchQuery]);

  // Include Today's, Upcoming, AND Older/Passed exam seating for the semester
  const categoryFilteredEntries = useMemo(() => {
    if (selectedCategoryFilter === 'ALL') return entries;
    return entries.filter(
      (e) => detectExamCategory(e.examTitle, e.subject) === selectedCategoryFilter
    );
  }, [entries, selectedCategoryFilter]);

  // Distinct exams with subjects & status (Today + Upcoming first, Passed archived newest-first)
  const { activeExams, passedExams, allExamOptions, categoryCounts } = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        examDate: string;
        examTitle: string;
        displayTitle: string;
        category: ExamCategory;
        mode: string;
        count: number;
        subjects: Set<string>;
      }
    >();

    for (const e of entries) {
      const key = makeExamGroupKey(e.examDate, e.examTitle);
      const cur = map.get(key) || {
        key,
        examDate: e.examDate,
        examTitle: e.examTitle || 'Exam Seating',
        displayTitle: stripExamCategoryPrefix(e.examTitle || 'Exam Seating'),
        category: detectExamCategory(e.examTitle, e.subject),
        mode: e.mode,
        count: 0,
        subjects: new Set<string>(),
      };
      cur.count += 1;
      if (e.subject && e.subject.trim()) cur.subjects.add(e.subject.trim());
      map.set(key, cur);
    }

    const allList = Array.from(map.values());
    const counts = { ALL: allList.length, 'CAE-1': 0, 'CAE-2': 0, ESE: 0, 'Unit Test': 0 };
    allList.forEach((item) => {
      counts[item.category] = (counts[item.category] || 0) + 1;
    });

    const filteredList =
      selectedCategoryFilter === 'ALL'
        ? allList
        : allList.filter((item) => item.category === selectedCategoryFilter);

    const active = filteredList
      .filter((item) => !item.examDate || item.examDate >= todayIso)
      .sort((a, b) => (a.examDate || '9999').localeCompare(b.examDate || '9999'));
    const passed = filteredList
      .filter((item) => Boolean(item.examDate && item.examDate < todayIso))
      .sort((a, b) => b.examDate.localeCompare(a.examDate));

    return {
      activeExams: active,
      passedExams: passed,
      allExamOptions: [...active, ...passed],
      categoryCounts: counts,
    };
  }, [entries, selectedCategoryFilter, todayIso]);

  useEffect(() => {
    if (categoryFilteredEntries.length === 0) {
      setSelectedExamKey(null);
      return;
    }
    const stillValid =
      selectedExamKey &&
      categoryFilteredEntries.some(
        (e) => makeExamGroupKey(e.examDate, e.examTitle) === selectedExamKey
      );
    if (!stillValid) {
      setSelectedExamKey(pickDefaultExamGroupKey(categoryFilteredEntries, todayIso));
      setSelectedRoomFilter('ALL');
    }
  }, [categoryFilteredEntries, selectedExamKey, todayIso]);

  const activeExamEntries = useMemo(() => {
    const list = !selectedExamKey
      ? [...categoryFilteredEntries]
      : categoryFilteredEntries.filter(
          (e) => makeExamGroupKey(e.examDate, e.examTitle) === selectedExamKey
        );
    return list.sort((a, b) => compareUsns(a.usn, b.usn));
  }, [categoryFilteredEntries, selectedExamKey]);

  const activeExamMeta = useMemo(
    () => allExamOptions.find((ex) => ex.key === selectedExamKey) || allExamOptions[0] || null,
    [allExamOptions, selectedExamKey]
  );

  // Logged-in student's assigned seat(s) for the active exam
  const mySeats = useMemo(() => {
    const myUsn = (user?.usn || '').trim().toUpperCase();
    if (!myUsn) return [];
    return activeExamEntries.filter((e) => e.usn.toUpperCase() === myUsn);
  }, [activeExamEntries, user?.usn]);

  const roomFilterOptions = useMemo(() => {
    const set = new Set<string>();
    activeExamEntries.forEach((e) => {
      if (e.roomNo) set.add(e.roomNo);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeExamEntries]);

  const filteredEntries = useMemo(() => {
    let list = activeExamEntries;
    if (selectedRoomFilter !== 'ALL') {
      list = list.filter((e) => e.roomNo === selectedRoomFilter);
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;

    return list.filter(
      (e) =>
        e.usn.toLowerCase().includes(q) ||
        e.studentName.toLowerCase().includes(q) ||
        e.roomNo.toLowerCase().includes(q) ||
        e.subject.toLowerCase().includes(q) ||
        e.section.toLowerCase().includes(q)
    );
  }, [activeExamEntries, selectedRoomFilter, searchQuery]);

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
                <Armchair className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#F8D299]" />
              </div>
              <div>
                <h1 className="hidden lg:block text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-tight truncate">
                  Exam Seating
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
                placeholder="Search USN, name, room, subject..."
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
              onClick={() => void loadSeating(selectedSemester, true)}
              disabled={isRefreshing}
              className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl border border-slate-200 dark:border-[#282A3A] hover:bg-slate-100 dark:hover:bg-[#1E202E] text-slate-700 dark:text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
              title="Refresh seating"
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
              activityService.trackItemOpen('Exam Seating', `Switched to Semester ${sem}`);
            }
            setSelectedSemester(sem);
          }}
          label="SELECT SEMESTER"
          badgeText={
            activeExamMeta
              ? `${activeExamEntries.length} Student${activeExamEntries.length === 1 ? '' : 's'}`
              : `Sem ${selectedSemester}`
          }
        />

        {isLoading ? (
          <div className="py-20 flex justify-center">
            <LoadingState message={`Loading Semester ${selectedSemester} exam seating...`} />
          </div>
        ) : entries.length === 0 ? (
          <div className="p-8 sm:p-12 rounded-2xl border border-dashed border-slate-300 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] shadow-[0_4px_20px_rgba(0,0,0,0.08)] dark:shadow-[0_8px_30px_rgba(0,0,0,0.6)] dark:ring-1 dark:ring-white/[0.07] text-center max-w-xl mx-auto">
            <div className="w-14 h-14 rounded-2xl bg-slate-100 dark:bg-[#1E202E] border border-slate-200 dark:border-[#2C2E40] flex items-center justify-center mx-auto mb-3">
              <Armchair className="w-7 h-7 text-[#8048A8] dark:text-[#D1A7FF]" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1">
              No exam seating published for Semester {selectedSemester}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Room allotments for CAE-1, CAE-2, ESE, and Unit Test will appear here once uploaded by Admin.
            </p>
          </div>
        ) : (
          <>
            {/* Exam Category Switcher (All / CAE-1 / CAE-2 / ESE / Unit Test) */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {(['ALL', 'CAE-1', 'CAE-2', 'ESE', 'Unit Test'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      setSelectedCategoryFilter(cat);
                      setSelectedRoomFilter('ALL');
                    }}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors whitespace-nowrap cursor-pointer ${
                      selectedCategoryFilter === cat
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white shadow-xs'
                        : 'bg-white dark:bg-[#151621] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#282A3A] hover:border-[#8048A8]/50'
                    }`}
                  >
                    {cat === 'ALL' ? 'All Exams' : cat} ({categoryCounts[cat]})
                  </button>
                ))}
              </div>
            </div>

            {allExamOptions.length === 0 ? (
              <div className="p-6 rounded-2xl border border-dashed border-slate-300 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] text-center text-xs text-slate-500 dark:text-slate-400">
                No {selectedCategoryFilter} exam seating found for Semester {selectedSemester}.
              </div>
            ) : (
              <>
                {/* Active / Today & Upcoming Exams */}
                {activeExams.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Live &amp; Upcoming Exams ({activeExams.length})
                    </div>
                    <div className="flex items-stretch gap-2 overflow-x-auto pb-1 no-scrollbar">
                      {activeExams.map((ex) => {
                        const isActive = ex.key === selectedExamKey;
                        const isToday = ex.examDate === todayIso;
                        const subjectArr = Array.from(ex.subjects);
                        const subjectPreview =
                          subjectArr.length === 1
                            ? subjectArr[0]
                            : subjectArr.length > 1
                              ? `${subjectArr.slice(0, 2).join(' · ')}${subjectArr.length > 2 ? ` +${subjectArr.length - 2}` : ''}`
                              : '';
                        return (
                          <button
                            key={ex.key}
                            type="button"
                            onClick={() => {
                              setSelectedExamKey(ex.key);
                              setSelectedRoomFilter('ALL');
                            }}
                            className={`px-3.5 py-2.5 rounded-2xl border text-left transition-all flex-shrink-0 cursor-pointer min-w-[210px] max-w-[310px] ${
                              isActive
                                ? 'bg-[#8048A8] text-white border-[#8048A8] shadow-sm'
                                : 'bg-white dark:bg-[#151621] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-[#282A3A] hover:border-[#8048A8]/50'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider flex-wrap">
                              <span
                                className={`px-1.5 py-0.2 rounded-md text-[9px] font-black ${
                                  isActive
                                    ? 'bg-white/20 text-white'
                                    : 'bg-purple-50 dark:bg-purple-950/50 text-[#8048A8] dark:text-[#D1A7FF]'
                                }`}
                              >
                                {ex.category}
                              </span>
                              <span className="inline-flex items-center gap-1 opacity-90">
                                <Calendar className="w-3 h-3" />
                                {formatDisplayDate(ex.examDate) || 'Exam Day'}
                              </span>
                              {isToday && (
                                <span
                                  className={`px-1.5 py-0.2 rounded-full text-[9px] font-black ${
                                    isActive ? 'bg-white/25 text-white' : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  TODAY
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-bold mt-1 leading-snug line-clamp-1">
                              {ex.displayTitle}
                            </p>
                            {subjectPreview && (
                              <p
                                className={`text-[10px] mt-0.5 truncate ${
                                  isActive ? 'text-purple-100' : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {subjectPreview}
                              </p>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Older / Passed Exams Archive */}
                {passedExams.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Older / Passed Exams ({passedExams.length})
                    </div>
                    <div className="flex items-stretch gap-2 overflow-x-auto pb-1 no-scrollbar">
                      {passedExams.map((ex) => {
                        const isActive = ex.key === selectedExamKey;
                        const subjectArr = Array.from(ex.subjects);
                        const subjectPreview =
                          subjectArr.length === 1
                            ? subjectArr[0]
                            : subjectArr.length > 1
                              ? `${subjectArr.slice(0, 2).join(' · ')}${subjectArr.length > 2 ? ` +${subjectArr.length - 2}` : ''}`
                              : '';
                        return (
                          <button
                            key={ex.key}
                            type="button"
                            onClick={() => {
                              setSelectedExamKey(ex.key);
                              setSelectedRoomFilter('ALL');
                            }}
                            className={`px-3.5 py-2.5 rounded-2xl border text-left transition-all flex-shrink-0 cursor-pointer min-w-[205px] max-w-[300px] ${
                              isActive
                                ? 'bg-[#8048A8] text-white border-[#8048A8] shadow-sm'
                                : 'bg-slate-50/90 dark:bg-[#111119] text-slate-700 dark:text-slate-300 border-slate-200/80 dark:border-[#242432] hover:border-[#8048A8]/50'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider flex-wrap">
                              <span
                                className={`px-1.5 py-0.2 rounded-md text-[9px] font-black ${
                                  isActive
                                    ? 'bg-white/20 text-white'
                                    : 'bg-slate-200 dark:bg-[#1E1E2B] text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {ex.category}
                              </span>
                              <span className="inline-flex items-center gap-1 opacity-85">
                                <Calendar className="w-3 h-3" />
                                {formatDisplayDate(ex.examDate) || 'Exam Day'}
                              </span>
                              <span
                                className={`px-1.5 py-0.2 rounded-full text-[9px] font-black ${
                                  isActive
                                    ? 'bg-white/25 text-white'
                                    : 'bg-slate-200/80 dark:bg-[#222230] text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                PASSED
                              </span>
                            </div>
                            <p className="text-xs font-bold mt-1 leading-snug line-clamp-1">
                              {ex.displayTitle}
                            </p>
                            {subjectPreview && (
                              <p
                                className={`text-[10px] mt-0.5 truncate ${
                                  isActive ? 'text-purple-100' : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {subjectPreview}
                              </p>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Spotlight Card: Current Student's Allotted Exam Room */}
            {mySeats.length > 0 && (
              <div className="relative rounded-2xl bg-gradient-to-br from-[#141422] via-[#181629] to-[#11111B] border border-[#8048A8]/40 text-white shadow-lg overflow-hidden">
                <div className="h-[2px] w-full bg-gradient-to-r from-[#8048A8] via-[#D1A7FF] to-[#F8D299]" />

                <div className="p-4 sm:p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0">
                      <Sparkles className="w-4 h-4 text-[#F8D299] flex-shrink-0" />
                      <span className="text-[11px] sm:text-xs font-extrabold uppercase tracking-wider text-[#F8D299]">
                        Your Exam Room
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-white/10 border border-white/10 text-[10px] font-mono font-bold text-[#D1A7FF]">
                        {user?.usn}
                      </span>
                    </div>

                    {activeExamMeta && activeExamMeta.examDate && (
                      <span className="text-[11px] text-slate-300 inline-flex items-center gap-1.5 bg-white/[0.05] px-2.5 py-1 rounded-full border border-white/10">
                        <Calendar className="w-3 h-3 text-[#D1A7FF]" />
                        <span>
                          {formatDisplayDate(activeExamMeta.examDate)}
                          {activeExamMeta.examDate < todayIso ? ' • Passed' : ''}
                        </span>
                      </span>
                    )}
                  </div>

                  {mySeats.length === 1 ? (
                    <div className="rounded-xl bg-white/[0.05] border border-white/10 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-purple-500/20 text-[#D1A7FF] border border-purple-400/30">
                            {mySeats[0].mode === 'PRACTICAL' ? 'Practical Exam' : 'Theory Exam'}
                          </span>
                          {mySeats[0].studentName && (
                            <span className="text-xs font-semibold text-slate-300 truncate">
                              {mySeats[0].studentName}
                            </span>
                          )}
                        </div>
                        <h2 className="text-base sm:text-lg font-extrabold text-white leading-snug break-words">
                          {mySeats[0].subject}
                        </h2>
                        {mySeats[0].examTitle && mySeats[0].examTitle !== mySeats[0].subject && (
                          <p className="text-[11px] sm:text-xs text-slate-400 truncate">
                            {mySeats[0].examTitle}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-3 rounded-xl bg-gradient-to-br from-[#8048A8]/35 to-[#8048A8]/15 border border-[#8048A8]/55 px-4 py-3 flex-shrink-0 self-start sm:self-center">
                        <div className="w-9 h-9 rounded-lg bg-[#8048A8] flex items-center justify-center shadow-sm flex-shrink-0">
                          <MapPin className="w-4 h-4 text-[#F8D299]" />
                        </div>
                        <div>
                          <span className="block text-[9px] font-bold uppercase tracking-widest text-[#D1A7FF]">
                            Allotted Room
                          </span>
                          <span className="text-lg sm:text-xl font-black tracking-tight text-white">
                            {mySeats[0].roomNo}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div
                      className={`grid grid-cols-1 ${
                        mySeats.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'
                      } gap-2.5`}
                    >
                      {mySeats.map((s) => (
                        <div
                          key={s.id}
                          className="rounded-xl bg-white/[0.06] border border-white/10 p-3.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <span className="inline-block text-[10px] font-bold uppercase tracking-wider text-[#D1A7FF]">
                              {s.mode === 'PRACTICAL' ? 'Practical' : 'Theory'}
                            </span>
                            <p className="text-xs sm:text-sm font-bold text-white leading-snug line-clamp-2">
                              {s.subject}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#8048A8] text-white font-black text-xs flex-shrink-0 shadow-xs">
                            <MapPin className="w-3.5 h-3.5 text-[#F8D299]" />
                            <span>{s.roomNo}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Room Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              <button
                type="button"
                onClick={() => setSelectedRoomFilter('ALL')}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                  selectedRoomFilter === 'ALL'
                    ? 'bg-[#8048A8] text-white border-[#8048A8]'
                    : 'bg-white dark:bg-[#151621] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#282A3A]'
                }`}
              >
                All Rooms ({activeExamEntries.length})
              </button>
              {roomFilterOptions.map((room) => {
                const count = activeExamEntries.filter((e) => e.roomNo === room).length;
                return (
                  <button
                    key={room}
                    type="button"
                    onClick={() => setSelectedRoomFilter(room)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                      selectedRoomFilter === room
                        ? 'bg-[#8048A8] text-white border-[#8048A8]'
                        : 'bg-white dark:bg-[#151621] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#282A3A]'
                    }`}
                  >
                    {room} ({count})
                  </button>
                );
              })}
            </div>

            {/* Class Seating List View */}
            {filteredEntries.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] text-center space-y-2">
                <Search className="w-7 h-7 text-slate-400 mx-auto" />
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  No students matched &ldquo;{searchQuery}&rdquo;
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedRoomFilter('ALL');
                  }}
                  className="px-4 py-1.5 rounded-xl bg-[#8048A8] text-white text-xs font-bold cursor-pointer"
                >
                  Clear Search
                </button>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200/90 dark:border-[#22222B] bg-white/95 dark:bg-[#0D0D12]/95 shadow-card dark:shadow-card-dark overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100/90 dark:bg-[#15151E] text-slate-600 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-[#232330]">
                      <tr>
                        <th className="py-3 px-3.5">USN</th>
                        <th className="py-3 px-3.5">Student Name</th>
                        <th className="py-3 px-3.5">Room</th>
                        <th className="py-3 px-3.5">Subject</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#1A1A24]">
                      {filteredEntries.map((row) => {
                        const isMe =
                          user?.usn &&
                          row.usn.toUpperCase() === user.usn.trim().toUpperCase();
                        return (
                          <tr
                            key={row.id}
                            className={`transition-colors ${
                              isMe
                                ? 'bg-purple-50/90 dark:bg-[#8048A8]/20'
                                : 'hover:bg-slate-50/80 dark:hover:bg-[#12121A]'
                            }`}
                          >
                            <td className="py-2.5 px-3.5 font-mono font-bold whitespace-nowrap">
                              <span className={isMe ? 'text-[#8048A8] dark:text-[#D1A7FF]' : 'text-slate-900 dark:text-white'}>
                                {row.usn}
                              </span>
                              {isMe && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#8048A8] text-white text-[9px] font-black">
                                  YOU
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3.5 font-semibold text-slate-800 dark:text-slate-200 max-w-[180px] truncate">
                              {row.studentName || '—'}
                            </td>
                            <td className="py-2.5 px-3.5 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-purple-50 dark:bg-purple-950/40 text-[#8048A8] dark:text-[#D1A7FF] border border-purple-200/80 dark:border-purple-800/40 font-bold text-[11px]">
                                <MapPin className="w-3 h-3" />
                                {row.roomNo}
                              </span>
                            </td>
                            <td className="py-2.5 px-3.5 text-slate-600 dark:text-slate-300 max-w-[260px] truncate">
                              <span className="inline-flex items-center gap-1">
                                <BookOpen className="w-3 h-3 text-slate-400 flex-shrink-0" />
                                <span className="truncate">{row.subject || '—'}</span>
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};

export default ExamSeatingPage;
