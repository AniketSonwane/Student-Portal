import { portalFetch as fetch } from './portal';
import {
  ACTIVITY_LOGS_DRIVE_FOLDER_ID,
  ADMIN_SPREADSHEET_ID,
  GOOGLE_DRIVE_API_KEY,
} from '../config/sheetsConfig';
import { adminSheetService } from './adminSheetService';

export interface SectionStat {
  section: string;
  totalEvents: number;
  pageOpens: number;
  uniqueStudents: number;
}

export interface DownloadStat {
  item: string;
  section: string;
  count: number;
  uniqueStudents: number;
}

export interface SearchStat {
  query: string;
  section: string;
  count: number;
  uniqueStudents: number;
}

export interface StudentStat {
  usn: string;
  name: string;
  count: number;
  lastAt: string;
}

export interface DeviceStat {
  device: string;
  count: number;
}

export interface ActivityAnalyticsData {
  daysWindow: number;
  summary: {
    totalEvents: number;
    activeStudents: number;
    pageOpens: number;
    downloads: number;
    searches: number;
    itemOpens: number;
  };
  topSections: SectionStat[];
  topDownloads: DownloadStat[];
  topSearches: SearchStat[];
  topStudents: StudentStat[];
  devices: DeviceStat[];
  source: 'apps-script' | 'drive-fallback';
}

function aggregateEvents(
  events: Array<{
    usn?: string;
    studentName?: string;
    timestamp?: string;
    type?: string;
    section?: string;
    detail?: string;
    device?: string;
  }>,
  daysWindow: number
): Omit<ActivityAnalyticsData, 'source'> {
  const cutoffMs = daysWindow > 0 ? Date.now() - daysWindow * 24 * 60 * 60 * 1000 : 0;
  let totalEvents = 0;
  let pageOpens = 0;
  let downloads = 0;
  let searches = 0;
  let itemOpens = 0;

  const sectionMap = new Map<string, { name: string; total: number; pageOpens: number; users: Set<string> }>();
  const downloadMap = new Map<string, { label: string; section: string; count: number; users: Set<string> }>();
  const searchMap = new Map<string, { query: string; section: string; count: number; users: Set<string> }>();
  const deviceMap = new Map<string, number>();
  const studentMap = new Map<string, StudentStat>();

  for (const ev of events) {
    const tsMs = ev.timestamp ? new Date(ev.timestamp).getTime() : 0;
    if (cutoffMs && tsMs && tsMs < cutoffMs) continue;

    const usn = String(ev.usn || '').trim().toUpperCase() || 'UNKNOWN';
    const type = String(ev.type || 'PAGE_OPEN').trim().toUpperCase();
    const section = String(ev.section || 'Portal').trim() || 'Portal';
    const detail = String(ev.detail || '').trim();
    const device = String(ev.device || 'Unknown').trim() || 'Unknown';

    totalEvents++;

    const st = studentMap.get(usn) || {
      usn,
      name: String(ev.studentName || ''),
      count: 0,
      lastAt: ev.timestamp || '',
    };
    st.count++;
    if (ev.studentName && !st.name) st.name = String(ev.studentName);
    if (ev.timestamp && ev.timestamp > st.lastAt) st.lastAt = ev.timestamp;
    studentMap.set(usn, st);

    deviceMap.set(device, (deviceMap.get(device) || 0) + 1);

    const sec = sectionMap.get(section) || {
      name: section,
      total: 0,
      pageOpens: 0,
      users: new Set<string>(),
    };
    sec.total++;
    sec.users.add(usn);

    if (type === 'PAGE_OPEN') {
      pageOpens++;
      sec.pageOpens++;
    } else if (type === 'DOWNLOAD') {
      downloads++;
      const dlName = detail.replace(/^Downloaded:\s*/i, '').trim() || section;
      const dlKey = `${dlName}||${section}`;
      const dl = downloadMap.get(dlKey) || {
        label: dlName,
        section,
        count: 0,
        users: new Set<string>(),
      };
      dl.count++;
      dl.users.add(usn);
      downloadMap.set(dlKey, dl);
    } else if (type === 'SEARCH') {
      searches++;
      const qClean = detail.replace(/^Searched:\s*/i, '').replace(/^"(.*)"$/, '$1').trim();
      if (qClean) {
        const qKey = `${qClean.toLowerCase()}||${section}`;
        const qObj = searchMap.get(qKey) || {
          query: qClean,
          section,
          count: 0,
          users: new Set<string>(),
        };
        qObj.count++;
        qObj.users.add(usn);
        searchMap.set(qKey, qObj);
      }
    } else if (type === 'ITEM_OPEN') {
      itemOpens++;
    }

    sectionMap.set(section, sec);
  }

  return {
    daysWindow,
    summary: {
      totalEvents,
      activeStudents: studentMap.size,
      pageOpens,
      downloads,
      searches,
      itemOpens,
    },
    topSections: Array.from(sectionMap.values())
      .map((s) => ({
        section: s.name,
        totalEvents: s.total,
        pageOpens: s.pageOpens,
        uniqueStudents: s.users.size,
      }))
      .sort((a, b) => b.totalEvents - a.totalEvents),
    topDownloads: Array.from(downloadMap.values())
      .map((d) => ({
        item: d.label,
        section: d.section,
        count: d.count,
        uniqueStudents: d.users.size,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 30),
    topSearches: Array.from(searchMap.values())
      .map((q) => ({
        query: q.query,
        section: q.section,
        count: q.count,
        uniqueStudents: q.users.size,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 30),
    topStudents: Array.from(studentMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 25),
    devices: Array.from(deviceMap.entries())
      .map(([device, count]) => ({ device, count }))
      .sort((a, b) => b.count - a.count),
  };
}

const ANALYTICS_CACHE_TTL_MS = 2 * 60 * 1000;
const DRIVE_BATCH_CONCURRENCY = 15;

let cachedRawEvents: { timestamp: number; events: any[] } | null = null;
const cachedBackendResults = new Map<number, { timestamp: number; data: ActivityAnalyticsData }>();

async function fetchEventsViaDriveV3(): Promise<any[] | null> {
  if (!GOOGLE_DRIVE_API_KEY || !ACTIVITY_LOGS_DRIVE_FOLDER_ID) return null;
  try {
    const q = `'${ACTIVITY_LOGS_DRIVE_FOLDER_ID.replace(/'/g, "\\'")}' in parents and trashed = false`;
    const jsonlFiles: Array<{ id: string; name: string }> = [];
    let pageToken = '';

    do {
      const listUrl =
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}` +
        `&pageSize=200&fields=${encodeURIComponent('nextPageToken,files(id,name)')}` +
        `&supportsAllDrives=true&includeItemsFromAllDrives=true` +
        `&key=${encodeURIComponent(GOOGLE_DRIVE_API_KEY)}` +
        (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
      const listRes = await fetch(listUrl, { cache: 'no-store' });
      if (!listRes.ok) return null;
      const listJson = await listRes.json();
      for (const f of listJson.files || []) {
        const name = String(f.name || '');
        if (name.toLowerCase().endsWith('.jsonl') && !name.includes('_archive')) {
          jsonlFiles.push({ id: String(f.id), name });
        }
      }
      pageToken = String(listJson.nextPageToken || '');
    } while (pageToken);

    const allEvents: any[] = [];
    for (let i = 0; i < jsonlFiles.length; i += DRIVE_BATCH_CONCURRENCY) {
      const batch = jsonlFiles.slice(i, i + DRIVE_BATCH_CONCURRENCY);
      await Promise.all(
        batch.map(async (f) => {
          try {
            const mediaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
              f.id
            )}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(GOOGLE_DRIVE_API_KEY)}`;
            const r = await fetch(mediaUrl, { cache: 'no-store' });
            if (!r.ok) return;
            const text = await r.text();
            const usnFallback = f.name.slice(0, -6).toUpperCase();
            for (const line of text.split(/\r?\n/)) {
              const trimmed = line.trim();
              if (!trimmed) continue;
              try {
                const parsed = JSON.parse(trimmed);
                if (parsed && typeof parsed === 'object') {
                  if (!parsed.usn) parsed.usn = usnFallback;
                  allEvents.push(parsed);
                }
              } catch {}
            }
          } catch {}
        })
      );
    }

    return allEvents;
  } catch {
    return null;
  }
}

