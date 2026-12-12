import {
  ACADEMIC_CALENDAR_SPREADSHEET_ID,
  ACTIVITY_LOGS_DRIVE_FOLDER_ID,
  ADMIN_SPREADSHEET_ID,
  ALL_SEMESTERS,
  ASSIGNMENTS_SPREADSHEET_ID,
  ATTENDANCE_SCHEME2_SPREADSHEET_ID,
  ATTENDANCE_SCHEME3_SPREADSHEET_ID,
  EVENTS_SPREADSHEET_ID,
  EXAM_DATES_SPREADSHEET_ID,
  FACULTY_DIRECTORY_SPREADSHEET_ID,
  GOOGLE_DRIVE_API_KEY,
  NOTICES_ROOT_DRIVE_FOLDER_ID,
  NOTICES_SPREADSHEET_ID,
  PROFILE_SPREADSHEET_ID,
  SEATING_SPREADSHEET_ID,
  SEMESTER_ATTENDANCE_SHEETS,
  SEMESTER_DATA_ROOT_FOLDER_ID,
  SEMESTER_SHEETS_CONFIG,
  STUDY_MATERIAL_DRIVE_FOLDERS,
  TIMETABLE_SPREADSHEET_ID,
} from '../config/sheetsConfig';
import { adminSheetService } from './adminSheetService';
import { semesterDataService } from './semesterData';

export type HealthCategory = 'backend' | 'sheet' | 'marks' | 'attendance' | 'drive';
export type HealthStatus = 'ok' | 'warning' | 'error' | 'unconfigured';

export interface HealthCheckItem {
  id: string;
  name: string;
  category: HealthCategory;
  status: HealthStatus;
  latencyMs?: number;
  detail: string;
  resourceId?: string;
  openUrl?: string;
}

export interface SystemHealthReport {
  checkedAt: string;
  durationMs: number;
  items: HealthCheckItem[];
  counts: {
    ok: number;
    warning: number;
    error: number;
    unconfigured: number;
  };
}

function buildGvizProbeUrl(spreadsheetId: string, sheetName?: string): string {
  const isLocal =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
  const sheetParam = sheetName ? `&sheet=${encodeURIComponent(sheetName)}` : '';
  const path = `/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&tq=${encodeURIComponent(
    'SELECT A LIMIT 2'
  )}${sheetParam}&_=${Date.now()}`;
  return isLocal ? `/api/sheets-proxy${path}` : `https://docs.google.com${path}`;
}

async function probeSpreadsheet(opts: {
  id: string;
  name: string;
  category: HealthCategory;
  spreadsheetId: string;
  sheetName?: string;
  optional?: boolean;
}): Promise<HealthCheckItem> {
  const sid = (opts.spreadsheetId || '').trim();
  if (!sid) {
    return {
      id: opts.id,
      name: opts.name,
      category: opts.category,
      status: opts.optional ? 'unconfigured' : 'warning',
      detail: opts.optional ? 'Not configured (optional)' : 'Spreadsheet ID is missing in .env',
    };
  }

  const openUrl = `https://docs.google.com/spreadsheets/d/${sid}/edit`;
  const started = performance.now();
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 6500);
    const res = await fetch(buildGvizProbeUrl(sid, opts.sheetName), {
      cache: 'no-store',
      signal: ctrl.signal,
    });
    clearTimeout(tid);
    const latencyMs = Math.round(performance.now() - started);

    if (!res.ok) {
      return {
        id: opts.id,
        name: opts.name,
        category: opts.category,
        status: 'error',
        latencyMs,
        detail: `HTTP ${res.status} — check sheet sharing ("Anyone with link can view")`,
        resourceId: sid,
        openUrl,
      };
    }

    const text = await res.text();
    if (!text || text.trim().startsWith('<')) {
      return {
        id: opts.id,
        name: opts.name,
        category: opts.category,
        status: 'error',
        latencyMs,
        detail: 'Returned HTML instead of CSV (sheet is private or ID is invalid)',
        resourceId: sid,
        openUrl,
      };
    }

    return {
      id: opts.id,
      name: opts.name,
      category: opts.category,
      status: 'ok',
      latencyMs,
      detail: opts.sheetName ? `Connected (${opts.sheetName} tab readable)` : 'Connected & readable',
      resourceId: sid,
      openUrl,
    };
  } catch (err: any) {
    const latencyMs = Math.round(performance.now() - started);
    return {
      id: opts.id,
      name: opts.name,
      category: opts.category,
      status: 'error',
      latencyMs,
      detail: err?.name === 'AbortError' ? 'Timed out after 6.5s' : 'Network error reaching Google Sheets',
      resourceId: sid,
      openUrl,
    };
  }
}

