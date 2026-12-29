import { adminSheetService } from './adminSheetService';
import { portalFetch as fetch } from './portal';
import { ASSIGNMENTS_SPREADSHEET_ID } from '../config/sheetsConfig';
import { AssignmentItem, AssignmentsResponse } from '../types/assignments';
import { normalizeDateString } from './examDates';
import { parseCSVRows } from './profile';

const CACHE_TTL_MS = 2 * 60 * 1000;
const assignmentsMemoryCache = new Map<number, { data: AssignmentItem[]; timestamp: number }>();
const inFlightAssignments = new Map<number, Promise<AssignmentsResponse>>();

export const parseAssignmentRows = (rows: string[][], semester: number): AssignmentItem[] => {
  if (!rows || rows.length < 2) return [];

  const header = rows[0].map((h) => String(h || '').toLowerCase().trim().replace(/[^a-z0-9]/g, ''));
  const hasKnownHeader = header.some(
    (h) =>
      h.includes('name') ||
      h.includes('title') ||
      h.includes('assignment') ||
      h.includes('deadline') ||
      h.includes('duedate') ||
      h.includes('subject')
  );
  if (!hasKnownHeader) return [];

  const findCol = (aliases: string[], fallbackIdx: number): number => {
    for (const a of aliases) {
      const idx = header.findIndex((h) => h.includes(a));
      if (idx !== -1) return idx;
    }
    return fallbackIdx;
  };

  const hasIdCol = header.some((h) => h === 'id' || h.includes('assignmentid'));
  const idCol = hasIdCol ? findCol(['assignmentid', 'id'], 0) : -1;
  const nameCol = findCol(['assignmentname', 'assignment', 'name', 'title'], hasIdCol ? 1 : 0);
  const deadlineCol = findCol(['deadline', 'duedate', 'due', 'submission', 'date'], hasIdCol ? 2 : 1);
  const subjectCol = findCol(['subject', 'course', 'paper'], hasIdCol ? 3 : 2);
  const detailsCol = findCol(['details', 'description', 'desc', 'instructions', 'notes'], hasIdCol ? 4 : 3);
  const docCol = findCol(['document', 'doc', 'semesterdata', 'redirect', 'link', 'file'], hasIdCol ? 5 : 4);

  const list: AssignmentItem[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length === 0 || r.every((c) => !String(c || '').trim())) continue;

    const name = String(r[nameCol] || '').trim();
    const subject = String(r[subjectCol] || '').trim();
    if (!name && !subject) continue;

    const rawDeadline = String(r[deadlineCol] || '').trim();
    const normDeadline = rawDeadline ? normalizeDateString(rawDeadline).isoDate || rawDeadline : '';

    list.push({
      id: idCol >= 0 && r[idCol] ? String(r[idCol]).trim() : `asgn-s${semester}-${i}`,
      semester,
      name: name || 'Assignment',
      deadline: normDeadline,
      subject,
      details: detailsCol >= 0 ? String(r[detailsCol] || '').trim() : '',
      documentRef: docCol >= 0 ? String(r[docCol] || '').trim() : '',
    });
  }

  return list;
};

export const assignmentsService = {
  hasCachedAssignments(semester: number): boolean {
    const cached = assignmentsMemoryCache.get(semester);
    return Boolean(cached && Date.now() - cached.timestamp < CACHE_TTL_MS);
  },

  getCachedAssignments(semester: number): AssignmentItem[] | null {
    const cached = assignmentsMemoryCache.get(semester);
    if (!cached || Date.now() - cached.timestamp >= CACHE_TTL_MS) return null;
    return cached.data;
  },

  clearCache(semester?: number): void {
    if (typeof semester === 'number') {
      assignmentsMemoryCache.delete(semester);
      inFlightAssignments.delete(semester);
    } else {
      assignmentsMemoryCache.clear();
      inFlightAssignments.clear();
    }
  },

  async fetchSemesterAssignments(
    semester: number = 3,
    forceRefresh: boolean = false
  ): Promise<AssignmentsResponse> {
    if (!forceRefresh) {
      const cached = assignmentsMemoryCache.get(semester);
      if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
        return { success: true, data: cached.data };
      }
      const existing = inFlightAssignments.get(semester);
      if (existing) return existing;
    }

    const promise = this._fetchFromScriptOrSheet(semester, forceRefresh)
      .then((res) => {
        if (res.success && res.data) {
          assignmentsMemoryCache.set(semester, { data: res.data, timestamp: Date.now() });
        }
        return res;
      })
      .finally(() => {
        inFlightAssignments.delete(semester);
      });

    inFlightAssignments.set(semester, promise);
    return promise;
  },

  async _fetchFromScriptOrSheet(
    semester: number,
    forceRefresh: boolean
  ): Promise<AssignmentsResponse> {
    const sheetId = ASSIGNMENTS_SPREADSHEET_ID;

    // Path 1 (Fast ~440ms): Direct Google Sheets GViz CSV on semester tab (`Sem-1` .. `Sem-8`).
    // Guard against Google silently returning Tab 1 for a missing tab via `asgn-sN-` row IDs.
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
              const parsed = parseAssignmentRows(rows, semester);
              if (parsed.length > 0) {
                const wrongSem = parsed.some((a) => {
                  const m = a.id.match(/^asgn-s(\d+)-/i);
                  return m && Number(m[1]) !== semester;
                });
                if (!wrongSem) {
                  return { success: true, data: parsed };
                }
                break; // Missing tab fell back to another semester; use Apps Script
              }
              if (rows.length === 1) {
                const hdr = rows[0].map((h) => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, ''));
                if (hdr.some((h) => h.includes('deadline') || h.includes('assignment')) && hdr.some((h) => h.includes('subject'))) {
                  return { success: true, data: [] };
                }
              }
            }
          }
        } catch {
          // Try next tab candidate or fall through to Apps Script
        }
      }
    }

    // Path 2 (Fallback): Apps Script Web App (`Sem-1` .. `Sem-8`)
    try {
      const scriptUrl = adminSheetService.getScriptUrl();
      if (scriptUrl && sheetId) {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 8000);
        const url = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=GET_ASSIGNMENTS&semester=${semester}&spreadsheetId=${encodeURIComponent(sheetId)}&_cb=${Date.now()}`;
        const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(tid);
        if (res.ok) {
          const json = await res.json();
          if (json?.success && Array.isArray(json.assignments)) {
            const mapped: AssignmentItem[] = json.assignments
              .filter((item: any) => item && (item.name || item.subject))
              .map((item: any, idx: number) => {
                const rawDeadline = String(item.deadline || '').trim();
                const normDeadline = rawDeadline
                  ? normalizeDateString(rawDeadline).isoDate || rawDeadline
                  : '';
                return {
                  id: String(item.id || `asgn-s${semester}-${idx + 1}`),
                  semester,
                  name: String(item.name || '').trim(),
                  deadline: normDeadline,
                  subject: String(item.subject || '').trim(),
                  details: String(item.details || '').trim(),
                  documentRef: String(item.documentRef || item.document || '').trim(),
                };
              });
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