export const activityAnalyticsService = {
  async fetchAnalytics(
    daysWindow = 30,
    forceRefresh = false
  ): Promise<{
    success: boolean;
    data?: ActivityAnalyticsData;
    error?: string;
  }> {
    const now = Date.now();

    // Instant client-side re-aggregation when switching 7d / 30d / All-time tabs
    if (!forceRefresh && cachedRawEvents && now - cachedRawEvents.timestamp < ANALYTICS_CACHE_TTL_MS) {
      return {
        success: true,
        data: {
          ...aggregateEvents(cachedRawEvents.events, daysWindow),
          source: 'drive-fallback',
        },
      };
    }

    // Fast-path 1: Direct Drive v3 parallel fetch (~2.5s for 44 files vs 34.3s sequential in Apps Script; 0 Netlify credits)
    const driveEvents = await fetchEventsViaDriveV3();
    if (driveEvents !== null) {
      cachedRawEvents = { timestamp: Date.now(), events: driveEvents };
      return {
        success: true,
        data: {
          ...aggregateEvents(driveEvents, daysWindow),
          source: 'drive-fallback',
        },
      };
    }

    // Check short cached Apps Script result when Drive API is unavailable
    const cachedBackend = cachedBackendResults.get(daysWindow);
    if (!forceRefresh && cachedBackend && now - cachedBackend.timestamp < ANALYTICS_CACHE_TTL_MS) {
      return { success: true, data: cachedBackend.data };
    }

    // Fallback: Apps Script (now parallel UrlFetchApp.fetchAll + 5-min CacheService cache)
    const scriptUrl = adminSheetService.getScriptUrl();
    if (scriptUrl) {
      try {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 18000);
        const url = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=GET_ACTIVITY_ANALYTICS&folderId=${encodeURIComponent(
          ACTIVITY_LOGS_DRIVE_FOLDER_ID
        )}&spreadsheetId=${encodeURIComponent(ADMIN_SPREADSHEET_ID)}&days=${daysWindow}&_cb=${Date.now()}`;
        const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(tid);
        if (res.ok) {
          const json = await res.json();
          if (json?.success && json.summary) {
            const parsed: ActivityAnalyticsData = {
              daysWindow: json.daysWindow ?? daysWindow,
              summary: json.summary,
              topSections: json.topSections || [],
              topDownloads: json.topDownloads || [],
              topSearches: json.topSearches || [],
              topStudents: json.topStudents || [],
              devices: json.devices || [],
              source: 'apps-script',
            };
            cachedBackendResults.set(daysWindow, { timestamp: Date.now(), data: parsed });
            return { success: true, data: parsed };
          }
        }
      } catch {
        // Fall through to error below
      }
    }

    return {
      success: false,
      error: 'Could not load activity analytics. Check Drive folder access or redeploy the latest Apps Script.',
    };
  },
};
