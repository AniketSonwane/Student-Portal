import { SEATING_SPREADSHEET_ID } from '../config/sheetsConfig';
import { ExamCategory, SeatingEntry, SeatingMode, SeatingResponse } from '../types/seating';
import { parseCSVRows } from './profile';
import { normalizeDateString } from './examDates';
import { stripFloorAndShiftWords } from './seatingParserService';

const CACHE_TTL_MS = 2 * 60 * 1000;
const seatingMemoryCache = new Map<number, { data: SeatingEntry[]; timestamp: number }>();
const inFlightSeating = new Map<number, Promise<SeatingResponse>>();

export const parseSeatingRows = (rows: string[][], semester: number): SeatingEntry[] => {
  if (!rows || rows.length < 2) return [];
  const header = rows[0].map((h) => String(h || '').toLowerCase().trim().replace(/[^a-z0-9]/g, ''));
  const hasKnownHeader = header.some((h) => h.includes('usn') || h.includes('roomno') || h.includes('examdate'));
  if (!hasKnownHeader) return [];

  const findCol = (aliases: string[], fb: number) => {
    for (const a of aliases) {
      const idx = header.findIndex((h) => h.includes(a));
      if (idx !== -1) return idx;
    }
    return fb;
  };

  const isCompact = header.length <= 10;
  const idCol = findCol(['id'], 0);
  const dateCol = findCol(['examdate', 'date'], 1);
  const titleCol = findCol(['examtitle', 'title', 'exam'], 2);
  const modeCol = findCol(['mode', 'type'], isCompact ? 3 : 4);
  const roomCol = findCol(['roomno', 'room', 'lab'], isCompact ? 4 : 5);
  const usnCol = findCol(['usn', 'rollno'], isCompact ? 5 : 7);
  const nameCol = findCol(['studentname', 'name'], isCompact ? 6 : 8);
  const secCol = findCol(['section', 'sec'], isCompact ? 7 : 9);
  const subCol = findCol(['subject', 'course'], isCompact ? 8 : 10);

  const entries: SeatingEntry[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length === 0) continue;
    const usn = String(r[usnCol] || '').trim().toUpperCase();
    const roomRaw = String(r[roomCol] || '').trim();
    const roomNo = stripFloorAndShiftWords(roomRaw) || roomRaw;
    if (!usn && !roomNo) continue;

    const rawDate = String(r[dateCol] || '').trim();
    const normDate = rawDate ? normalizeDateString(rawDate).isoDate : '';
    const rawMode = String(r[modeCol] || 'THEORY').trim().toUpperCase();
    const mode: SeatingMode = rawMode === 'PRACTICAL' ? 'PRACTICAL' : 'THEORY';

    entries.push({
      id: String(r[idCol] || `seat-s${semester}-${i}`).trim(),
      semester,
      examDate: normDate || rawDate,
      examTitle: String(r[titleCol] || '').trim(),
      mode,
      roomNo,
      usn,
      studentName: String(r[nameCol] || '').trim(),
      section: String(r[secCol] || '').trim(),
      subject: String(r[subCol] || '').trim(),
    });
  }

  return entries;
};

export const detectExamCategory = (examTitle: string, subject?: string): ExamCategory => {
  const combined = `${examTitle || ''} ${subject || ''}`;
  if (/\bunit[\s\-_]*test\b|\but[\s\-_]*(?:1|2|i|ii)?\b/i.test(combined)) {
    return 'Unit Test';
  }
  if (/\bcae[\s\-_]*(?:2|ii)\b|\bcat[\s\-_]*2\b/i.test(combined)) {
    return 'CAE-2';
  }
  if (/\bcae[\s\-_]*(?:1|i)\b|\bcat[\s\-_]*1\b/i.test(combined)) {
    return 'CAE-1';
  }
  return 'ESE';
};