async function probeDriveFolder(opts: {
  id: string;
  name: string;
  folderId: string;
  optional?: boolean;
}): Promise<HealthCheckItem> {
  const fid = (opts.folderId || '').trim();
  if (!fid) {
    return {
      id: opts.id,
      name: opts.name,
      category: 'drive',
      status: opts.optional ? 'unconfigured' : 'warning',
      detail: opts.optional ? 'Folder not created or linked yet' : 'Drive folder ID missing',
    };
  }

  const openUrl = `https://drive.google.com/drive/folders/${fid}`;
  if (!GOOGLE_DRIVE_API_KEY) {
    return {
      id: opts.id,
      name: opts.name,
      category: 'drive',
      status: 'warning',
      detail: 'Folder ID set, but VITE_GOOGLE_DRIVE_API_KEY is missing for direct check',
      resourceId: fid,
      openUrl,
    };
  }

  const started = performance.now();
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 6500);
    const metaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      fid
    )}?fields=id,name,mimeType&supportsAllDrives=true&key=${encodeURIComponent(GOOGLE_DRIVE_API_KEY)}`;
    const res = await fetch(metaUrl, { cache: 'no-store', signal: ctrl.signal });
    clearTimeout(tid);
    const latencyMs = Math.round(performance.now() - started);

    if (!res.ok) {
      return {
        id: opts.id,
        name: opts.name,
        category: 'drive',
        status: 'error',
        latencyMs,
        detail: `Drive API HTTP ${res.status} — folder may be private or deleted`,
        resourceId: fid,
        openUrl,
      };
    }

    const meta = await res.json();
    return {
      id: opts.id,
      name: opts.name,
      category: 'drive',
      status: 'ok',
      latencyMs,
      detail: `Folder "${meta?.name || fid}" accessible`,
      resourceId: fid,
      openUrl,
    };
  } catch (err: any) {
    const latencyMs = Math.round(performance.now() - started);
    return {
      id: opts.id,
      name: opts.name,
      category: 'drive',
      status: 'error',
      latencyMs,
      detail: err?.name === 'AbortError' ? 'Drive API timed out' : 'Network error reaching Google Drive API',
      resourceId: fid,
      openUrl,
    };
  }
}

async function probeAppsScript(): Promise<HealthCheckItem> {
  const scriptUrl = adminSheetService.getScriptUrl();
  if (!scriptUrl) {
    return {
      id: 'apps-script',
      name: 'Google Apps Script Web App',
      category: 'backend',
      status: 'error',
      detail: 'VITE_GOOGLE_SHEETS_ADMIN_API_URL is not configured',
    };
  }

  const started = performance.now();
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 8000);
    const url = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=SETTINGS&spreadsheetId=${encodeURIComponent(
      ADMIN_SPREADSHEET_ID
    )}&_cb=${Date.now()}`;
    const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
    clearTimeout(tid);
    const latencyMs = Math.round(performance.now() - started);

    if (!res.ok) {
      return {
        id: 'apps-script',
        name: 'Google Apps Script Web App',
        category: 'backend',
        status: 'error',
        latencyMs,
        detail: `Web App returned HTTP ${res.status}`,
      };
    }

    const json = await res.json();
    if (json && json.success) {
      return {
        id: 'apps-script',
        name: 'Google Apps Script Web App',
        category: 'backend',
        status: 'ok',
        latencyMs,
        detail: 'Deployment reachable & responding to SETTINGS',
      };
    }
    return {
      id: 'apps-script',
      name: 'Google Apps Script Web App',
      category: 'backend',
      status: 'warning',
      latencyMs,
      detail: json?.error || 'Script responded with non-success status',
    };
  } catch (err: any) {
    const latencyMs = Math.round(performance.now() - started);
    return {
      id: 'apps-script',
      name: 'Google Apps Script Web App',
      category: 'backend',
      status: 'error',
      latencyMs,
      detail: err?.name === 'AbortError' ? 'Timed out after 8s' : 'Failed to reach Apps Script Web App',
    };
  }
}

