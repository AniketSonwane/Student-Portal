import { adminSheetService } from './adminSheetService';
import { portalFetch as fetch } from './portal';
import { EVENTS_SPREADSHEET_ID } from '../config/sheetsConfig';
import { PortalEventItem, PortalEventsResponse } from '../types/events';
import { normalizeDateString } from './examDates';
import { parseCSVRows } from './profile';

const CACHE_TTL_MS = 2 * 60 * 1000;
let eventsMemoryCache: { data: PortalEventItem[]; timestamp: number } | null = null;
let inFlightEvents: Promise<PortalEventsResponse> | null = null;

const isMeaningful = (val: string | undefined): boolean => {
  const s = (val || '').trim();
  if (!s) return false;
  const lower = s.toLowerCase();
  return lower !== 'na' && lower !== 'n/a' && lower !== '-' && lower !== 'none' && lower !== 'nil';
};

export const parsePortalEventsRows = (rows: string[][]): PortalEventItem[] => {
  if (!rows || rows.length < 2) return [];
  const header = rows[0].map((h) => h.toLowerCase().trim().replace(/[\s_-]+/g, ''));

  const findCol = (aliases: string[], fallbackIdx: number): number => {
    for (const a of aliases) {
      const idx = header.findIndex((h) => h.includes(a));
      if (idx !== -1) return idx;
    }
    return fallbackIdx;
  };

  // Detect whether there is an ID column or if row starts straight with Title
  const hasIdCol = header[0] === 'id' || header.some((h) => h === 'id' || h === 'eventid');
  const offset = hasIdCol ? 0 : -1;

  const idCol = hasIdCol ? findCol(['id'], 0) : -1;
  const titleCol = findCol(['title', 'event', 'name', 'competition'], 1 + offset);
  const dateCol = findCol(['date'], 2 + offset);
  const timingCol = findCol(['timing', 'time', 'schedule'], 3 + offset);
  const descCol = findCol(['description', 'descriptions', 'details', 'about'], 4 + offset);
  const linkCol = findCol(['link', 'links', 'url', 'register', 'registration'], 5 + offset);
  const contactCol = findCol(['contact', 'phone', 'email', 'coordinator'], 6 + offset);

  const events: PortalEventItem[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || !r[titleCol]?.trim()) continue;

    const title = r[titleCol].trim();
    const rawDate = (r[dateCol] || '').trim();
    const norm = rawDate
      ? normalizeDateString(rawDate)
      : { isoDate: '', formattedDate: 'TBA', dayOfWeek: '' };

    const link = linkCol >= 0 && isMeaningful(r[linkCol]) ? r[linkCol].trim() : undefined;
    const contact = contactCol >= 0 && isMeaningful(r[contactCol]) ? r[contactCol].trim() : undefined;

    events.push({
      id: idCol >= 0 && r[idCol]?.trim() ? r[idCol].trim() : `evt-${i}`,
      title,
      date: norm.isoDate || rawDate,
      formattedDate: norm.formattedDate || rawDate || 'TBA',
      dayOfWeek: norm.dayOfWeek || '',
      timing: timingCol >= 0 && isMeaningful(r[timingCol]) ? r[timingCol].trim() : 'TBA',
      description: descCol >= 0 && r[descCol]?.trim() ? r[descCol].trim() : '',
      link,
      contact,
    });
  }

  return events.sort((a, b) => a.date.localeCompare(b.date));
};

export const eventsService = {
  clearCache() {
    eventsMemoryCache = null;
  },

  async fetchEvents(forceRefresh: boolean = false): Promise<PortalEventsResponse> {
    if (!forceRefresh) {
      if (eventsMemoryCache && Date.now() - eventsMemoryCache.timestamp < CACHE_TTL_MS) {
        return { success: true, data: eventsMemoryCache.data };
      }
      if (inFlightEvents) return inFlightEvents;
    }

    const promise = this._fetchFromScriptOrSheet(forceRefresh)
      .then((res) => {
        if (res.success && res.data) {
          eventsMemoryCache = { data: res.data, timestamp: Date.now() };
        }
        return res;
      })
      .finally(() => {
        inFlightEvents = null;
      });

    inFlightEvents = promise;
    return promise;
  },

  async _fetchFromScriptOrSheet(forceRefresh: boolean): Promise<PortalEventsResponse> {
    const sheetId = EVENTS_SPREADSHEET_ID;

    // Path 1 (Fast ~405ms): Google Sheets GViz CSV (single tab; trusts valid header even when 0 events)
    if (sheetId) {
      const isDev = import.meta.env.DEV;
      const cb = forceRefresh ? `&_cb=${Date.now()}` : '';
      const tabCandidates = ['Events', 'Events & Competitions', ''];
      for (const tab of tabCandidates) {
        const sheetParam = tab ? `&sheet=${encodeURIComponent(tab)}` : '';
        const url = isDev
          ? `/api/sheets-proxy/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv${sheetParam}${cb}`
          : `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv${sheetParam}${cb}`;
        try {
          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 5000);
          const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
          clearTimeout(tid);
          if (res.ok) {
            const text = await res.text();
            if (text && text.length > 15 && !text.includes('<!DOCTYPE html>')) {
              const rows = parseCSVRows(text);
              const parsed = parsePortalEventsRows(rows);
              if (parsed.length > 0) {
                return { success: true, data: parsed };
              }
              if (rows.length === 1) {
                const hdr = rows[0].map((h) => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, ''));
                if (hdr.some((h) => h.includes('title') || h.includes('event')) && hdr.some((h) => h.includes('date') || h.includes('timing'))) {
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

    // Path 2 (Fallback): Google Apps Script Web App (`GET_EVENTS`)
    try {
      const scriptUrl = adminSheetService.getScriptUrl();
      if (scriptUrl && sheetId) {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 8000);
        const url = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=GET_EVENTS&spreadsheetId=${encodeURIComponent(sheetId)}&_cb=${Date.now()}`;
        const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(tid);
        if (res.ok) {
          const json = await res.json();
          if (json?.success && Array.isArray(json.events)) {
            const mapped: PortalEventItem[] = json.events
              .filter((ev: any) => ev && ev.title)
              .map((ev: any, idx: number) => {
                const rawDate = String(ev.date || '').trim();
                const norm = rawDate
                  ? normalizeDateString(rawDate)
                  : { isoDate: '', formattedDate: 'TBA', dayOfWeek: '' };
                const link = isMeaningful(ev.link) ? String(ev.link).trim() : undefined;
                const contact = isMeaningful(ev.contact) ? String(ev.contact).trim() : undefined;
                return {
                  id: String(ev.id || `evt-${idx}`),
                  title: String(ev.title).trim(),
                  date: norm.isoDate || rawDate,
                  formattedDate: norm.formattedDate || rawDate || 'TBA',
                  dayOfWeek: norm.dayOfWeek || '',
                  timing: isMeaningful(ev.timing) ? String(ev.timing).trim() : 'TBA',
                  description: String(ev.description || '').trim(),
                  link,
                  contact,
                };
              })
              .sort((a: PortalEventItem, b: PortalEventItem) => a.date.localeCompare(b.date));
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
