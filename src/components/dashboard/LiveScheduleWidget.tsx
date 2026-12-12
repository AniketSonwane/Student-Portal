import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarDays,
  CalendarOff,
  ChevronRight,
  Clock,
  MapPin,
  Radio,
  Sun,
  User,
} from 'lucide-react';
import { DaySchedule, LectureItem } from '../../types/timetable';
import { ExamDateItem } from '../../types/exam';
import { AcademicCalendarEvent } from '../../types/academicCalendar';
import { ScheduleOverrideMode } from '../../types/admin';
import { DAYS_OF_WEEK, timetableService } from '../../services/timetable';
import { examDatesService } from '../../services/examDates';
import { academicCalendarService } from '../../services/academicCalendarService';
import { adminSheetService } from '../../services/adminSheetService';
import { ROUTES } from '../../utils/constants';
import { useAuth } from '../../hooks/useAuth';

const toLocalISODate = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

interface LiveScheduleWidgetProps {
  semester: number;
}

const parseTimeToMinutes = (str: string): number | null => {
  const match = str.trim().match(/(\d+):(\d+)\s*(AM|PM)/i);
  if (!match) return null;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const meridiem = match[3].toUpperCase();
  if (meridiem === 'PM' && hours < 12) hours += 12;
  if (meridiem === 'AM' && hours === 12) hours = 0;
  return hours * 60 + minutes;
};

const parseRangeMinutes = (timings: string): { start: number; end: number } | null => {
  if (!timings || !timings.includes('-')) return null;
  const [startStr, endStr] = timings.split('-');
  const start = parseTimeToMinutes(startStr || '');
  const end = parseTimeToMinutes(endStr || '');
  if (start === null || end === null) return null;
  return { start, end };
};

const formatDurationBadge = (mins: number): string => {
  if (mins <= 0) return 'now';
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
};

const getExamDaysRemaining = (isoDate: string, now: Date): number => {
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const [y, m, d] = isoDate.split('-').map(Number);
  const examMidnight = new Date(y, m - 1, d).getTime();
  return Math.round((examMidnight - todayMidnight) / (1000 * 60 * 60 * 24));
};

