import { adminSheetService } from './adminSheetService';
import { portalFetch as fetch } from './portal';
import { ACADEMIC_CALENDAR_SPREADSHEET_ID } from '../config/sheetsConfig';
import {
  AcademicCalendarEvent,
  AcademicCalendarResponse,
  AcademicEventCategory,
} from '../types/academicCalendar';
import { normalizeDateString, examDatesService } from './examDates';
import { parseCSVRows } from './profile';

const CACHE_TTL_MS = 2 * 60 * 1000;
const calendarMemoryCache = new Map<number, { data: AcademicCalendarEvent[]; timestamp: number }>();
const inFlightCalendar = new Map<number, Promise<AcademicCalendarResponse>>();

const normalizeCategory = (raw: string): AcademicEventCategory => {
  const s = (raw || '').trim().toLowerCase();
  if (s.includes('holiday') || s.includes('vacation') || s.includes('break')) return 'Holiday';
  if (s.includes('exam') || s.includes('cae') || s.includes('ese') || s.includes('test')) return 'Exam';
  if (s.includes('pract') || s.includes('lab') || s.includes('viva')) return 'Practical';
  if (s.includes('dead') || s.includes('subm') || s.includes('last date') || s.includes('due')) return 'Deadline';
  if (s.includes('event') || s.includes('fest') || s.includes('workshop') || s.includes('seminar')) return 'Event';
  return 'Academic';
};

export const parseAcademicCalendarRows = (
  rows: string[][],
  semester: number
): AcademicCalendarEvent[] => {
  if (!rows || rows.length < 2) return [];
  const header = rows[0].map((h) => h.toLowerCase().trim().replace(/[\s_-]+/g, ''));
  const findCol = (aliases: string[], fallbackIdx: number): number => {
    for (const a of aliases) {
      const idx = header.findIndex((h) => h.includes(a));
      if (idx !== -1) return idx;
    }
    return fallbackIdx;
  };

  const idCol = findCol(['id'], 0);
  const dateCol = findCol(['date', 'startdate', 'from'], 1);
  const endDateCol = findCol(['enddate', 'to', 'until'], 2);
  const titleCol = findCol(['title', 'event', 'name', 'occasion'], 3);
  const catCol = findCol(['category', 'type', 'tag'], 4);
  const descCol = findCol(['description', 'details', 'note', 'remarks'], 5);

  const events: AcademicCalendarEvent[] = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length === 0 || r.every((c) => !String(c || '').trim())) continue;

    const rawDate = String(r[dateCol] || '').trim();
    const rawTitle = String(r[titleCol] || '').trim();
    if (!rawDate || !rawTitle) continue;

    const normStart = normalizeDateString(rawDate);
    const rawEnd = String(r[endDateCol] || '').trim();
    const normEnd = rawEnd ? normalizeDateString(rawEnd) : null;
    const endDate =
      normEnd && normEnd.isoDate >= normStart.isoDate ? normEnd.isoDate : undefined;

    events.push({
      id: String(r[idCol] || `cal-s${semester}-${i}`),
      semester,
      date: normStart.isoDate,
      endDate,
      formattedDate: normStart.formattedDate,
      dayOfWeek: normStart.dayOfWeek,
      title: rawTitle,
      category: normalizeCategory(String(r[catCol] || '')),
      description: String(r[descCol] || '').trim() || undefined,
    });
  }

  events.sort((a, b) => a.date.localeCompare(b.date));
  return events;
};