export const stripExamCategoryPrefix = (examTitle: string): string => {
  return String(examTitle || '')
    .replace(/^(?:\[?\s*(?:CAE[\s\-_]*[12I]{1,2}|ESE|Unit[\s\-_]*Test)\s*\]?\s*[:\-–•|]+\s*)+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
};

export const formatExamTitleWithCategory = (
  category: ExamCategory,
  rawTitle: string
): string => {
  const clean = stripExamCategoryPrefix(rawTitle);
  return clean ? `${category} • ${clean}` : category;
};

export const makeExamGroupKey = (examDate: string, examTitle: string): string => {
  return `${examDate || 'unknown'}||${(examTitle || 'Exam Seating').trim()}`;
};

export const pickDefaultExamGroupKey = (
  entries: SeatingEntry[],
  todayIso: string
): string | null => {
  if (!entries || entries.length === 0) return null;

  const uniqueExams = new Map<string, { examDate: string; examTitle: string }>();
  for (const e of entries) {
    const k = makeExamGroupKey(e.examDate, e.examTitle);
    if (!uniqueExams.has(k)) {
      uniqueExams.set(k, { examDate: e.examDate, examTitle: e.examTitle });
    }
  }

  const list = Array.from(uniqueExams.entries()).map(([key, val]) => ({
    key,
    examDate: val.examDate,
    examTitle: val.examTitle,
  }));

  // 1. Exact today's exam
  const todayMatch = list.find((item) => item.examDate === todayIso);
  if (todayMatch) return todayMatch.key;

  // 2. Nearest upcoming exam (> today)
  const upcoming = list
    .filter((item) => item.examDate && item.examDate > todayIso)
    .sort((a, b) => a.examDate.localeCompare(b.examDate));
  if (upcoming.length > 0) return upcoming[0].key;

  // 3. Most recent passed exam (< today) so older seating stays accessible immediately
  const passed = list
    .filter((item) => item.examDate && item.examDate < todayIso)
    .sort((a, b) => b.examDate.localeCompare(a.examDate));
  if (passed.length > 0) return passed[0].key;

  // 4. Fallback if undated entries exist
  const undated = list.find((item) => !item.examDate);
  return undated?.key || null;
};

export const seatingService = {
  hasCachedSeating(semester: number): boolean {
    const cached = seatingMemoryCache.get(semester);
    return Boolean(cached && Date.now() - cached.timestamp < CACHE_TTL_MS);
  },

  getCachedSeating(semester: number): SeatingEntry[] | null {
    const cached = seatingMemoryCache.get(semester);
    if (!cached || Date.now() - cached.timestamp >= CACHE_TTL_MS) return null;
    return cached.data;
  },

  clearCache(semester?: number): void {
    if (typeof semester === 'number') {
      seatingMemoryCache.delete(semester);
      inFlightSeating.delete(semester);
    } else {
      seatingMemoryCache.clear();
      inFlightSeating.clear();
    }
  },

  async fetchSemesterSeating(
    semester: number = 3,
    forceRefresh: boolean = false
  ): Promise<SeatingResponse> {
    if (!forceRefresh) {
      const cached = seatingMemoryCache.get(semester);
      if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
        return { success: true, data: cached.data };
      }
      const existing = inFlightSeating.get(semester);
      if (existing) return existing;
    }

    const promise = this._fetchFromScriptOrSheet(semester, forceRefresh)
      .then((res) => {
        if (res.success && res.data) {
          seatingMemoryCache.set(semester, { data: res.data, timestamp: Date.now() });
        }
        return res;
      })
      .finally(() => {
        inFlightSeating.delete(semester);
      });

    inFlightSeating.set(semester, promise);
    return promise;
  },

  async _fetchFromScriptOrSheet(
    semester: number,
    forceRefresh: boolean
  ): Promise<SeatingResponse> {
    const sheetId = SEATING_SPREADSHEET_ID;

    // Path 1: Apps Script Web App (`Sem-1` .. `Sem-8`)
    try {
      const { adminSheetService } = await import('./adminSheetService');
      const scriptUrl = adminSheetService.getScriptUrl();
      if (scriptUrl && sheetId) {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 5000);
        const url = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=GET_EXAM_SEATING&semester=${semester}&spreadsheetId=${encodeURIComponent(sheetId)}&_cb=${Date.now()}`;
        const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(tid);
        if (res.ok) {
          const json = await res.json();
          if (json?.success && Array.isArray(json.entries)) {
            const mapped: SeatingEntry[] = json.entries
              .filter((item: any) => item && (item.usn || item.roomNo))
              .map((item: any, idx: number) => ({
                id: String(item.id || `seat-s${semester}-${idx + 1}`),
                semester,
                examDate: item.examDate ? normalizeDateString(String(item.examDate)).isoDate : '',
                examTitle: String(item.examTitle || '').trim(),
                mode: (String(item.mode || 'THEORY').toUpperCase() === 'PRACTICAL'
                  ? 'PRACTICAL'
                  : 'THEORY') as SeatingMode,
                roomNo: stripFloorAndShiftWords(String(item.roomNo || '')) || String(item.roomNo || '').trim(),
                usn: String(item.usn || '').trim().toUpperCase(),
                studentName: String(item.studentName || '').trim(),
                section: String(item.section || '').trim(),
                subject: String(item.subject || '').trim(),
              }));
            return { success: true, data: mapped };
          }
        }
      }
    } catch {
      // Fall through to GViz CSV below
    }

    // Path 2: Direct Google Sheets GViz CSV on semester tab (`Sem-1` .. `Sem-8`)
    if (sheetId) {
      const tabCandidates = [`Sem-${semester}`, `Sem ${semester}`, `Semester ${semester}`, `Sem${semester}`];
      const isDev = import.meta.env.DEV;
      const cb = forceRefresh ? `&_cb=${Date.now()}` : '';
      for (const tab of tabCandidates) {
        const url = isDev
          ? `/api/sheets-proxy/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tab)}${cb}`
          : `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tab)}${cb}`;
        try {
          const res = await fetch(url, { cache: 'no-store' });
          if (res.ok) {
            const text = await res.text();
            if (text && text.length > 15 && !text.includes('<!DOCTYPE html>')) {
              const rows = parseCSVRows(text);
              const parsed = parseSeatingRows(rows, semester);
              if (parsed.length > 0) {
                return { success: true, data: parsed };
              }
            }
          }
        } catch {
          // Try next tab candidate
        }
      }
    }

    return { success: true, data: [] };
  },
};
