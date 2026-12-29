import { adminSheetService } from './adminSheetService';
import { portalFetch as fetch } from './portal';
import { FACULTY_DIRECTORY_SPREADSHEET_ID } from '../config/sheetsConfig';
import { FacultyDirectoryResponse, FacultyMember } from '../types/faculty';
import { parseCSVRows } from './profile';

const CACHE_TTL_MS = 2 * 60 * 1000;
const facultyMemoryCache = new Map<number, { data: FacultyMember[]; timestamp: number }>();
const inFlightFaculty = new Map<number, Promise<FacultyDirectoryResponse>>();

export const parseFacultyRows = (rows: string[][], semester: number): FacultyMember[] => {
  if (!rows || rows.length < 2) return [];

  const header = rows[0].map((h) => String(h || '').toLowerCase().trim().replace(/[^a-z0-9]/g, ''));
  const hasKnownFacultyHeader = header.some(
    (h) =>
      h.includes('name') ||
      h.includes('subject') ||
      h.includes('contact') ||
      h.includes('seating') ||
      h.includes('room') ||
      h.includes('batch')
  );
  if (!hasKnownFacultyHeader) return [];

  const findCol = (aliases: string[], fallbackIdx: number): number => {
    for (const a of aliases) {
      const idx = header.findIndex((h) => h.includes(a));
      if (idx !== -1) return idx;
    }
    return fallbackIdx;
  };

  const hasIdCol = header.some((h) => h === 'id' || h.includes('facultyid'));
  const idCol = hasIdCol ? findCol(['facultyid', 'id'], 0) : -1;
  const nameCol = findCol(['facultyname', 'name', 'teacher', 'professor'], hasIdCol ? 1 : 0);
  const subjectCol = findCol(['subject', 'course', 'paper'], hasIdCol ? 2 : 1);
  const contactCol = findCol(['contact', 'phone', 'mobile', 'number'], hasIdCol ? 3 : 2);
  const roomCol = findCol(['seatingroom', 'seating', 'room', 'cabin', 'office', 'location'], hasIdCol ? 4 : 3);
  const batchCol = findCol(['batch', 'section', 'division', 'class'], hasIdCol ? 5 : 4);

  const list: FacultyMember[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length === 0 || r.every((c) => !String(c || '').trim())) continue;

    const name = String(r[nameCol] || '').trim();
    const subject = String(r[subjectCol] || '').trim();
    if (!name && !subject) continue;

    list.push({
      id: idCol >= 0 && r[idCol] ? String(r[idCol]).trim() : `fac-s${semester}-${i}`,
      semester,
      name,
      subject,
      contactNumber: String(r[contactCol] || '').trim(),
      seatingRoom: String(r[roomCol] || '').trim(),
      batch: String(r[batchCol] || '').trim(),
    });
  }

  return list;
};

export const facultyService = {
  hasCachedFaculty(semester: number): boolean {
    const cached = facultyMemoryCache.get(semester);
    return Boolean(cached && Date.now() - cached.timestamp < CACHE_TTL_MS);
  },

  getCachedFaculty(semester: number): FacultyMember[] | null {
    const cached = facultyMemoryCache.get(semester);
    if (!cached || Date.now() - cached.timestamp >= CACHE_TTL_MS) return null;
    return cached.data;
  },

  clearCache(semester?: number): void {
    if (typeof semester === 'number') {
      facultyMemoryCache.delete(semester);
      inFlightFaculty.delete(semester);
    } else {
      facultyMemoryCache.clear();
      inFlightFaculty.clear();
    }
  },

  async fetchSemesterFaculty(
    semester: number = 3,
    forceRefresh: boolean = false
  ): Promise<FacultyDirectoryResponse> {
    if (!forceRefresh) {
      const cached = facultyMemoryCache.get(semester);
      if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
        return { success: true, data: cached.data };
      }
      const existing = inFlightFaculty.get(semester);
      if (existing) return existing;
    }

    const promise = this._fetchFromScriptOrSheet(semester, forceRefresh)
      .then((res) => {
        if (res.success && res.data) {
          facultyMemoryCache.set(semester, { data: res.data, timestamp: Date.now() });
        }
        return res;
      })
      .finally(() => {
        inFlightFaculty.delete(semester);
      });

    inFlightFaculty.set(semester, promise);
    return promise;
  },

  async _fetchFromScriptOrSheet(
    semester: number,
    forceRefresh: boolean
  ): Promise<FacultyDirectoryResponse> {
    const sheetId = FACULTY_DIRECTORY_SPREADSHEET_ID;

    // Path 1 (Fast ~425ms): Direct Google Sheets GViz CSV on semester-specific tab (`Sem-1` .. `Sem-8`).
    // Guard against Google silently returning Tab 1 for a missing tab via `fac-sN-` row IDs.
    if (sheetId) {
      const tabCandidates = [`Sem-${semester}`, `Sem ${semester}`, `Semester ${semester}`, `Sem${semester}`];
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
            if (text && text.length > 15 && !text.includes('<!DOCTYPE html>')) {
              const rows = parseCSVRows(text);
              const parsed = parseFacultyRows(rows, semester);
              if (parsed.length > 0) {
                const wrongSem = parsed.some((f) => {
                  const m = f.id.match(/^fac-s(\d+)-/i);
                  return m && Number(m[1]) !== semester;
                });
                if (!wrongSem) {
                  return { success: true, data: parsed };
                }
                break; // Missing tab fell back to another semester; use Apps Script
              }
            }
          }
        } catch {
          // Try next tab candidate or fall through to Apps Script
        }
      }
    }

    // Path 2 (Fallback): Apps Script Web App reads the exact tab (`Sem-1` .. `Sem-8`) cleanly
    try {
      const scriptUrl = adminSheetService.getScriptUrl();
      if (scriptUrl && sheetId) {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 8000);
        const url = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=GET_FACULTY_DIRECTORY&semester=${semester}&spreadsheetId=${encodeURIComponent(sheetId)}&_cb=${Date.now()}`;
        const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(tid);
        if (res.ok) {
          const json = await res.json();
          if (json?.success && Array.isArray(json.faculty)) {
            const mapped: FacultyMember[] = json.faculty
              .filter((f: any) => f && (f.name || f.subject))
              .map((f: any, idx: number) => ({
                id: String(f.id || `fac-s${semester}-${idx + 1}`),
                semester,
                name: String(f.name || '').trim(),
                subject: String(f.subject || '').trim(),
                contactNumber: String(f.contactNumber || f.contact || '').trim(),
                seatingRoom: String(f.seatingRoom || f.room || '').trim(),
                batch: String(f.batch || '').trim(),
              }));
            return { success: true, data: mapped };
          }
        }
      }
    } catch {
      // Ignore fallback error and return empty list
    }

    return { success: true, data: [] };
  },
};