export const LiveScheduleWidget: React.FC<LiveScheduleWidgetProps> = ({ semester }) => {
  const navigate = useNavigate();
  const { getSectionStatus } = useAuth();

  const timetableStatus = getSectionStatus('timetable');
  const examDatesStatus = getSectionStatus('exam_dates');
  const showTimetable = timetableStatus === 'enabled';
  const showExams = examDatesStatus === 'enabled';

  const [schedule, setSchedule] = useState<DaySchedule[]>(
    () => timetableService.getCachedTimetable(semester) || []
  );
  const [exams, setExams] = useState<ExamDateItem[]>(
    () => examDatesService.getCachedExamDates(semester) || []
  );
  const [calendarEvents, setCalendarEvents] = useState<AcademicCalendarEvent[]>(
    () => academicCalendarService.getCachedCalendar(semester) || []
  );
  const [scheduleOverride, setScheduleOverride] = useState<{
    mode: ScheduleOverrideMode;
    holidayDate: string;
    resumeDate: string;
    reason: string;
  }>(() => adminSheetService.getScheduleStatus());
  const [loadingTimetable, setLoadingTimetable] = useState<boolean>(
    () => showTimetable && !timetableService.hasCachedTimetable(semester)
  );
  const [loadingExams, setLoadingExams] = useState<boolean>(
    () => showExams && !examDatesService.hasCachedExamDates()
  );
  const [now, setNow] = useState<Date>(() => new Date());

  // Tick every 30s so Ongoing/Next class progress updates live
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);

  // Listen to admin Settings changes (Holiday Today / Semester Break / Regular toggle)
  useEffect(() => {
    const onSettingsChanged = () => {
      setScheduleOverride(adminSheetService.getScheduleStatus());
    };
    window.addEventListener('portal_settings_changed', onSettingsChanged);
    return () => window.removeEventListener('portal_settings_changed', onSettingsChanged);
  }, []);

  // Load Academic Calendar events so planned Holidays automatically pause daily lectures
  useEffect(() => {
    let cancelled = false;
    const loadCal = (force: boolean) => {
      academicCalendarService
        .fetchSemesterCalendar(semester, force)
        .then((res) => {
          if (!cancelled && res.success && res.data) {
            setCalendarEvents(res.data);
          }
        })
        .catch(() => {});
    };

    const cachedCal = academicCalendarService.getCachedCalendar(semester);
    if (cachedCal) {
      setCalendarEvents(cachedCal);
    }
    loadCal(false);
    const onCalChanged = () => loadCal(true);
    window.addEventListener('portal_academic_calendar_changed', onCalChanged);
    return () => {
      cancelled = true;
      window.removeEventListener('portal_academic_calendar_changed', onCalChanged);
    };
  }, [semester]);

  useEffect(() => {
    let cancelled = false;
    if (!showTimetable) {
      setLoadingTimetable(false);
      return;
    }

    const cached = timetableService.getCachedTimetable(semester);
    if (cached) {
      setSchedule(cached);
      setLoadingTimetable(false);
    } else {
      setLoadingTimetable(true);
    }

    timetableService
      .fetchTimetable(semester)
      .then((res) => {
        if (!cancelled && res.success && res.data) {
          setSchedule(res.data);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingTimetable(false);
      });

    return () => {
      cancelled = true;
    };
  }, [semester, showTimetable]);

  useEffect(() => {
    let cancelled = false;
    if (!showExams) {
      setLoadingExams(false);
      return;
    }

    const cached = examDatesService.getCachedExamDates(semester);
    if (cached && cached.length > 0) {
      setExams(cached);
      setLoadingExams(false);
    } else {
      setLoadingExams(true);
    }

    examDatesService
      .fetchExamDates(semester)
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.data && res.data.length > 0) {
          setExams(res.data);
          setLoadingExams(false);
        } else {
          setLoadingExams(false);
          void examDatesService.fetchExamDates().then((allRes) => {
            if (!cancelled && allRes.success && allRes.data) {
              setExams(allRes.data);
            }
          });
        }
      })
      .catch(() => {
        if (!cancelled) setLoadingExams(false);
      });

    return () => {
      cancelled = true;
    };
  }, [semester, showExams]);

  const classSnapshot = useMemo(() => {
    const dayIndex = now.getDay(); // 0 = Sun, 1 = Mon .. 6 = Sat
    const currentMin = now.getHours() * 60 + now.getMinutes();

    const todayMeta = DAYS_OF_WEEK.find((d) => d.dayIndex === dayIndex);
    const todayLectures = todayMeta
      ? schedule.find((s) => s.day === todayMeta.full)?.lectures || []
      : [];

    const parsedToday = todayLectures.map((lec) => ({
      lec,
      range: parseRangeMinutes(lec.timings),
    }));

    const liveEntry = parsedToday.find(
      (item) => item.range && currentMin >= item.range.start && currentMin < item.range.end
    );

    const upcomingToday = parsedToday
      .filter((item) => item.range && item.range.start > currentMin)
      .sort((a, b) => (a.range!.start || 0) - (b.range!.start || 0));

    const nextTodayEntry = upcomingToday[0] || null;

    // Next working day preview if weekend or done for today
    let nextDayLabel = '';
    let nextDayFirstLecture: LectureItem | null = null;
    if (!liveEntry && !nextTodayEntry && schedule.length > 0) {
      for (let offset = 1; offset <= 7; offset++) {
        const probeDayIdx = (dayIndex + offset) % 7;
        const probeMeta = DAYS_OF_WEEK.find((d) => d.dayIndex === probeDayIdx);
        if (!probeMeta) continue;
        const probeLectures = schedule.find((s) => s.day === probeMeta.full)?.lectures || [];
        if (probeLectures.length > 0) {
          nextDayLabel = offset === 1 ? 'Tomorrow' : probeMeta.full;
          nextDayFirstLecture = probeLectures[0];
          break;
        }
      }
    }

    const liveProgressPct =
      liveEntry && liveEntry.range && liveEntry.range.end > liveEntry.range.start
        ? Math.min(
            100,
            Math.max(
              4,
              Math.round(
                ((currentMin - liveEntry.range.start) /
                  (liveEntry.range.end - liveEntry.range.start)) *
                  100
              )
            )
          )
        : 0;

    return {
      isSunday: dayIndex === 0,
      todayName: todayMeta?.full || 'Sunday',
      todayTotal: todayLectures.length,
      liveEntry: liveEntry || null,
      liveMinutesLeft:
        liveEntry && liveEntry.range ? Math.max(1, liveEntry.range.end - currentMin) : 0,
      liveProgressPct,
      nextTodayEntry,
      nextMinutesUntil:
        nextTodayEntry && nextTodayEntry.range
          ? Math.max(1, nextTodayEntry.range.start - currentMin)
          : 0,
      nextDayLabel,
      nextDayFirstLecture,
    };
  }, [schedule, now]);

  const pauseState = useMemo<{
    type: 'break' | 'holiday';
    badge: string;
    headline: string;
    subtext: string;
  } | null>(() => {
    const todayIso = toLocalISODate(now);

    // 1. Admin Semester Break Mode (unless optional resumeDate has arrived)
    if (scheduleOverride.mode === 'break') {
      const stillOnBreak = !scheduleOverride.resumeDate || todayIso < scheduleOverride.resumeDate;
      if (stillOnBreak) {
        return {
          type: 'break',
          badge: 'Semester Break',
          headline: scheduleOverride.reason || `Semester ${semester} classes are paused`,
          subtext: scheduleOverride.resumeDate
            ? `Classes resume on ${scheduleOverride.resumeDate}`
            : 'Upcoming semester timetable will appear once classes begin',
        };
      }
    }

    // 2. Admin Random Holiday Today Mode (scoped cleanly to holidayDate)
    if (scheduleOverride.mode === 'holiday' && scheduleOverride.holidayDate === todayIso) {
      return {
        type: 'holiday',
        badge: 'Holiday Today',
        headline: scheduleOverride.reason || 'Declared Holiday — No Classes Today',
        subtext: 'Regular classes resume automatically on the next working day',
      };
    }

    // 3. Auto-detect Holiday from Academic Calendar (single day or multi-day range)
    const calHoliday = calendarEvents.find((ev) => {
      const cat = String(ev.category || '').trim().toLowerCase();
      if (cat !== 'holiday') return false;
      const start = String(ev.date || '').trim();
      const end = String(ev.endDate || ev.date || '').trim();
      return Boolean(start) && start <= todayIso && todayIso <= end;
    });
    if (calHoliday) {
      return {
        type: 'holiday',
        badge: 'Calendar Holiday',
        headline: calHoliday.title || 'Holiday Today',
        subtext: calHoliday.description || 'Marked as Holiday in Academic Calendar',
      };
    }

    return null;
  }, [now, scheduleOverride, calendarEvents, semester]);

  const upcomingExamSnapshot = useMemo(() => {
    const active = exams.filter((e) => !e.isCompleted);
    if (active.length === 0) return null;
    const nextExam = active[0];
    const daysLeft = getExamDaysRemaining(nextExam.date, now);
    return {
      exam: nextExam,
      daysLeft,
      remainingCount: active.length,
    };
  }, [exams, now]);

  if (!showTimetable && !showExams) {
    return null;
  }

  return (
    <div className="animate-card-slide-2 space-y-2 sm:space-y-2.5">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
          Today&apos;s Schedule
        </h3>
        <span className="text-[11px] font-medium text-slate-400 dark:text-zinc-500">
          {now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
        </span>
      </div>

      <div
        className={`grid gap-3 sm:gap-4 ${
          showTimetable && showExams ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
        }`}
      >
        {/* CARD 1: Live / Next Class (or Holiday / Semester Break state) */}
        {showTimetable && (
          <button
            type="button"
            onClick={() => navigate(pauseState ? ROUTES.ACADEMIC_CALENDAR : ROUTES.TIMETABLE)}
            className="text-left rounded-2xl border border-slate-200 dark:border-[#222228] bg-white/95 dark:bg-[#0A0A0E] p-4 shadow-card dark:shadow-card-dark hover:border-[#8048A8] dark:hover:border-[#8048A8] active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between gap-3 group"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 border ${
                    pauseState?.type === 'holiday'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/40 text-emerald-600 dark:text-emerald-400'
                      : pauseState?.type === 'break'
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/40 text-amber-600 dark:text-amber-400'
                      : classSnapshot.liveEntry
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/40 text-emerald-600 dark:text-emerald-400'
                      : 'bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800/40 text-[#8048A8] dark:text-[#D1A7FF]'
                  }`}
                >
                  {pauseState?.type === 'holiday' ? (
                    <Sun className="w-4 h-4" />
                  ) : pauseState?.type === 'break' ? (
                    <CalendarOff className="w-4 h-4" />
                  ) : classSnapshot.liveEntry ? (
                    <Radio className="w-4 h-4 animate-pulse" />
                  ) : (
                    <Clock className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 block">
                    {pauseState
                      ? pauseState.badge
                      : classSnapshot.liveEntry
                      ? 'Happening Now'
                      : classSnapshot.nextTodayEntry
                      ? 'Up Next Today'
                      : classSnapshot.isSunday
                      ? 'Weekend'
                      : 'Today Complete'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-shrink-0">
                {pauseState ? (
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      pauseState.type === 'holiday'
                        ? 'bg-emerald-100/80 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/40'
                        : 'bg-amber-100/80 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/40'
                    }`}
                  >
                    No Classes
                  </span>
                ) : classSnapshot.liveEntry ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/40">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    {formatDurationBadge(classSnapshot.liveMinutesLeft)} left
                  </span>
                ) : classSnapshot.nextTodayEntry ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100/80 dark:bg-purple-950/50 text-[#8048A8] dark:text-[#D1A7FF] border border-purple-200 dark:border-purple-800/40">
                    in {formatDurationBadge(classSnapshot.nextMinutesUntil)}
                  </span>
                ) : (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#181822] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#262632]">
                    {classSnapshot.todayTotal} classes
                  </span>
                )}
                <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#8048A8] dark:group-hover:text-[#D1A7FF] transition-colors" />
              </div>
            </div>

            {pauseState ? (
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {pauseState.headline}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {pauseState.subtext}
                </p>
              </div>
            ) : loadingTimetable && schedule.length === 0 ? (
              <div className="py-2 space-y-2 animate-pulse">
                <div className="h-4 w-2/3 rounded bg-slate-200 dark:bg-[#1E1E28]" />
                <div className="h-3 w-1/2 rounded bg-slate-100 dark:bg-[#161620]" />
              </div>
            ) : classSnapshot.liveEntry ? (
              <div className="space-y-2.5">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-extrabold font-mono px-2 py-0.5 rounded-md bg-slate-900 dark:bg-[#1E1E28] text-[#F8D299]">
                      {classSnapshot.liveEntry.lec.subjectCode}
                    </span>
                    <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {classSnapshot.liveEntry.lec.subjectName}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      {classSnapshot.liveEntry.lec.timings}
                    </span>
                    {classSnapshot.liveEntry.lec.room && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-emerald-500" />
                        {classSnapshot.liveEntry.lec.room}
                      </span>
                    )}
                    {classSnapshot.liveEntry.lec.faculty && (
                      <span className="inline-flex items-start gap-1 leading-snug break-words">
                        <User className="w-3 h-3 text-[#8048A8] dark:text-[#D1A7FF] flex-shrink-0 mt-0.5" />
                        <span>{classSnapshot.liveEntry.lec.faculty}</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Live Progress Bar */}
                <div className="space-y-1">
                  <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-[#1C1C26] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                      style={{ width: `${classSnapshot.liveProgressPct}%` }}
                    />
                  </div>
                  {classSnapshot.nextTodayEntry && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      Next: <strong className="text-slate-700 dark:text-slate-200">{classSnapshot.nextTodayEntry.lec.subjectCode}</strong> ({classSnapshot.nextTodayEntry.lec.timings})
                    </p>
                  )}
                </div>
              </div>
            ) : classSnapshot.nextTodayEntry ? (
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-extrabold font-mono px-2 py-0.5 rounded-md bg-slate-900 dark:bg-[#1E1E28] text-[#F8D299]">
                    {classSnapshot.nextTodayEntry.lec.subjectCode}
                  </span>
                  <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {classSnapshot.nextTodayEntry.lec.subjectName}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    {classSnapshot.nextTodayEntry.lec.timings}
                  </span>
                  {classSnapshot.nextTodayEntry.lec.room && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-[#8048A8] dark:text-[#D1A7FF]" />
                      {classSnapshot.nextTodayEntry.lec.room}
                    </span>
                  )}
                  {classSnapshot.nextTodayEntry.lec.faculty && (
                    <span className="inline-flex items-start gap-1 leading-snug break-words">
                      <User className="w-3 h-3 text-[#8048A8] dark:text-[#D1A7FF] flex-shrink-0 mt-0.5" />
                      <span>{classSnapshot.nextTodayEntry.lec.faculty}</span>
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {classSnapshot.isSunday
                    ? 'No lectures today (Sunday)'
                    : classSnapshot.todayTotal > 0
                    ? `All ${classSnapshot.todayTotal} classes wrapped up for ${classSnapshot.todayName}`
                    : 'No classes scheduled today'}
                </p>
                {classSnapshot.nextDayFirstLecture ? (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {classSnapshot.nextDayLabel}:{' '}
                    <strong className="text-slate-700 dark:text-slate-200">
                      {classSnapshot.nextDayFirstLecture.subjectCode}
                    </strong>{' '}
                    at {classSnapshot.nextDayFirstLecture.timings}
                    {classSnapshot.nextDayFirstLecture.room
                      ? ` (${classSnapshot.nextDayFirstLecture.room})`
                      : ''}
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Tap to view your full weekly timetable
                  </p>
                )}
              </div>
            )}
          </button>
        )}

        {/* CARD 2: Next Upcoming Exam */}
        {showExams && (
          <button
            type="button"
            onClick={() => navigate(ROUTES.EXAM_DATES)}
            className="text-left rounded-2xl border border-slate-200 dark:border-[#222228] bg-white/95 dark:bg-[#0A0A0E] p-4 shadow-card dark:shadow-card-dark hover:border-amber-500 dark:hover:border-amber-500 active:scale-[0.99] transition-all cursor-pointer flex flex-col justify-between gap-3 group"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/40 text-amber-600 dark:text-amber-400 flex items-center justify-center flex-shrink-0">
                  <CalendarDays className="w-4 h-4" />
                </div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 truncate">
                  Next Upcoming Exam
                </span>
              </div>

              <div className="flex items-center gap-1.5 flex-shrink-0">
                {upcomingExamSnapshot ? (
                  <span
                    className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${
                      upcomingExamSnapshot.daysLeft === 0
                        ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/40'
                        : upcomingExamSnapshot.daysLeft === 1
                        ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/40'
                        : 'bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800/40'
                    }`}
                  >
                    {upcomingExamSnapshot.daysLeft <= 0
                      ? 'TODAY'
                      : upcomingExamSnapshot.daysLeft === 1
                      ? 'Tomorrow'
                      : `In ${upcomingExamSnapshot.daysLeft} days`}
                  </span>
                ) : (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#181822] text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-[#262632]">
                    Sem {semester}
                  </span>
                )}
                <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-amber-500 transition-colors" />
              </div>
            </div>

            {loadingExams && exams.length === 0 ? (
              <div className="py-2 space-y-2 animate-pulse">
                <div className="h-4 w-2/3 rounded bg-slate-200 dark:bg-[#1E1E28]" />
                <div className="h-3 w-1/2 rounded bg-slate-100 dark:bg-[#161620]" />
              </div>
            ) : upcomingExamSnapshot ? (
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md bg-amber-500 text-slate-950">
                    {upcomingExamSnapshot.exam.examType}
                  </span>
                  <span className="text-xs font-extrabold font-mono text-[#8048A8] dark:text-[#D1A7FF]">
                    {upcomingExamSnapshot.exam.subjectCode}
                  </span>
                  <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {upcomingExamSnapshot.exam.subjectName}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    {upcomingExamSnapshot.exam.formattedDate} ({upcomingExamSnapshot.exam.dayOfWeek})
                  </span>
                  <span>{upcomingExamSnapshot.exam.timings}</span>
                  {upcomingExamSnapshot.exam.venue && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-amber-500" />
                      {upcomingExamSnapshot.exam.venue}
                    </span>
                  )}
                </div>
                {upcomingExamSnapshot.remainingCount > 1 && (
                  <p className="text-[11px] text-slate-400 dark:text-zinc-500">
                    +{upcomingExamSnapshot.remainingCount - 1} more scheduled exam
                    {upcomingExamSnapshot.remainingCount - 1 === 1 ? '' : 's'}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  No upcoming exams scheduled
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Tap to view past schedules or announcements
                </p>
              </div>
            )}
          </button>
        )}
      </div>
    </div>
  );
};