export const systemHealthService = {
  async runFullCheck(): Promise<SystemHealthReport> {
    const startedAt = performance.now();

    // Resolve dynamic Semester Data child folders from parent folder first
    const semDataFolderIds = await Promise.all(
      ALL_SEMESTERS.map(async (sem) => ({
        sem,
        id: await semesterDataService.resolveDriveFolderId(sem, true),
      }))
    );

    const tasks: Array<Promise<HealthCheckItem>> = [
      probeAppsScript(),

      // Core Sheets
      probeSpreadsheet({
        id: 'sheet-admin',
        name: 'Admin Control Sheet',
        category: 'sheet',
        spreadsheetId: ADMIN_SPREADSHEET_ID,
        sheetName: 'Settings',
      }),
      probeSpreadsheet({
        id: 'sheet-profile',
        name: 'Student Profiles Sheet',
        category: 'sheet',
        spreadsheetId: PROFILE_SPREADSHEET_ID,
      }),
      probeSpreadsheet({
        id: 'sheet-notices',
        name: 'Notices Sheet',
        category: 'sheet',
        spreadsheetId: NOTICES_SPREADSHEET_ID,
      }),
      probeSpreadsheet({
        id: 'sheet-timetable',
        name: 'Timetable Sheet',
        category: 'sheet',
        spreadsheetId: TIMETABLE_SPREADSHEET_ID,
      }),
      probeSpreadsheet({
        id: 'sheet-exams',
        name: 'Exam Dates Sheet',
        category: 'sheet',
        spreadsheetId: EXAM_DATES_SPREADSHEET_ID,
      }),
      probeSpreadsheet({
        id: 'sheet-calendar',
        name: 'Academic Calendar Sheet',
        category: 'sheet',
        spreadsheetId: ACADEMIC_CALENDAR_SPREADSHEET_ID,
      }),
      probeSpreadsheet({
        id: 'sheet-events',
        name: 'Events & Competitions Sheet',
        category: 'sheet',
        spreadsheetId: EVENTS_SPREADSHEET_ID,
      }),
      probeSpreadsheet({
        id: 'sheet-faculty',
        name: 'Faculty Directory Sheet',
        category: 'sheet',
        spreadsheetId: FACULTY_DIRECTORY_SPREADSHEET_ID,
      }),
      probeSpreadsheet({
        id: 'sheet-seating',
        name: 'Exam Seating Sheet',
        category: 'sheet',
        spreadsheetId: SEATING_SPREADSHEET_ID,
      }),
      probeSpreadsheet({
        id: 'sheet-assignments',
        name: 'Assignments & Deadlines Sheet',
        category: 'sheet',
        spreadsheetId: ASSIGNMENTS_SPREADSHEET_ID,
      }),

      // Sem 1-8 Marks Sheets
      ...ALL_SEMESTERS.map((sem) =>
        probeSpreadsheet({
          id: `marks-sem-${sem}`,
          name: `Semester ${sem} Marks Sheet`,
          category: 'marks',
          spreadsheetId: SEMESTER_SHEETS_CONFIG[sem]?.spreadsheetId || '',
          sheetName: SEMESTER_SHEETS_CONFIG[sem]?.sheetName || 'Master-Sheet',
          optional: sem > 3,
        })
      ),

      // Sem 1-8 Attendance Sheets
      ...ALL_SEMESTERS.map((sem) =>
        probeSpreadsheet({
          id: `attendance-sem-${sem}`,
          name: `Semester ${sem} Attendance Sheet`,
          category: 'attendance',
          spreadsheetId: SEMESTER_ATTENDANCE_SHEETS[sem] || '',
          optional: sem !== 3,
        })
      ),
      ...(ATTENDANCE_SCHEME2_SPREADSHEET_ID
        ? [
            probeSpreadsheet({
              id: 'sheet-attendance-2',
              name: 'Attendance Scheme 2 (TL)',
              category: 'attendance',
              spreadsheetId: ATTENDANCE_SCHEME2_SPREADSHEET_ID,
              optional: true,
            }),
          ]
        : []),
      ...(ATTENDANCE_SCHEME3_SPREADSHEET_ID
        ? [
            probeSpreadsheet({
              id: 'sheet-attendance-3',
              name: 'Attendance Scheme 3 (T)',
              category: 'attendance',
              spreadsheetId: ATTENDANCE_SCHEME3_SPREADSHEET_ID,
              optional: true,
            }),
          ]
        : []),

      // Drive Folders
      probeDriveFolder({
        id: 'drive-activity',
        name: 'Activity Logs Folder',
        folderId: ACTIVITY_LOGS_DRIVE_FOLDER_ID,
      }),
      probeDriveFolder({
        id: 'drive-notices',
        name: 'Notices Attachments Folder',
        folderId: NOTICES_ROOT_DRIVE_FOLDER_ID,
      }),
      probeDriveFolder({
        id: 'drive-semdata-root',
        name: 'Semester Data Root Folder',
        folderId: SEMESTER_DATA_ROOT_FOLDER_ID,
      }),
      ...semDataFolderIds.map(({ sem, id }) =>
        probeDriveFolder({
          id: `drive-semdata-${sem}`,
          name: `Semester Data — Sem ${sem}`,
          folderId: id,
          optional: sem > 4,
        })
      ),
      ...ALL_SEMESTERS.map((sem) =>
        probeDriveFolder({
          id: `drive-study-${sem}`,
          name: `Study Material — Sem ${sem}`,
          folderId: STUDY_MATERIAL_DRIVE_FOLDERS[sem]?.id || '',
          optional: sem > 4,
        })
      ),
    ];

    const items = await Promise.all(tasks);
    const counts = {
      ok: items.filter((i) => i.status === 'ok').length,
      warning: items.filter((i) => i.status === 'warning').length,
      error: items.filter((i) => i.status === 'error').length,
      unconfigured: items.filter((i) => i.status === 'unconfigured').length,
    };

    return {
      checkedAt: new Date().toISOString(),
      durationMs: Math.round(performance.now() - startedAt),
      items,
      counts,
    };
  },
};