export const academicCalendarService = {
  hasCachedCalendar(semester: number): boolean {
    const cached = calendarMemoryCache.get(semester);
    return Boolean(cached && Date.now() - cached.timestamp < CACHE_TTL_MS);
  },

  getCachedCalendar(semester: number): AcademicCalendarEvent[] | null {
    const cached = calendarMemoryCache.get(semester);
    if (!cached || Date.now() - cached.timestamp >= CACHE_TTL_MS) return null;
    return cached.data;
  },

  clearCache(semester?: number): void {
    if (typeof semester === 'number') {
      calendarMemoryCache.delete(semester);
      inFlightCalendar.delete(semester);
    } else {
      calendarMemoryCache.clear();
      inFlightCalendar.clear();
    }
  },

  async fetchSemesterCalendar(
    semester: number = 3,
    forceRefresh: boolean = false
  ): Promise<AcademicCalendarResponse> {
    if (!forceRefresh) {
      const cached = calendarMemoryCache.get(semester);
      if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
        return { success: true, data: cached.data };
      }
      const existing = inFlightCalendar.get(semester);
      if (existing) return existing;
    }

    const promise = this._fetchFromSheetOrScript(semester, forceRefresh)
      .then((res) => {
        if (res.success && res.data) {
          calendarMemoryCache.set(semester, { data: res.data, timestamp: Date.now() });
        }
        return res;
      })
      .finally(() => {
        inFlightCalendar.delete(semester);
      });

    inFlightCalendar.set(semester, promise);
    return promise;
  },

  async _fetchFromSheetOrScript(
    semester: number,
    forceRefresh: boolean
  ): Promise<AcademicCalendarResponse> {
    const sheetId = ACADEMIC_CALENDAR_SPREADSHEET_ID;

    // Path 1 (Fast ~420ms): Direct Google Sheets GViz CSV on semester-specific tab.
    // Guard against Google silently returning Tab 1 for a missing tab by checking `cal-sN-` row IDs.
    if (sheetId) {
      const tabCandidates = [`Sem-${semester}`, `Sem ${semester}`, `Semester ${semester}`];
      const isDev = import.meta.env.DEV;
      const cb = forceRefresh ? `&_cb=${Date.now()}` : '';
      for (const tab of tabCandidates) {
        const url = isDev
          ? `/api/sheets-proxy/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tab)}${cb}`
          : `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tab)}${cb}`;
        try {
          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 5000);
          const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
          clearTimeout(tid);
          if (res.ok) {
            const text = await res.text();
            if (text && text.length > 20 && !text.includes('<!DOCTYPE html>')) {
              const rows = parseCSVRows(text);
              const parsed = parseAcademicCalendarRows(rows, semester);
              if (parsed.length > 0) {
                const wrongSem = parsed.some((ev) => {
                  const m = ev.id.match(/^cal-s(\d+)-/i);
                  return m && Number(m[1]) !== semester;
                });
                if (!wrongSem) {
                  return { success: true, data: parsed };
                }
                break; // Missing tab fell back to another semester's tab; use Apps Script
              }
            }
          }
        } catch {
          // Try next tab candidate or fall through to Apps Script
        }
      }
    }

    // Path 2 (Fallback): Apps Script Web App reads the exact tab (`Sem-1` .. `Sem-8`) even if sheet isn't public
    try {
      const scriptUrl = adminSheetService.getScriptUrl();
      if (scriptUrl && sheetId) {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 8000);
        const url = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=GET_ACADEMIC_CALENDAR&semester=${semester}&spreadsheetId=${encodeURIComponent(sheetId)}&_cb=${Date.now()}`;
        const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(tid);
        if (res.ok) {
          const json = await res.json();
          if (json?.success && Array.isArray(json.events)) {
            const mapped: AcademicCalendarEvent[] = json.events
              .filter((ev: any) => ev && ev.date && ev.title)
              .map((ev: any, idx: number) => {
                const startNorm = normalizeDateString(String(ev.date));
                const rawEnd = String(ev.endDate || '').trim();
                const endNorm = rawEnd ? normalizeDateString(rawEnd) : null;
                return {
                  id: String(ev.id || `cal-s${semester}-${idx}`),
                  semester,
                  date: startNorm.isoDate,
                  endDate:
                    endNorm && endNorm.isoDate >= startNorm.isoDate
                      ? endNorm.isoDate
                      : undefined,
                  formattedDate: startNorm.formattedDate,
                  dayOfWeek: startNorm.dayOfWeek,
                  title: String(ev.title).trim(),
                  category: normalizeCategory(String(ev.category || 'Academic')),
                  description: String(ev.description || '').trim() || undefined,
                };
              })
              .sort((a: AcademicCalendarEvent, b: AcademicCalendarEvent) =>
                a.date.localeCompare(b.date)
              );
            return { success: true, data: mapped };
          }
        }
      }
    } catch {
      // Ignore fallback error and return empty list
    }

    return { success: true, data: [] };
  },

  /**
   * Merge Academic Calendar dates + Exam Dates for a semester into one sorted timeline
   */
  async fetchMergedSemesterCalendar(
    semester: number,
    forceRefresh: boolean = false
  ): Promise<AcademicCalendarEvent[]> {
    const [calRes, examsRes] = await Promise.all([
      this.fetchSemesterCalendar(semester, forceRefresh),
      examDatesService.fetchExamDates(semester, forceRefresh),
    ]);

    const academicEvents = calRes.success && calRes.data ? calRes.data : [];
    const examEvents: AcademicCalendarEvent[] = (
      examsRes.success && examsRes.data ? examsRes.data : []
    ).map((ex) => ({
      id: `merged-${ex.id}`,
      semester: ex.semester,
      date: ex.date,
      formattedDate: ex.formattedDate,
      dayOfWeek: ex.dayOfWeek,
      title: `${ex.examType}: ${ex.subjectName}`,
      category: 'Exam',
      isExam: true,
      examType: ex.examType,
      subjectCode: ex.subjectCode,
      timings: ex.timings,
      venue: ex.venue,
    }));

    return [...academicEvents, ...examEvents].sort((a, b) => a.date.localeCompare(b.date));
  },
};
