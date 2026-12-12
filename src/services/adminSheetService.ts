import {
  LoginLog,
  ChangeRequest,
  PortalSettings,
  AdminStats,
  BlockedUser,
  PortalSectionKey,
  PortalSectionStatus,
  PortalSectionsConfig,
  PORTAL_SECTION_DEFINITIONS,
  ScheduleOverrideMode,
  StudentActivityEvent,
} from '../types/admin';
import { AttendanceDatabaseConfig, AttendanceSheetMode } from '../types/attendance';
import { profileService } from './profile';
import { marksService } from './marks';
import { cleanupUnnecessaryStorage } from '../utils/cleanStorage';
import {
  TIMETABLE_SPREADSHEET_ID,
  EXAM_DATES_SPREADSHEET_ID,
  ACADEMIC_CALENDAR_SPREADSHEET_ID,
  EVENTS_SPREADSHEET_ID,
  FACULTY_DIRECTORY_SPREADSHEET_ID,
  SEATING_SPREADSHEET_ID,
  ASSIGNMENTS_SPREADSHEET_ID,
  ADMIN_SPREADSHEET_ID,
  ACTIVITY_LOGS_DRIVE_FOLDER_ID,
  PROFILE_SPREADSHEET_ID,
  ATTENDANCE_SPREADSHEET_ID,
  ATTENDANCE_SCHEME2_SPREADSHEET_ID,
  ATTENDANCE_SCHEME3_SPREADSHEET_ID,
  SEMESTER_SHEETS_CONFIG,
} from '../config/sheetsConfig';
import { parseCSV } from './sheetParser';

const STORAGE_KEYS = {
  LOGS: 'student_portal_admin_logs',
  REQUESTS: 'student_portal_admin_change_requests',
  SETTINGS: 'student_portal_admin_settings',
  PORTAL_SECTIONS: 'student_portal_admin_sections',
  ADMIN_AUTH: 'student_portal_admin_authenticated',
  SHEET_URL: 'student_portal_admin_sheet_url',
  BLOCKED_USERS: 'student_portal_admin_blocked_users',
  RECENTLY_BLOCKED: 'student_portal_admin_recently_blocked',
  RECENTLY_UNBLOCKED: 'student_portal_admin_recently_unblocked',
};

const RECONCILIATION_TTL_MS = 5 * 60 * 1000;
const BLOCKED_USERS_SHEET_NAMES = ['blocked users', 'Blocked Users', 'BlockedUsers'];
const PORTAL_SECTIONS_SHEET_NAMES = ['PortalSections', 'portal sections', 'Portal Sections'];
const INVALID_IDENTIFIERS = new Set(['', 'na', 'n/a', 'none', '-', 'null', 'undefined']);

export const DEFAULT_PORTAL_SECTIONS: PortalSectionsConfig = {
  profile: 'enabled',
  marks: 'enabled',
  semester_data: 'enabled',
  study_material: 'enabled',
  attendance: 'enabled',
  timetable: 'enabled',
  exam_dates: 'enabled',
  academic_calendar: 'enabled',
  events: 'enabled',
  faculty_directory: 'enabled',
  seating: 'enabled',
  assignments: 'enabled',
  notices: 'enabled',
  settings: 'enabled',
};

const VALID_SECTION_KEYS = new Set<string>(PORTAL_SECTION_DEFINITIONS.map((d) => d.key));

const VALID_ATTENDANCE_MODES = new Set<AttendanceSheetMode>([
  'subject_lecture_total',
  'subject_total',
  'total_only',
]);

function safeIsoTimestamp(value: unknown): string {
  if (!value) return new Date().toISOString();
  const parsed = new Date(value as string | number | Date);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

function parseLoginLogRows(
  rows: unknown[][],
  isAdminEmail: (email: string) => boolean
): LoginLog[] {
  if (!Array.isArray(rows) || rows.length <= 1) return [];

  const parsed: LoginLog[] = [];
  const seenIds = new Set<string>();

  // Walk newest-to-oldest directly so we avoid an extra array.reverse() pass
  for (let i = rows.length - 1; i >= 1; i--) {
    const row = rows[i];
    if (!row || !row[0]) continue;

    const id = String(row[0]);
    if (id.startsWith('log-10') || id.startsWith('test-') || seenIds.has(id)) {
      continue;
    }

    const email = String(row[4] || '');
    const reason = String(row[7] || '');
    if (isAdminEmail(email) || reason.includes('Admin')) {
      continue;
    }

    seenIds.add(id);
    const rawStatus = String(row[5] || '').toUpperCase();
    parsed.push({
      id,
      timestamp: safeIsoTimestamp(row[1]),
      student_name: String(row[2] || 'Unknown User'),
      usn: String(row[3] || 'N/A'),
      email,
      status:
        rawStatus === 'DENIED' || rawStatus === 'BLOCKED'
          ? (rawStatus as any)
          : 'SUCCESS',
      device: String(row[6] || 'Web Browser'),
      reason,
    });
  }

  return parsed;
}

function normalizeAttendanceMode(val: unknown): AttendanceSheetMode {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'tl' || s === '2' || s === 'subject_total') return 'subject_total';
  if (s === 't' || s === '3' || s === 'total_only') return 'total_only';
  if (s === 'tln' || s === '1' || s === 'subject_lecture_total') return 'subject_lecture_total';
  return VALID_ATTENDANCE_MODES.has(s as AttendanceSheetMode)
    ? (s as AttendanceSheetMode)
    : 'subject_lecture_total';
}

function attendanceModeToShortFormat(mode: AttendanceSheetMode): 'TLN' | 'TL' | 'T' {
  if (mode === 'subject_total') return 'TL';
  if (mode === 'total_only') return 'T';
  return 'TLN';
}

function applySettingKeyValue(settings: PortalSettings, rawKey: unknown, rawVal: unknown) {
  const key = String(rawKey || '').trim().toLowerCase();
  if (!key || rawVal === undefined || rawVal === null) return;
  const valStr = String(rawVal).trim();

  if (key === 'is_locked') {
    settings.is_locked = rawVal === true || valStr.toUpperCase() === 'TRUE';
  } else if (key === 'lock_reason' && valStr) {
    settings.lock_reason = valStr;
  } else if (key === 'current_semester' && valStr) {
    const parsedSem = parseInt(valStr, 10);
    if (!isNaN(parsedSem) && parsedSem >= 1 && parsedSem <= 8) {
      settings.current_semester = parsedSem;
    }
  } else if ((key === 'attendance_format' || key === 'attendance_sheet_mode') && valStr) {
    settings.attendance_sheet_mode = normalizeAttendanceMode(valStr);
  } else if (key === 'attendance_sheet_1_id') {
    settings.attendance_sheet_1_id = valStr;
  } else if (key === 'attendance_sheet_1_tab') {
    settings.attendance_sheet_1_tab = valStr;
  } else if (key === 'attendance_sheet_2_id') {
    settings.attendance_sheet_2_id = valStr;
  } else if (key === 'attendance_sheet_2_tab') {
    settings.attendance_sheet_2_tab = valStr;
  } else if (key === 'attendance_sheet_3_id') {
    settings.attendance_sheet_3_id = valStr;
  } else if (key === 'attendance_sheet_3_tab') {
    settings.attendance_sheet_3_tab = valStr;
  } else if (key === 'schedule_mode' && valStr) {
    const m = valStr.toLowerCase();
    settings.schedule_mode = m === 'holiday' || m === 'break' ? m : 'auto';
  } else if (key === 'schedule_holiday_date') {
    settings.schedule_holiday_date = valStr;
  } else if (key === 'schedule_resume_date') {
    settings.schedule_resume_date = valStr;
  } else if (key === 'schedule_reason') {
    settings.schedule_reason = valStr;
  }
}

function normalizePortalSectionStatus(val: unknown): PortalSectionStatus {
  if (val === true) return 'enabled';
  if (val === false) return 'disabled';
  if (val === undefined || val === null) return 'enabled';
  const s = String(val).trim().toLowerCase();
  if (s === 'maintenance' || s === 'maint' || s === 'locked') {
    return 'maintenance';
  }
  if (
    s === 'disabled' ||
    s === 'disable' ||
    s === 'false' ||
    s === '0' ||
    s === 'no' ||
    s === 'off' ||
    s === 'hidden'
  ) {
    return 'disabled';
  }
  return 'enabled';
}

function normalizePortalSections(input?: Partial<Record<string, unknown>> | null): PortalSectionsConfig {
  const result: PortalSectionsConfig = { ...DEFAULT_PORTAL_SECTIONS };
  if (!input || typeof input !== 'object') return result;

  for (const key of Object.keys(DEFAULT_PORTAL_SECTIONS) as PortalSectionKey[]) {
    if (Object.prototype.hasOwnProperty.call(input, key)) {
      result[key] = normalizePortalSectionStatus(input[key]);
    }
  }
  return result;
}

function arePortalSectionsEqual(a: PortalSectionsConfig, b: PortalSectionsConfig): boolean {
  return (Object.keys(DEFAULT_PORTAL_SECTIONS) as PortalSectionKey[]).every(
    (k) => a[k] === b[k]
  );
}

function parsePortalSectionsRows(rows: any[][], requireHeader: boolean): PortalSectionsConfig | null {
  if (!Array.isArray(rows) || rows.length === 0) {
    return null;
  }

  const first0 = String(rows[0]?.[0] || '').trim().toLowerCase();
  const hasHeader =
    first0.includes('section') || first0 === 'key' || first0 === 'id';

  if (requireHeader && !hasHeader) {
    // Also accept headerless if col 0 is already a valid section key
    if (!VALID_SECTION_KEYS.has(first0)) {
      return null;
    }
  }

  const startIndex = hasHeader ? 1 : 0;
  const parsed: Partial<Record<string, unknown>> = {};
  let foundAny = false;

  for (let i = startIndex; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length < 2) continue;
    const rawKey = String(r[0] || '')
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_');
    if (!VALID_SECTION_KEYS.has(rawKey)) continue;

    // Sheet columns: [Section Key, Label, Enabled, Updated At, Updated By]
    // Fallback if only 2 columns: [Section Key, Enabled]
    const rawEnabled = r.length >= 3 && r[2] !== undefined && String(r[2]).trim() !== ''
      ? r[2]
      : r[1];
    parsed[rawKey] = rawEnabled;
    foundAny = true;
  }

  return foundAny ? normalizePortalSections(parsed) : null;
}

function normalizeIdentifier(val: string): string {
  return val.trim().toLowerCase().replace('@sbit.', '@sbjit.');
}

function isBlockedUsersHeader(row: any[]): boolean {
  if (!row || row.length < 2) return false;
  const c0 = String(row[0] || '').trim().toLowerCase();
  const c1 = String(row[1] || '').trim().toLowerCase();
  const c3 = String(row[3] || '').trim().toLowerCase();
  if (c3 === 'usn') return false;
  return c0 === 'timestamp' && (c1.includes('user') || c1 === 'id' || c1.includes('usn'));
}

function parseBlockedUserRows(rows: any[][], requireHeader: boolean): BlockedUser[] | null {
  if (!Array.isArray(rows) || rows.length === 0) {
    return requireHeader ? null : [];
  }
  const hasHeader = isBlockedUsersHeader(rows[0]) ||
    String(rows[0][1] || '').trim().toLowerCase().includes('user');
  if (requireHeader && !isBlockedUsersHeader(rows[0])) {
    return null;
  }

  const startIndex = hasHeader ? 1 : 0;
  const parsed: BlockedUser[] = [];
  for (let i = startIndex; i < rows.length; i++) {
    const r = rows[i];
    if (!r || !r[1]) continue;
    const userId = String(r[1]).trim();
    if (!userId) continue;
    let timestamp = new Date().toISOString();
    if (r[0]) {
      const d = new Date(r[0]);
      if (!isNaN(d.getTime())) timestamp = d.toISOString();
    }
    parsed.push({
      timestamp,
      userId,
      studentName: r[2] ? String(r[2]).trim() : undefined,
      reason: r[3] ? String(r[3]).trim() : undefined,
      blockedBy: r[4] ? String(r[4]).trim() : undefined,
    });
  }
  parsed.reverse();
  return parsed;
}


const MAIN_GOOGLE_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbyv6WQLNP80abRPNASdB5oGcOZNGAbKw3fb5cx1MvGwsABM2NW2hhmnRR9Qw4iZCgml/exec';

export const adminSheetService = {
  /**
   * Get configured Google Apps Script Web App URL for Dashboard Login & Audit Logging
   */
  getScriptUrl(): string {
    const envUrl =
      (import.meta.env.VITE_GOOGLE_SHEETS_ADMIN_API_URL as string) ||
      (import.meta.env.VITE_ADMIN_SHEET_URL as string) ||
      '';
    if (envUrl && envUrl.startsWith('https://script.google.com')) {
      return envUrl;
    }
    const stored = localStorage.getItem(STORAGE_KEYS.SHEET_URL);
    if (stored && !stored.startsWith('https://script.google.com')) {
      localStorage.removeItem(STORAGE_KEYS.SHEET_URL);
      return envUrl || MAIN_GOOGLE_SCRIPT_URL;
    }
    return stored || envUrl || MAIN_GOOGLE_SCRIPT_URL;
  },

  /**
   * Get configured Timetable Apps Script Web App URL
   */
  getTimetableScriptUrl(): string {
    const envUrl =
      (import.meta.env.VITE_GOOGLE_SHEETS_TIMETABLE_API_URL as string) || '';
    if (envUrl && envUrl.startsWith('https://script.google.com')) {
      return envUrl;
    }
    const stored = localStorage.getItem('student_portal_timetable_sheet_url');
    if (stored && !stored.startsWith('https://script.google.com')) {
      localStorage.removeItem('student_portal_timetable_sheet_url');
      return envUrl || this.getScriptUrl();
    }
    return stored || envUrl || this.getScriptUrl();
  },

  /**
   * Get configured Exam Dates Apps Script Web App URL
   */
  getExamDatesScriptUrl(): string {
    const envUrl =
      (import.meta.env.VITE_GOOGLE_SHEETS_EXAM_DATES_API_URL as string) || '';
    if (envUrl && envUrl.startsWith('https://script.google.com')) {
      return envUrl;
    }
    const stored = localStorage.getItem('student_portal_exam_dates_sheet_url');
    if (stored && !stored.startsWith('https://script.google.com')) {
      localStorage.removeItem('student_portal_exam_dates_sheet_url');
      return envUrl || this.getScriptUrl();
    }
    return stored || envUrl || this.getScriptUrl();
  },

  /**
   * Set Google Apps Script Web App URL
   */
  setScriptUrl(url: string) {
    if (!url || !url.trim() || !url.startsWith('https://script.google.com')) {
      localStorage.removeItem(STORAGE_KEYS.SHEET_URL);
    } else {
      localStorage.setItem(STORAGE_KEYS.SHEET_URL, url.trim());
    }
  },

  /**
   * Check if Admin is currently authenticated in this browser session
   */
  isAdminAuthenticated(): boolean {
    return localStorage.getItem(STORAGE_KEYS.ADMIN_AUTH) === 'true';
  },

  /**
   * Set Admin session authentication
   */
  setAdminAuthenticated(val: boolean, adminUser?: { email: string; name?: string; picture?: string }) {
    if (val) {
      localStorage.setItem(STORAGE_KEYS.ADMIN_AUTH, 'true');
      if (adminUser) {
        localStorage.setItem('student_portal_admin_user', JSON.stringify(adminUser));
      }
    } else {
      localStorage.removeItem(STORAGE_KEYS.ADMIN_AUTH);
      localStorage.removeItem('student_portal_admin_user');
    }
  },

  /**
   * Get authenticated Admin user details
   */
  getAdminUser(): { email: string; name?: string; picture?: string } | null {
    try {
      const raw = localStorage.getItem('student_portal_admin_user');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  /**
   * Get primary administrator email securely configured in environment
   */
  getPrimaryAdminEmail(): string {
    return ((import.meta.env.VITE_ADMIN_EMAIL as string) || '').toLowerCase().trim();
  },

  /**
   * Check if an email matches the primary administrator configured in environment
   */
  isPrimaryAdminEmail(email: string): boolean {
    const primary = this.getPrimaryAdminEmail();
    if (!primary) return false;
    return (email || '').toLowerCase().trim() === primary;
  },

  /**
   * Check if an email is authorized to access the Admin Portal
   */
  isAuthorizedAdminEmail(email: string): boolean {
    const raw = (email || '').toLowerCase().trim();
    if (!raw) return false;
    const allowed: string[] = [];
    const envAdmin = this.getPrimaryAdminEmail();
    if (envAdmin) allowed.push(envAdmin);
    const envAdminList = (import.meta.env.VITE_ADMIN_EMAILS as string) || '';
    if (envAdminList) {
      envAdminList.split(',').forEach((e) => allowed.push(e.trim().toLowerCase()));
    }
    return allowed.includes(raw);
  },



  _cachedLogs: [] as LoginLog[],
  _deletedRequestIds: new Set<string>(),
  _cachedBlockedUsers: null as BlockedUser[] | null,
  _lastBlockedUsersFetch: 0,

  /**
   * Retrieve all Login Logs (in-memory, direct synced with Google Sheet, no localStorage)
   */
  getLogs(): LoginLog[] {
    // Purge any legacy logs from localStorage
    if (localStorage.getItem(STORAGE_KEYS.LOGS)) {
      localStorage.removeItem(STORAGE_KEYS.LOGS);
    }
    return this._cachedLogs || [];
  },

  /**
   * Fast-path: Fetch administrative activity logs, change requests, and settings directly via GViz CSV
   */
  async fetchFromGviz(): Promise<{
    success: boolean;
    logs: LoginLog[];
    requests: ChangeRequest[];
    settings: PortalSettings;
  } | null> {
    const adminSheetId = ADMIN_SPREADSHEET_ID;
    if (!adminSheetId) return null;

    try {
      const isDev = import.meta.env.DEV;
      const getGvizUrl = (sheet: string) => {
        const extra = sheet === 'Settings' ? '&headers=1' : '';
        const cacheBuster = `&_cb=${Date.now()}`;
        return isDev
          ? `/api/sheets-proxy/spreadsheets/d/${adminSheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheet)}${extra}${cacheBuster}`
          : `https://docs.google.com/spreadsheets/d/${adminSheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheet)}${extra}${cacheBuster}`;
      };

      const [logRes, reqRes, setRes] = await Promise.all([
        fetch(getGvizUrl('Logins')).catch(() => null),
        fetch(getGvizUrl('ChangeRequests')).catch(() => null),
        fetch(getGvizUrl('Settings')).catch(() => null),
      ]);

      if (!logRes || !logRes.ok) return null;

      const logText = await logRes.text();
      const logRows = parseCSV(logText);
      const parsedLogs = parseLoginLogRows(logRows, (email) => this.isAuthorizedAdminEmail(email));

      this._cachedLogs = parsedLogs;
      localStorage.removeItem(STORAGE_KEYS.LOGS);

      // Parse change requests
      let parsedRequests: ChangeRequest[] = [];
      if (reqRes && reqRes.ok) {
        const reqText = await reqRes.text();
        const reqRows = parseCSV(reqText);
        if (reqRows.length > 1) {
          for (let i = 1; i < reqRows.length; i++) {
            const row = reqRows[i];
            if (!row || !row[0]) continue;
            parsedRequests.push({
              id: String(row[0]),
              submitted_at: row[1] ? new Date(row[1]).toISOString() : new Date().toISOString(),
              student_usn: String(row[2] || ''),
              student_name: String(row[3] || ''),
              field_name: String(row[4] || ''),
              old_value: String(row[5] || ''),
              new_value: String(row[6] || ''),
              reason: String(row[7] || ''),
              status: (String(row[8] || 'PENDING').toUpperCase() as any),
              admin_note: row[9] ? String(row[9]) : '',
            });
          }
          parsedRequests.reverse();
        }
      }

      parsedRequests = parsedRequests.filter(
        (r) => !r.id.startsWith('req-0') && !this._deletedRequestIds.has(r.id)
      );
      localStorage.setItem(STORAGE_KEYS.REQUESTS, JSON.stringify(parsedRequests));

      // Parse settings
      const currentSettings = this.getPortalSettings();
      const nowTime = Date.now();
      const isRecentlySet = this._lastSettingsFetch && this._lastSettingsFetch > nowTime;
      if (!isRecentlySet && setRes && setRes.ok) {
        const setText = await setRes.text();
        const setLines = setText.split(/\r?\n/);
        for (const line of setLines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          const m = trimmed.match(/^"([^"]+)"\s*,\s*"((?:[^"]|"")*)"/) ||
                    trimmed.match(/^"([^"]+)"\s*,\s*([^,]*)/) ||
                    trimmed.match(/^([^,]+)\s*,\s*"((?:[^"]|"")*)"/) ||
                    trimmed.match(/^([^,]+)\s*,\s*([^,]*)/);
          if (m) {
            const key = m[1].trim().toLowerCase();
            const val = m[2].replace(/""/g, '"').trim();
            applySettingKeyValue(currentSettings, key, val);
          }
        }
        localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(currentSettings));
        this._lastSettingsFetch = Date.now();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('portal_settings_changed', { detail: currentSettings }));
        }
      }

      return {
        success: true,
        logs: parsedLogs,
        requests: parsedRequests,
        settings: currentSettings,
      };
    } catch (err) {
      console.warn('Direct GViz fetch error in adminSheetService:', err);
      return null;
    }
  },

  /**
   * Fetch live data directly from Google Apps Script Web App (with GViz CSV fast-path & automatic failover)
   */
  async fetchLiveFromSheet(): Promise<{
    success: boolean;
    logs: LoginLog[];
    requests: ChangeRequest[];
    settings: PortalSettings;
    error?: string;
  }> {
    // 1. Try blazing-fast direct GViz CSV fetch first (~150ms)
    try {
      const gvizResult = await this.fetchFromGviz();
      if (gvizResult && gvizResult.success && gvizResult.logs.length > 0) {
        return gvizResult;
      }
    } catch (e) {
      console.warn('GViz fast-path fetch had an issue, checking Apps Script Web App:', e);
    }

    const scriptUrl = this.getScriptUrl();
    if (!scriptUrl) {
      const gvizFallback = await this.fetchFromGviz();
      if (gvizFallback) return gvizFallback;

      return {
        success: false,
        logs: this.getLogs(),
        requests: this.getChangeRequests(),
        settings: this.getPortalSettings(),
        error: 'No Google Apps Script URL configured.',
      };
    }

    try {
      const fullUrl = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}spreadsheetId=${ADMIN_SPREADSHEET_ID}`;
      const response = await fetch(fullUrl);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const json = await response.json();
      if (!json.success || !json.data) {
        throw new Error(json.error || 'Invalid API response format');
      }

      const rawData = json.data;

      // 1. Parse Logs from sheet
      const parsedLogs = parseLoginLogRows(
        Array.isArray(rawData.logs) ? rawData.logs : [],
        (email) => this.isAuthorizedAdminEmail(email)
      );

      // Keep directly in-memory cache, do NOT store logs in localStorage
      this._cachedLogs = parsedLogs;
      localStorage.removeItem(STORAGE_KEYS.LOGS);

      // 2. Parse Change Requests from sheet
      let parsedRequests: ChangeRequest[] = [];
      if (Array.isArray(rawData.requests) && rawData.requests.length > 1) {
        for (let i = 1; i < rawData.requests.length; i++) {
          const row = rawData.requests[i];
          if (!row || !row[0]) continue;
          parsedRequests.push({
            id: String(row[0]),
            submitted_at: row[1] ? new Date(row[1]).toISOString() : new Date().toISOString(),
            student_usn: String(row[2] || ''),
            student_name: String(row[3] || ''),
            field_name: String(row[4] || ''),
            old_value: String(row[5] || ''),
            new_value: String(row[6] || ''),
            reason: String(row[7] || ''),
            status: (String(row[8] || 'PENDING').toUpperCase() as any),
            admin_note: row[9] ? String(row[9]) : '',
          });
        }
        parsedRequests.reverse();
      }

      // Always store sheet requests (and filter any demo requests and deleted requests)
      parsedRequests = parsedRequests.filter(
        (r) => !r.id.startsWith('req-0') && !this._deletedRequestIds.has(r.id)
      );
      localStorage.setItem(STORAGE_KEYS.REQUESTS, JSON.stringify(parsedRequests));

      // 3. Parse Settings from sheet
      const currentSettings = this.getPortalSettings();
      if (Array.isArray(rawData.settings) && rawData.settings.length > 0) {
        for (const row of rawData.settings) {
          if (!row || !row[0]) continue;
          applySettingKeyValue(currentSettings, row[0], row[1]);
        }
        localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(currentSettings));
        this._lastSettingsFetch = Date.now();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('portal_settings_changed', { detail: currentSettings }));
        }
      }

      // 3b. Parse Portal Sections visibility from sheet if returned
      if (Array.isArray(rawData.sections) && rawData.sections.length > 0) {
        const parsedSections = parsePortalSectionsRows(rawData.sections, false);
        if (parsedSections) {
          const prevSections = this.getPortalSections();
          this.setPortalSections(
            parsedSections,
            !arePortalSectionsEqual(prevSections, parsedSections)
          );
        }
      }

      return {
        success: true,
        logs: parsedLogs,
        requests: parsedRequests,
        settings: currentSettings,
      };
    } catch (err: any) {
      console.warn('Apps Script Web App fetch failed, falling back to direct GViz CSV:', err);
      const gvizFallback = await this.fetchFromGviz();
      if (gvizFallback) {
        return gvizFallback;
      }
      return {
        success: false,
        logs: this.getLogs(),
        requests: this.getChangeRequests(),
        settings: this.getPortalSettings(),
        error: err?.message || 'Failed to fetch database records',
      };
    }
  },

  /**
   * Record a new student login event (directly synced to Google Sheet, no localStorage)
   */
  async recordLog(data: {
    email: string;
    student_name?: string;
    usn?: string;
    status: 'SUCCESS' | 'DENIED' | 'BLOCKED';
    reason?: string;
  }): Promise<LoginLog | null> {
    // NEVER record logs for administrator or admin inspection actions
    if (this.isAuthorizedAdminEmail(data.email) || (data.reason && data.reason.includes('Admin'))) {
      return null;
    }

    const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : 'Unknown';
    let device = 'Web Browser';
    if (userAgent.includes('Mobile')) device = 'Mobile Device';
    else if (userAgent.includes('Macintosh')) device = 'macOS';
    else if (userAgent.includes('Windows')) device = 'Windows PC';
    else if (userAgent.includes('Linux')) device = 'Linux PC';

    const newLog: LoginLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      timestamp: new Date().toISOString(),
      student_name: data.student_name || 'Unknown User',
      email: data.email,
      usn: data.usn || 'N/A',
      status: data.status,
      device,
      reason: data.reason || (data.status === 'DENIED' ? 'Unauthorized email account' : ''),
    };

    // Update in-memory cache
    if (!this._cachedLogs) this._cachedLogs = [];
    this._cachedLogs.unshift(newLog);

    // Keep localStorage free of login logs
    localStorage.removeItem(STORAGE_KEYS.LOGS);

    // Directly sync log to Google Apps Script Web App in the background (fire-and-forget)
    this.postToScript({
      action: 'ADD_LOG',
      log: newLog,
    }).catch((err) => {
      console.warn('Could not sync log to Google Sheet Web App:', err);
    });

    return newLog;
  },

  /**
   * Universal robust helper to send payloads to Google Apps Script Web App.
   * Calls scriptUrl directly (matching notices & portal lock) and uses Netlify proxy as fallback.
   */
  async postToScript(payload: Record<string, any>): Promise<{ success: boolean; data?: any; error?: string }> {
    const scriptUrl = this.getScriptUrl();
    const bodyObj = {
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      ...payload,
    };
    const bodyStr = JSON.stringify(bodyObj);

    const validateActionResponse = (json: any): { ok: boolean; error?: string } => {
      if (!json || json.success === false) {
        return { ok: false, error: json?.error || 'Google Apps Script returned an error' };
      }
      if (
        (payload.action === 'BLOCK_USER' || payload.action === 'UNBLOCK_USER') &&
        json.message === 'Action processed'
      ) {
        return {
          ok: false,
          error: 'Deployed Google Apps Script is outdated. Redeploy Code.gs as a New version.',
        };
      }
      return { ok: true };
    };

    const tryNetlifyProxy = async (): Promise<{ success: boolean; data?: any; error?: string } | null> => {
      if (typeof window === 'undefined' || import.meta.env.DEV) return null;
      try {
        const proxyRes = await fetch('/api/admin-proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: bodyStr,
        });
        const contentType = proxyRes.headers.get('content-type') || '';
        if (proxyRes.ok && contentType.includes('application/json')) {
          const pJson = await proxyRes.json();
          const check = validateActionResponse(pJson);
          if (check.ok) return { success: true, data: pJson };
          return { success: false, error: check.error };
        }
      } catch (proxyErr) {
        console.warn('Netlify proxy fallback failed:', proxyErr);
      }
      return null;
    };

    if (!scriptUrl) {
      const proxyResult = await tryNetlifyProxy();
      if (proxyResult) return proxyResult;
      return { success: false, error: 'Google Apps Script Web App URL is not configured.' };
    }

    // Build GET URL for reliable cross-origin execution (preserves params across 302 redirects)
    let getUrl = '';
    if (payload.action === 'BLOCK_USER' || payload.action === 'UNBLOCK_USER' || payload.action === 'ADD_LOG') {
      try {
        const params = new URLSearchParams();
        params.set('action', payload.action);
        params.set('spreadsheetId', ADMIN_SPREADSHEET_ID);
        if (payload.action === 'BLOCK_USER' || payload.action === 'UNBLOCK_USER') {
          if (payload.userId) params.set('userId', payload.userId);
          if (payload.email) params.set('email', payload.email);
          if (Array.isArray(payload.altIds) && payload.altIds.length > 0) {
            params.set('altIds', payload.altIds.join(','));
          }
          if (payload.studentName) params.set('studentName', payload.studentName);
          if (payload.reason) params.set('reason', payload.reason);
          if (payload.blockedBy) params.set('blockedBy', payload.blockedBy);
          if (payload.timestamp) params.set('timestamp', payload.timestamp);
        } else if (payload.action === 'ADD_LOG' && payload.log) {
          params.set('id', payload.log.id || '');
          params.set('timestamp', payload.log.timestamp || '');
          params.set('student_name', payload.log.student_name || '');
          params.set('usn', payload.log.usn || '');
          params.set('email', payload.log.email || '');
          params.set('status', payload.log.status || '');
          params.set('device', payload.log.device || '');
          params.set('reason', payload.log.reason || '');
        }
        getUrl = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}${params.toString()}`;
      } catch (getErr) {
        console.warn('GET URL build failed:', getErr);
      }
    }

    // 1. For BLOCK_USER / UNBLOCK_USER, call direct GET first (confirms sheet persistence with JSON response)
    if ((payload.action === 'BLOCK_USER' || payload.action === 'UNBLOCK_USER') && getUrl) {
      try {
        const getRes = await fetch(getUrl, { redirect: 'follow' });
        if (getRes.ok) {
          const text = await getRes.text();
          if (text.trim().startsWith('<')) {
            return {
              success: false,
              error: 'Apps Script returned HTML instead of JSON. Ensure Code.gs is deployed as Web App with access set to "Anyone".',
            };
          }
          const gJson = JSON.parse(text);
          const check = validateActionResponse(gJson);
          if (check.ok) return { success: true, data: gJson };
          return { success: false, error: check.error };
        }
      } catch {
        // Fall through to POST / proxy / no-cors below
      }
    } else if (payload.action === 'ADD_LOG' && getUrl) {
      fetch(getUrl, { mode: 'no-cors' }).catch(() => {});
    }

    // 2. Direct browser POST fetch to Google Apps Script
    try {
      const res = await fetch(scriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: bodyStr,
        redirect: 'follow',
      });

      if (res.ok) {
        const text = await res.text();
        if (text.trim().startsWith('<')) {
          return {
            success: false,
            error: 'Apps Script returned HTML instead of JSON. Ensure Code.gs is deployed as Web App with access set to "Anyone".',
          };
        }
        try {
          const json = JSON.parse(text);
          const check = validateActionResponse(json);
          if (check.ok) return { success: true, data: json };
          return { success: false, error: check.error };
        } catch {
          return { success: true };
        }
      }
    } catch {
      // Fall through to proxy / no-cors fallback
    }

    // 3. Try Netlify proxy in production if direct browser requests were blocked
    const proxyResult = await tryNetlifyProxy();
    if (proxyResult) return proxyResult;

    // 4. Last-resort fire-and-forget no-cors GET / POST
    try {
      if (getUrl) {
        await fetch(getUrl, { mode: 'no-cors' });
      } else {
        await fetch(scriptUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: bodyStr,
        });
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error' };
    }
  },
  clearLogs() {
    this._cachedLogs = [];
    localStorage.removeItem(STORAGE_KEYS.LOGS);
  },

  /**
   * Load recently blocked users buffer to prevent CDN cache overwrites
   */
  getRecentlyBlocked(): Record<string, { blockedUser: BlockedUser; timestamp: number }> {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.RECENTLY_BLOCKED);
      if (raw) return JSON.parse(raw);
    } catch {}
    return {};
  },

  saveRecentlyBlocked(data: Record<string, { blockedUser: BlockedUser; timestamp: number }>): void {
    try {
      localStorage.setItem(STORAGE_KEYS.RECENTLY_BLOCKED, JSON.stringify(data));
    } catch {}
  },

  /**
   * Load recently unblocked user IDs buffer to prevent CDN cache resurrection
   */
  getRecentlyUnblocked(): Record<string, number> {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.RECENTLY_UNBLOCKED);
      if (raw) return JSON.parse(raw);
    } catch {}
    return {};
  },

  saveRecentlyUnblocked(data: Record<string, number>): void {
    try {
      localStorage.setItem(STORAGE_KEYS.RECENTLY_UNBLOCKED, JSON.stringify(data));
    } catch {}
  },

  /**
   * Reconcile remote blocked users list with recent local admin actions
   */
  reconcileBlockedUsers(remoteList: BlockedUser[]): BlockedUser[] {
    const now = Date.now();
    const recentlyBlocked = this.getRecentlyBlocked();
    const recentlyUnblocked = this.getRecentlyUnblocked();

    for (const [k, v] of Object.entries(recentlyBlocked)) {
      if (now - v.timestamp > RECONCILIATION_TTL_MS) {
        delete recentlyBlocked[k];
      }
    }
    for (const [k, ts] of Object.entries(recentlyUnblocked)) {
      if (now - ts > RECONCILIATION_TTL_MS) {
        delete recentlyUnblocked[k];
      }
    }

    const workingMap = new Map<string, BlockedUser>();
    for (const item of remoteList) {
      const cleanKey = normalizeIdentifier(item.userId || '');
      if (!cleanKey) continue;
      if (recentlyUnblocked[cleanKey]) continue;
      workingMap.set(cleanKey, item);
    }

    for (const [cleanKey, record] of Object.entries(recentlyBlocked)) {
      if (!workingMap.has(cleanKey)) {
        workingMap.set(cleanKey, record.blockedUser);
      }
    }

    this.saveRecentlyBlocked(recentlyBlocked);
    this.saveRecentlyUnblocked(recentlyUnblocked);

    return Array.from(workingMap.values());
  },

  /**
   * Get all Blocked Users from memory or localStorage
   */
  getBlockedUsers(): BlockedUser[] {
    if (this._cachedBlockedUsers) return this._cachedBlockedUsers;
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.BLOCKED_USERS);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          this._cachedBlockedUsers = parsed;
          return parsed;
        }
      }
    } catch (e) {
      console.warn('Error reading blocked users from localStorage:', e);
    }
    return [];
  },

  /**
   * Save Blocked Users to memory and localStorage
   */
  setBlockedUsers(list: BlockedUser[], emitEvent = false): void {
    this._cachedBlockedUsers = list;
    this._lastBlockedUsersFetch = Date.now();
    try {
      localStorage.setItem(STORAGE_KEYS.BLOCKED_USERS, JSON.stringify(list));
    } catch (e) {
      console.warn('Error saving blocked users to localStorage:', e);
    }
    if (emitEvent && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('portal_blocked_users_changed', { detail: list }));
    }
  },

  /**
   * Check if student identifiers match any entry in the blocked users list
   */
  checkIfStudentIsBlocked(identifiers: (string | undefined | null)[]): BlockedUser | null {
    const searchSet = new Set<string>();
    for (const id of identifiers) {
      if (!id || typeof id !== 'string') continue;
      const norm = normalizeIdentifier(id);
      if (INVALID_IDENTIFIERS.has(norm)) continue;
      searchSet.add(norm);
    }
    if (searchSet.size === 0) return null;

    const blockedList = this.getBlockedUsers();
    for (const b of blockedList) {
      const bId = normalizeIdentifier(b.userId || '');
      if (INVALID_IDENTIFIERS.has(bId)) continue;
      if (searchSet.has(bId)) {
        return b;
      }
    }
    return null;
  },

  /**
   * Check if a single identifier is blocked
   */
  isUserBlocked(identifier: string): boolean {
    return Boolean(this.checkIfStudentIsBlocked([identifier]));
  },

  /**
   * Fetch live blocked users list from 'blocked users' tab via Apps Script & GViz CSV
   */
  async fetchBlockedUsers(force = false): Promise<BlockedUser[]> {
    const now = Date.now();
    if (!force && this._cachedBlockedUsers && now - this._lastBlockedUsersFetch < 4000) {
      return this._cachedBlockedUsers;
    }

    const adminSheetId = ADMIN_SPREADSHEET_ID;
    const scriptUrl = this.getScriptUrl();

    // 1. When forced, query Apps Script Web App directly first (zero Netlify compute), falling back to proxy only if needed
    if (force && (scriptUrl || (typeof window !== 'undefined' && !import.meta.env.DEV))) {
      const endpoints: string[] = [];
      if (scriptUrl) {
        endpoints.push(
          `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=GET_BLOCKED_USERS&spreadsheetId=${encodeURIComponent(adminSheetId)}&_cb=${now}`
        );
      } else if (typeof window !== 'undefined' && !import.meta.env.DEV) {
        endpoints.push(
          `/api/admin-proxy?action=GET_BLOCKED_USERS&spreadsheetId=${encodeURIComponent(adminSheetId)}&_cb=${now}`
        );
      }

      for (const endpoint of endpoints) {
        try {
          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 3500);
          const response = await fetch(endpoint, { signal: ctrl.signal });
          clearTimeout(tid);

          if (response.ok) {
            const json = await response.json();
            if (json.success && Array.isArray(json.blocked)) {
              const parsed = parseBlockedUserRows(json.blocked, false) || [];
              const reconciled = this.reconcileBlockedUsers(parsed);
              this.setBlockedUsers(reconciled, false);
              return reconciled;
            }
          }
        } catch {
          // Try next endpoint / GViz fallback
        }
      }
    }

    // 2. Direct GViz CSV fetch checking 'blocked users' tab (and case variants)
    if (adminSheetId) {
      const isDev = import.meta.env.DEV;
      for (const sheetName of BLOCKED_USERS_SHEET_NAMES) {
        try {
          const cacheBuster = `&_cb=${Date.now()}`;
          const gvizUrl = isDev
            ? `/api/sheets-proxy/spreadsheets/d/${adminSheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}&headers=1${cacheBuster}`
            : `https://docs.google.com/spreadsheets/d/${adminSheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}&headers=1${cacheBuster}`;
          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 2500);
          const res = await fetch(gvizUrl, { signal: ctrl.signal });
          clearTimeout(tid);

          if (res.ok) {
            const text = await res.text();
            if (text) {
              const rows = parseCSV(text);
              const parsed = parseBlockedUserRows(rows, true);
              if (parsed !== null) {
                const reconciled = this.reconcileBlockedUsers(parsed);
                this.setBlockedUsers(reconciled, false);
                return reconciled;
              }
            }
          }
        } catch (gErr) {
          console.warn(`GViz blocked users fetch error (${sheetName}):`, gErr);
        }
      }
    }

    // 3. Fallback: local cache with reconciliation
    const current = this.getBlockedUsers();
    const reconciled = this.reconcileBlockedUsers(current);
    if (reconciled.length !== current.length) {
      this.setBlockedUsers(reconciled, false);
    }
    return reconciled;
  },

  /**
   * Block a user (stored in 'blocked users' tab of Admin Google Sheet)
   */
  async blockUser(data: {
    userId: string;
    studentName?: string;
    email?: string;
    reason?: string;
    blockedBy?: string;
  }): Promise<{ success: boolean; data?: BlockedUser; error?: string }> {
    const cleanId = (data.userId || '').trim();
    if (!cleanId) {
      return { success: false, error: 'User ID is required.' };
    }
    const cleanKey = normalizeIdentifier(cleanId);

    const newBlocked: BlockedUser = {
      timestamp: new Date().toISOString(),
      userId: cleanId,
      studentName: data.studentName?.trim() || undefined,
      reason: data.reason?.trim() || 'Blocked by administrator',
      blockedBy: data.blockedBy?.trim() || this.getAdminUser()?.email || 'Administrator',
    };

    const prevRecentlyBlocked = this.getRecentlyBlocked();
    const prevRecentlyUnblocked = this.getRecentlyUnblocked();

    const recentlyBlocked = { ...prevRecentlyBlocked };
    recentlyBlocked[cleanKey] = { blockedUser: newBlocked, timestamp: Date.now() };
    this.saveRecentlyBlocked(recentlyBlocked);

    const recentlyUnblocked = { ...prevRecentlyUnblocked };
    delete recentlyUnblocked[cleanKey];
    if (data.email) {
      delete recentlyUnblocked[normalizeIdentifier(data.email)];
    }
    this.saveRecentlyUnblocked(recentlyUnblocked);

    const current = this.getBlockedUsers();
    const emailKey = data.email ? normalizeIdentifier(data.email) : '';
    const updated = [
      newBlocked,
      ...current.filter((b) => {
        const bKey = normalizeIdentifier(b.userId || '');
        return bKey !== cleanKey && (!emailKey || bKey !== emailKey);
      }),
    ];
    this.setBlockedUsers(updated, true);

    const scriptUrl = this.getScriptUrl();
    if (!scriptUrl && import.meta.env.DEV) {
      return { success: true, data: newBlocked };
    }

    const res = await this.postToScript({
      action: 'BLOCK_USER',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      userId: cleanId,
      email: data.email?.trim() || undefined,
      studentName: newBlocked.studentName,
      reason: newBlocked.reason,
      blockedBy: newBlocked.blockedBy,
      timestamp: newBlocked.timestamp,
    });
    if (!res.success) {
      this.saveRecentlyBlocked(prevRecentlyBlocked);
      this.saveRecentlyUnblocked(prevRecentlyUnblocked);
      this.setBlockedUsers(current, true);
      return { success: false, error: res.error || 'Failed to update user block status.' };
    }
    return { success: true, data: newBlocked };
  },

  /**
   * Unblock a user (removes matching rows from 'blocked users' tab)
   */
  async unblockUser(userId: string, altIds?: string[]): Promise<{ success: boolean; error?: string }> {
    const cleanId = (userId || '').trim();
    if (!cleanId) return { success: false, error: 'User ID is required' };

    const allIds = [cleanId, ...(altIds || [])].map((id) => (id || '').trim()).filter(Boolean);
    const matchSet = new Set(allIds.map(normalizeIdentifier).filter((k) => !INVALID_IDENTIFIERS.has(k)));

    const prevRecentlyUnblocked = this.getRecentlyUnblocked();
    const prevRecentlyBlocked = this.getRecentlyBlocked();
    const recentlyUnblocked = { ...prevRecentlyUnblocked };
    const recentlyBlocked = { ...prevRecentlyBlocked };
    const now = Date.now();
    for (const key of matchSet) {
      recentlyUnblocked[key] = now;
      delete recentlyBlocked[key];
    }
    this.saveRecentlyUnblocked(recentlyUnblocked);
    this.saveRecentlyBlocked(recentlyBlocked);

    const current = this.getBlockedUsers();
    const updated = current.filter((b) => !matchSet.has(normalizeIdentifier(b.userId || '')));
    this.setBlockedUsers(updated, true);

    const scriptUrl = this.getScriptUrl();
    if (!scriptUrl && import.meta.env.DEV) {
      return { success: true };
    }

    const res = await this.postToScript({
      action: 'UNBLOCK_USER',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      userId: cleanId,
      altIds: allIds,
    });
    if (!res.success) {
      this.saveRecentlyUnblocked(prevRecentlyUnblocked);
      this.saveRecentlyBlocked(prevRecentlyBlocked);
      this.setBlockedUsers(current, true);
    }
    return { success: res.success, error: res.error };
  },


  /**
   * Retrieve all Change Requests (filtering legacy demo requests)
   */
  getChangeRequests(): ChangeRequest[] {
    const raw = localStorage.getItem(STORAGE_KEYS.REQUESTS);
    if (!raw) return [];
    try {
      const parsed: ChangeRequest[] = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((r) => !r.id.startsWith('req-0'));
    } catch {
      return [];
    }
  },

  /**
   * Purge all unnecessary and demo items from browser localStorage immediately
   */
  purgeDemoData() {
    cleanupUnnecessaryStorage();
  },

  /**
   * Submit a student change request
   */
  async submitChangeRequest(data: {
    student_usn: string;
    student_name: string;
    field_name: string;
    old_value: string;
    new_value: string;
    reason?: string;
  }): Promise<ChangeRequest> {
    const safeNewValue =
      data.new_value.startsWith('+') || data.new_value.startsWith('=')
        ? `'${data.new_value}`
        : data.new_value;
    const safeOldValue =
      data.old_value && (data.old_value.startsWith('+') || data.old_value.startsWith('='))
        ? `'${data.old_value}`
        : data.old_value;

    const newReq: ChangeRequest = {
      id: `req-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      submitted_at: new Date().toISOString(),
      status: 'PENDING',
      ...data,
      old_value: safeOldValue,
      new_value: safeNewValue,
    };

    const list = this.getChangeRequests();
    list.unshift(newReq);
    localStorage.setItem(STORAGE_KEYS.REQUESTS, JSON.stringify(list));

    const scriptUrl = this.getScriptUrl();
    if (scriptUrl) {
      try {
        await fetch(scriptUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'ADD_REQUEST',
            spreadsheetId: ADMIN_SPREADSHEET_ID,
            request: newReq,
          }),
        });
      } catch (err) {
        console.warn('Could not sync request to Google Sheet:', err);
      }
    }

    return newReq;
  },

  /**
   * Submit multiple field change requests in one batch (used by Edit Profile modal)
   */
  async submitChangeRequestsBatch(
    items: Array<{
      student_usn: string;
      student_name: string;
      field_name: string;
      old_value: string;
      new_value: string;
      reason?: string;
    }>
  ): Promise<{ success: boolean; requests: ChangeRequest[]; error?: string }> {
    if (!items || items.length === 0) {
      return { success: true, requests: [] };
    }

    const baseTs = Date.now();
    const created: ChangeRequest[] = items.map((data, idx) => {
      const safeNewValue =
        data.new_value.startsWith('+') || data.new_value.startsWith('=')
          ? `'${data.new_value}`
          : data.new_value;
      const safeOldValue =
        data.old_value && (data.old_value.startsWith('+') || data.old_value.startsWith('='))
          ? `'${data.old_value}`
          : data.old_value || 'NA';

      return {
        id: `req-${baseTs}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        submitted_at: new Date(baseTs + idx).toISOString(),
        student_usn: data.student_usn.trim().toUpperCase(),
        student_name: data.student_name.trim(),
        field_name: data.field_name.trim(),
        old_value: safeOldValue,
        new_value: safeNewValue,
        reason: data.reason?.trim() || '',
        status: 'PENDING',
        admin_note: '',
      };
    });

    const list = this.getChangeRequests();
    localStorage.setItem(STORAGE_KEYS.REQUESTS, JSON.stringify([...created, ...list]));

    const res = await this.postToScript({
      action: 'ADD_REQUESTS_BATCH',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      requests: created,
    });

    if (res.success) {
      return { success: true, requests: created };
    }

    // Fallback: submit each individually via no-cors if JSON response wasn't readable
    const scriptUrl = this.getScriptUrl();
    if (scriptUrl) {
      try {
        await fetch(scriptUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'ADD_REQUESTS_BATCH',
            spreadsheetId: ADMIN_SPREADSHEET_ID,
            requests: created,
          }),
        });
        return { success: true, requests: created };
      } catch (err: any) {
        return { success: false, requests: created, error: err?.message || 'Could not submit change requests.' };
      }
    }

    return { success: false, requests: created, error: res.error || 'Could not submit change requests.' };
  },

  /**
   * Fetch live change requests belonging to a specific student USN
   */
  async fetchStudentChangeRequests(usn: string): Promise<ChangeRequest[]> {
    const cleanUsn = usn.trim().toUpperCase();
    if (!cleanUsn) return [];

    // Fast-path 1: GViz CSV on ChangeRequests tab
    if (ADMIN_SPREADSHEET_ID) {
      try {
        const isDev = import.meta.env.DEV;
        const cacheBuster = `&_cb=${Date.now()}`;
        const url = isDev
          ? `/api/sheets-proxy/spreadsheets/d/${ADMIN_SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=ChangeRequests${cacheBuster}`
          : `https://docs.google.com/spreadsheets/d/${ADMIN_SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=ChangeRequests${cacheBuster}`;
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 3500);
        const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
        clearTimeout(tid);
        if (res.ok) {
          const text = await res.text();
          const rows = parseCSV(text);
          if (rows.length > 0 && String(rows[0][0] || '').trim().toLowerCase() === 'id') {
            const matched: ChangeRequest[] = [];
            for (let i = 1; i < rows.length; i++) {
              const r = rows[i];
              if (!r || !r[0]) continue;
              const rowUsn = String(r[2] || '').trim().toUpperCase();
              if (rowUsn !== cleanUsn) continue;
              matched.push({
                id: String(r[0]),
                submitted_at: r[1] ? new Date(r[1]).toISOString() : new Date().toISOString(),
                student_usn: rowUsn,
                student_name: String(r[3] || ''),
                field_name: String(r[4] || ''),
                old_value: String(r[5] || ''),
                new_value: String(r[6] || ''),
                reason: String(r[7] || ''),
                status: (String(r[8] || 'PENDING').toUpperCase() as any),
                admin_note: r[9] ? String(r[9]) : '',
              });
            }
            return matched.reverse();
          }
        }
      } catch {
        // Fallback to Apps Script below
      }
    }

    // Path 2: Apps Script GET_STUDENT_REQUESTS
    const scriptUrl = this.getScriptUrl();
    if (scriptUrl) {
      try {
        const qs = `action=GET_STUDENT_REQUESTS&usn=${encodeURIComponent(cleanUsn)}&spreadsheetId=${encodeURIComponent(ADMIN_SPREADSHEET_ID)}`;
        const r = await fetch(`${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}${qs}`, { cache: 'no-store' });
        if (r.ok) {
          const json = await r.json();
          if (json?.success && Array.isArray(json.requests)) {
            return json.requests;
          }
        }
      } catch {}
    }

    return this.getChangeRequests().filter(
      (r) => (r.student_usn || '').trim().toUpperCase() === cleanUsn
    );
  },

  /**
   * Approve a student change request: updates the Profile or Semester Marks Google Sheet and marks status APPROVED.
   */
  async approveChangeRequest(
    req: ChangeRequest,
    admin_note?: string
  ): Promise<{
    success: boolean;
    profileUpdated?: boolean;
    marksUpdated?: boolean;
    sheetUpdated?: boolean;
    semester?: number;
    sheetName?: string;
    error?: string;
  }> {
    const cleanNote = admin_note?.trim() || 'Approved by Administrator';
    const marksSemMatch = String(req.field_name || '')
      .trim()
      .match(/^marks\s*\|\s*sem\s*(\d+)\s*\|/i);
    const marksSemester = marksSemMatch ? parseInt(marksSemMatch[1], 10) : 0;
    const semesterSpreadsheetId =
      marksSemester > 0 ? SEMESTER_SHEETS_CONFIG[marksSemester]?.spreadsheetId || '' : '';

    const payload = {
      action: 'APPROVE_CHANGE_REQUEST',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      profileSpreadsheetId: PROFILE_SPREADSHEET_ID,
      semesterSpreadsheetId,
      id: req.id,
      student_usn: req.student_usn,
      field_name: req.field_name,
      new_value: req.new_value,
      status: 'APPROVED',
      admin_note: cleanNote,
    };

    let res = await this.postToScript(payload);
    let profileUpdated = Boolean(res.data?.profileUpdated);
    let marksUpdated = Boolean(res.data?.marksUpdated);
    let sheetUpdated = Boolean(res.data?.sheetUpdated || profileUpdated || marksUpdated);
    let updatedSheetName: string | undefined = res.data?.sheetName || undefined;

    if (!res.success) {
      const scriptUrl = this.getScriptUrl();
      if (scriptUrl) {
        try {
          const qs = new URLSearchParams({
            action: 'APPROVE_CHANGE_REQUEST',
            spreadsheetId: ADMIN_SPREADSHEET_ID,
            profileSpreadsheetId: PROFILE_SPREADSHEET_ID,
            semesterSpreadsheetId,
            id: req.id,
            student_usn: req.student_usn,
            field_name: req.field_name,
            new_value: req.new_value,
            status: 'APPROVED',
            admin_note: cleanNote,
          });
          const gRes = await fetch(`${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}${qs.toString()}`);
          if (gRes.ok) {
            const gJson = await gRes.json();
            if (gJson?.success) {
              res = { success: true, data: gJson };
              profileUpdated = Boolean(gJson.profileUpdated);
              marksUpdated = Boolean(gJson.marksUpdated);
              sheetUpdated = Boolean(gJson.sheetUpdated || profileUpdated || marksUpdated);
              updatedSheetName = gJson.sheetName || updatedSheetName;
            } else {
              res = { success: false, error: gJson?.error || res.error };
            }
          }
        } catch {}
      }
    }

    if (res.success) {
      const list = this.getChangeRequests();
      const updated = list.map((item) =>
        item.id === req.id ? { ...item, status: 'APPROVED' as const, admin_note: cleanNote } : item
      );
      localStorage.setItem(STORAGE_KEYS.REQUESTS, JSON.stringify(updated));
      if (marksSemester > 0) {
        marksService.clearCache(marksSemester);
      } else {
        try {
          sessionStorage.removeItem('student_portal_profile_cache');
        } catch {}
      }
      return {
        success: true,
        profileUpdated,
        marksUpdated,
        sheetUpdated,
        semester: marksSemester > 0 ? marksSemester : undefined,
        sheetName: updatedSheetName,
      };
    }

    return { success: false, error: res.error || 'Could not approve change request.' };
  },

  /**
   * Reject a student change request without modifying the Profile Google Sheet.
   */
  async rejectChangeRequest(
    req: ChangeRequest,
    admin_note?: string
  ): Promise<{ success: boolean; error?: string }> {
    const cleanNote = admin_note?.trim() || 'Rejected by Administrator';
    let res = await this.postToScript({
      action: 'REJECT_CHANGE_REQUEST',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      id: req.id,
      status: 'REJECTED',
      admin_note: cleanNote,
    });

    if (!res.success) {
      const scriptUrl = this.getScriptUrl();
      if (scriptUrl) {
        try {
          const qs = new URLSearchParams({
            action: 'REJECT_CHANGE_REQUEST',
            spreadsheetId: ADMIN_SPREADSHEET_ID,
            id: req.id,
            status: 'REJECTED',
            admin_note: cleanNote,
          });
          const gRes = await fetch(`${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}${qs.toString()}`);
          if (gRes.ok) {
            const gJson = await gRes.json();
            if (gJson?.success) {
              res = { success: true };
            }
          }
        } catch {}
      }
    }

    if (res.success) {
      const list = this.getChangeRequests();
      const updated = list.map((item) =>
        item.id === req.id ? { ...item, status: 'REJECTED' as const, admin_note: cleanNote } : item
      );
      localStorage.setItem(STORAGE_KEYS.REQUESTS, JSON.stringify(updated));
      return { success: true };
    }

    return { success: false, error: res.error || 'Could not reject change request.' };
  },

  /**
   * Complete / Dismiss a Change Request (removes it from the pending list and deletes from Google Sheet)
   */
  async deleteChangeRequest(id: string): Promise<boolean> {
    this._deletedRequestIds.add(id);
    const list = this.getChangeRequests();
    const updated = list.filter((r) => r.id !== id);
    localStorage.setItem(STORAGE_KEYS.REQUESTS, JSON.stringify(updated));

    const scriptUrl = this.getScriptUrl();
    if (scriptUrl) {
      try {
        await fetch(scriptUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'DELETE_REQUEST',
            id,
            spreadsheetId: ADMIN_SPREADSHEET_ID,
          }),
        });
      } catch (err) {
        console.warn('Could not sync request completion to Google Sheet:', err);
      }
    }

    return true;
  },

  /**
   * Update Change Request Status (Approve / Reject)
   */
  async updateChangeRequestStatus(
    id: string,
    status: 'APPROVED' | 'REJECTED',
    admin_note?: string
  ): Promise<boolean> {
    const list = this.getChangeRequests();
    const req = list.find((r) => r.id === id);
    if (!req) return false;

    req.status = status;
    if (admin_note) req.admin_note = admin_note;
    localStorage.setItem(STORAGE_KEYS.REQUESTS, JSON.stringify(list));

    const scriptUrl = this.getScriptUrl();
    if (scriptUrl) {
      try {
        await fetch(scriptUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'UPDATE_REQUEST',
            id,
            status,
            admin_note,
          }),
        });
      } catch (err) {
        console.warn('Could not sync update to Google Sheet:', err);
      }
    }

    return true;
  },

  /**
   * Sync newly added exam date to Google Apps Script Web App
   */
  async addExamDateToSheet(exam: any): Promise<{ success: boolean; error?: string }> {
    const scriptUrl = this.getExamDatesScriptUrl();
    if (!scriptUrl) return { success: false, error: 'Google Apps Script Web App URL is not configured' };
    const payload = {
      action: 'ADD_EXAM_DATE',
      spreadsheetId: EXAM_DATES_SPREADSHEET_ID,
      exam,
    };
    try {
      const res = await fetch(scriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const json = await res.json();
        return { success: json.success !== false, error: json.error };
      }
      return { success: true };
    } catch (err: any) {
      try {
        await fetch(scriptUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });
        return { success: true };
      } catch (fallbackErr: any) {
        console.warn('Could not sync exam date to Google Sheet:', fallbackErr);
        return { success: false, error: fallbackErr.message };
      }
    }
  },

  /**
   * Update existing exam date in Google Apps Script Web App
   */
  async updateExamDateInSheet(originalExam: any, updatedExam: any): Promise<{ success: boolean; error?: string }> {
    const scriptUrl = this.getExamDatesScriptUrl();
    if (!scriptUrl) return { success: false, error: 'Google Apps Script Web App URL is not configured' };
    const payload = {
      action: 'UPDATE_EXAM_DATE',
      spreadsheetId: EXAM_DATES_SPREADSHEET_ID,
      originalSemester: originalExam?.semester,
      originalSubjectCode: originalExam?.subjectCode,
      originalExamType: originalExam?.examType,
      originalDate: originalExam?.date,
      exam: updatedExam,
    };
    try {
      const res = await fetch(scriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const json = await res.json();
        return { success: json.success !== false, error: json.error };
      }
      return { success: true };
    } catch (err: any) {
      try {
        await fetch(scriptUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });
        return { success: true };
      } catch (fallbackErr: any) {
        console.warn('Could not update exam date in Google Sheet:', fallbackErr);
        return { success: false, error: fallbackErr.message };
      }
    }
  },

  /**
   * Delete exam date from Google Apps Script Web App
   */
  async deleteExamDateFromSheet(id: string, exam?: any): Promise<{ success: boolean; error?: string }> {
    const scriptUrl = this.getExamDatesScriptUrl();
    if (!scriptUrl) return { success: false, error: 'Google Apps Script Web App URL is not configured' };
    const payload = {
      action: 'DELETE_EXAM_DATE',
      spreadsheetId: EXAM_DATES_SPREADSHEET_ID,
      examId: id,
      subjectCode: exam?.subjectCode,
      semester: exam?.semester,
      date: exam?.date,
    };
    try {
      const res = await fetch(scriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const json = await res.json();
        return { success: json.success !== false, error: json.error };
      }
      return { success: true };
    } catch {
      try {
        await fetch(scriptUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });
        return { success: true };
      } catch (fallbackErr: any) {
        return { success: false, error: fallbackErr.message };
      }
    }
  },

  /**
   * Save Academic Calendar events for a specific semester tab (Sem-1 .. Sem-8)
   */
  async saveAcademicCalendarToSheet(
    semester: number,
    events: Array<{
      id: string;
      date: string;
      endDate?: string;
      title: string;
      category: string;
      description?: string;
    }>
  ): Promise<{ success: boolean; error?: string }> {
    const cleanEvents = events.map((e) => ({
      id: e.id,
      date: e.date,
      endDate: e.endDate || '',
      title: e.title,
      category: e.category || 'Academic',
      description: e.description || '',
    }));

    const payload = {
      action: 'SAVE_ACADEMIC_CALENDAR',
      spreadsheetId: ACADEMIC_CALENDAR_SPREADSHEET_ID,
      semester,
      events: cleanEvents,
    };

    const res = await this.postToScript(payload);
    if (res.success) {
      return { success: true };
    }

    const scriptUrl = this.getScriptUrl();
    if (scriptUrl) {
      try {
        await fetch(scriptUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Could not sync academic calendar.' };
      }
    }
    return { success: false, error: res.error || 'Apps Script Web App URL not configured.' };
  },

  /**
   * Save Faculty Directory records for a specific semester tab (Sem-1 .. Sem-8)
   */
  async saveFacultyDirectoryToSheet(
    semester: number,
    faculty: Array<{
      id: string;
      name: string;
      subject: string;
      contactNumber: string;
      seatingRoom: string;
      batch: string;
    }>
  ): Promise<{ success: boolean; error?: string }> {
    const cleanFaculty = faculty.map((f) => ({
      id: f.id,
      name: f.name.trim(),
      subject: f.subject.trim(),
      contactNumber: f.contactNumber.trim(),
      seatingRoom: f.seatingRoom.trim(),
      batch: f.batch.trim(),
    }));

    const payload = {
      action: 'SAVE_FACULTY_DIRECTORY',
      spreadsheetId: FACULTY_DIRECTORY_SPREADSHEET_ID,
      semester,
      faculty: cleanFaculty,
    };

    const res = await this.postToScript(payload);
    if (res.success) {
      return { success: true };
    }

    const scriptUrl = this.getScriptUrl();
    if (scriptUrl) {
      try {
        await fetch(scriptUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Could not sync faculty directory.' };
      }
    }
    return { success: false, error: res.error || 'Apps Script Web App URL not configured.' };
  },

  /**
   * Save Exam Seating entries for a specific semester tab (`Sem-1` .. `Sem-8`)
   */
  async saveExamSeatingToSheet(
    semester: number,
    entries: any[],
    mergeMode: 'merge_by_exam' | 'replace_all' = 'merge_by_exam'
  ): Promise<{ success: boolean; count?: number; error?: string }> {
    const payload = {
      action: 'SAVE_EXAM_SEATING',
      spreadsheetId: SEATING_SPREADSHEET_ID,
      semester,
      entries,
      mergeMode,
    };

    const res = await this.postToScript(payload);
    if (res.success) {
      return { success: true, count: res.data?.count };
    }

    const scriptUrl = this.getScriptUrl();
    if (scriptUrl) {
      try {
        await fetch(scriptUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Could not save exam seating.' };
      }
    }
    return { success: false, error: res.error || 'Apps Script Web App URL not configured.' };
  },

  /**
   * Save Assignments & Deadlines for a specific semester tab (`Sem-1` .. `Sem-8`)
   */
  async saveAssignmentsToSheet(
    semester: number,
    assignments: Array<{
      id: string;
      name: string;
      deadline: string;
      subject: string;
      details?: string;
      documentRef?: string;
    }>
  ): Promise<{ success: boolean; error?: string }> {
    const cleanAssignments = assignments.map((a) => ({
      id: a.id,
      name: a.name.trim(),
      deadline: a.deadline.trim(),
      subject: a.subject.trim(),
      details: (a.details || '').trim(),
      documentRef: (a.documentRef || '').trim(),
    }));

    const payload = {
      action: 'SAVE_ASSIGNMENTS',
      spreadsheetId: ASSIGNMENTS_SPREADSHEET_ID,
      semester,
      assignments: cleanAssignments,
    };

    const res = await this.postToScript(payload);
    if (res.success) {
      return { success: true };
    }

    const scriptUrl = this.getScriptUrl();
    if (scriptUrl) {
      try {
        await fetch(scriptUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Could not save assignments.' };
      }
    }
    return { success: false, error: res.error || 'Apps Script Web App URL not configured.' };
  },

  /**
   * Save Events & Competitions to the dedicated Google Sheet
   */
  async saveEventsToSheet(
    events: Array<{
      id: string;
      title: string;
      date: string;
      timing: string;
      description: string;
      link?: string;
      contact?: string;
    }>
  ): Promise<{ success: boolean; error?: string }> {
    const cleanEvents = events.map((e) => ({
      id: e.id,
      title: e.title,
      date: e.date,
      timing: e.timing || '',
      description: e.description || '',
      link: e.link || '',
      contact: e.contact || '',
    }));

    const payload = {
      action: 'SAVE_EVENTS',
      spreadsheetId: EVENTS_SPREADSHEET_ID,
      events: cleanEvents,
    };

    const res = await this.postToScript(payload);
    if (res.success) {
      return { success: true };
    }

    const scriptUrl = this.getScriptUrl();
    if (scriptUrl) {
      try {
        await fetch(scriptUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Could not sync events & competitions.' };
      }
    }
    return { success: false, error: res.error || 'Apps Script Web App URL not configured.' };
  },

  /**
   * Sync updated timetable schedule to Google Apps Script Web App
   */
  async saveTimetableToSheet(semester: number, schedule: any[]): Promise<{ success: boolean; error?: string }> {
    const scriptUrl = this.getTimetableScriptUrl();
    if (!scriptUrl) return { success: false, error: 'Google Apps Script Web App URL is not configured' };
    const payload = {
      action: 'SAVE_TIMETABLE',
      semester,
      spreadsheetId: TIMETABLE_SPREADSHEET_ID,
      schedule,
    };
    try {
      const res = await fetch(scriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const json = await res.json();
        return { success: json.success !== false, error: json.error };
      }
      return { success: true };
    } catch (err: any) {
      try {
        await fetch(scriptUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });
        return { success: true };
      } catch (fallbackErr: any) {
        console.warn('Could not sync timetable to Google Sheet:', fallbackErr);
        return { success: false, error: fallbackErr.message };
      }
    }
  },

  _lastSettingsFetch: 0,

  /**
   * Fetch live portal settings directly from Google Apps Script Web App
   */
  async fetchLiveSettings(forceRefresh = false): Promise<PortalSettings> {
    const cached = this.getPortalSettings();
    const now = Date.now();
    // If recently set by admin action, respect the local setting for the cooldown window
    if (this._lastSettingsFetch && this._lastSettingsFetch > now) {
      return cached;
    }
    // Cache for 2 seconds unless forced, ensuring real-time instant status updates
    if (!forceRefresh && this._lastSettingsFetch && now - this._lastSettingsFetch < 2000) {
      return cached;
    }

    const scriptUrl = this.getScriptUrl();
    const adminSheetId = ADMIN_SPREADSHEET_ID;

    // Fast-path 1: Direct Google Sheet GViz CSV fetch (blazing fast, ~200ms)
    if (adminSheetId) {
      try {
        const isDev = import.meta.env.DEV;
        const gvizUrl = isDev
          ? `/api/sheets-proxy/spreadsheets/d/${adminSheetId}/gviz/tq?tqx=out:csv&sheet=Settings&headers=1`
          : `https://docs.google.com/spreadsheets/d/${adminSheetId}/gviz/tq?tqx=out:csv&sheet=Settings&headers=1`;

        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 1800);
        const gRes = await fetch(gvizUrl, { signal: ctrl.signal });
        clearTimeout(tid);

        if (gRes.ok) {
          const csvText = await gRes.text();
          if (csvText && csvText.includes('is_locked')) {
            const lines = csvText.split(/\r?\n/);
            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed) continue;
              const m = trimmed.match(/^"([^"]+)"\s*,\s*"((?:[^"]|"")*)"/) ||
                        trimmed.match(/^"([^"]+)"\s*,\s*([^,]*)/) ||
                        trimmed.match(/^([^,]+)\s*,\s*"((?:[^"]|"")*)"/) ||
                        trimmed.match(/^([^,]+)\s*,\s*([^,]*)/);
              if (m) {
                const k = m[1].trim().toLowerCase();
                const v = m[2].replace(/""/g, '"').trim();
                applySettingKeyValue(cached, k, v);
              }
            }
            localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(cached));
            this._lastSettingsFetch = now;
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('portal_settings_changed', { detail: cached }));
            }
            return cached;
          }
        }
      } catch {
        // Fallback to Apps Script below
      }
    }

    // Fast-path 2: Apps Script Web App
    if (!scriptUrl) return cached;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);
      const settingsUrl = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=SETTINGS&spreadsheetId=${encodeURIComponent(adminSheetId)}`;
      const response = await fetch(settingsUrl, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (!response.ok) return cached;
      const json = await response.json();
      const rawSettings = json.settings || (json.data && json.data.settings);
      if (Array.isArray(rawSettings) && rawSettings.length > 0) {
        for (const row of rawSettings) {
          if (!row || !row[0]) continue;
          applySettingKeyValue(cached, row[0], row[1]);
        }
        localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(cached));
        this._lastSettingsFetch = now;
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('portal_settings_changed', { detail: cached }));
        }
      }
      return cached;
    } catch (err) {
      console.warn('Could not fetch live settings from Google Sheet:', err);
      return cached;
    }
  },

  /**
   * Retrieve Portal Settings (Lock status, maintenance message)
   */
  getPortalSettings(): PortalSettings {
    const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    const envAdmin = (import.meta.env.VITE_ADMIN_EMAIL as string) || '';
    const envAdminList = (import.meta.env.VITE_ADMIN_EMAILS as string) || '';
    const configuredAdmins: string[] = [
      ...(envAdmin ? [envAdmin.toLowerCase().trim()] : []),
      ...(envAdminList ? envAdminList.split(',').map((e) => e.trim().toLowerCase()) : []),
    ];

    if (!raw) {
      const defaultSettings: PortalSettings = {
        is_locked: false,
        lock_reason: 'System maintenance and grade synchronisation in progress.',
        allowed_admin_emails: configuredAdmins,
      };
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(defaultSettings));
      return defaultSettings;
    }
    try {
      return JSON.parse(raw);
    } catch {
      return {
        is_locked: false,
        lock_reason: 'System maintenance in progress.',
        allowed_admin_emails: configuredAdmins,
      };
    }
  },

  /**
   * Toggle or update Portal Lock
   */
  async setPortalLock(locked: boolean, reason?: string): Promise<PortalSettings> {
    const current = this.getPortalSettings();
    current.is_locked = locked;
    if (reason !== undefined) current.lock_reason = reason;
    if (locked) {
      current.locked_at = new Date().toISOString();
      current.locked_by = 'Administrator';
    } else {
      current.locked_at = undefined;
    }

    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(current));
    // Protect local setting from being immediately overwritten by stale Google Sheet data for 8 seconds
    this._lastSettingsFetch = Date.now() + 8000;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('portal_settings_changed', { detail: current }));
    }

    const scriptUrl = this.getScriptUrl();
    if (scriptUrl) {
      const lockReason = current.lock_reason || 'System maintenance in progress.';
      // Try GET request with query params (reliable across CORS)
      try {
        const getUrl = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=SET_LOCK&is_locked=${locked}&lock_reason=${encodeURIComponent(lockReason)}&spreadsheetId=${ADMIN_SPREADSHEET_ID}`;
        await fetch(getUrl).catch(() => null);
      } catch (err) {
        console.warn('GET sync to Google Sheet error:', err);
      }

      // Also fire POST request
      try {
        await fetch(scriptUrl, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'SET_LOCK',
            is_locked: locked,
            lock_reason: lockReason,
            locked_at: current.locked_at,
            spreadsheetId: ADMIN_SPREADSHEET_ID,
          }),
        });
      } catch (err) {
        console.warn('Could not sync lock status to Google Sheet:', err);
      }
    }

    return current;
  },

  /**
   * Update active Current Semester (1-8) and Year in Admin Settings + Profile Google Sheet
   */
  async setCurrentSemester(
    semester: number,
    targetUsn: string = 'ALL'
  ): Promise<{
    success: boolean;
    semester: number;
    year: number;
    updatedCount?: number;
    profileSheetUpdated?: boolean;
    settings?: PortalSettings;
    error?: string;
  }> {
    const sem = Math.min(8, Math.max(1, Math.round(semester)));
    const year = Math.ceil(sem / 2);
    const cleanTarget = (targetUsn || 'ALL').trim().toUpperCase() || 'ALL';
    const isAll = cleanTarget === 'ALL';

    const current = this.getPortalSettings();
    if (isAll) {
      current.current_semester = sem;
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(current));
      this._lastSettingsFetch = Date.now() + 8000;
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('portal_settings_changed', { detail: current }));
      }
    }

    const payload = {
      action: 'SET_CURRENT_SEMESTER',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      profileSpreadsheetId: PROFILE_SPREADSHEET_ID,
      semester: sem,
      targetUsn: cleanTarget,
    };

    let res = await this.postToScript(payload);

    if (!res.success) {
      const scriptUrl = this.getScriptUrl();
      if (scriptUrl) {
        try {
          const qs = new URLSearchParams({
            action: 'SET_CURRENT_SEMESTER',
            spreadsheetId: ADMIN_SPREADSHEET_ID,
            profileSpreadsheetId: PROFILE_SPREADSHEET_ID,
            semester: String(sem),
            targetUsn: cleanTarget,
          });
          const gRes = await fetch(`${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}${qs.toString()}`);
          if (gRes.ok) {
            const gJson = await gRes.json();
            if (gJson?.success) {
              res = { success: true, data: gJson };
            } else {
              res = { success: false, error: gJson?.error || res.error };
            }
          }
        } catch {}
      }
    }

    if (res.success) {
      try {
        sessionStorage.removeItem('student_portal_profile_cache');
      } catch {}
      return {
        success: true,
        semester: sem,
        year,
        updatedCount: typeof res.data?.updatedCount === 'number' ? res.data.updatedCount : undefined,
        profileSheetUpdated: Boolean(res.data?.profileSheetUpdated),
        settings: current,
      };
    }

    return {
      success: false,
      semester: sem,
      year,
      settings: current,
      error: res.error || 'Could not update current semester in Google Sheets.',
    };
  },

  /**
   * Read the active Attendance Database scheme and configured sheet IDs/tabs
   */
  getAttendanceDatabaseConfig(): AttendanceDatabaseConfig {
    const s = this.getPortalSettings();
    const isLegacyTab = (t?: string) => !t || t === 'Sheet1';
    return {
      activeMode: normalizeAttendanceMode(s.attendance_sheet_mode),
      sources: {
        subject_lecture_total: {
          spreadsheetId: s.attendance_sheet_1_id || ATTENDANCE_SPREADSHEET_ID,
          sheetName: isLegacyTab(s.attendance_sheet_1_tab) ? 'TLN' : s.attendance_sheet_1_tab,
        },
        subject_total: {
          spreadsheetId: s.attendance_sheet_2_id || ATTENDANCE_SCHEME2_SPREADSHEET_ID || ATTENDANCE_SPREADSHEET_ID,
          sheetName: isLegacyTab(s.attendance_sheet_2_tab) ? 'TL' : s.attendance_sheet_2_tab,
        },
        total_only: {
          spreadsheetId: s.attendance_sheet_3_id || ATTENDANCE_SCHEME3_SPREADSHEET_ID || ATTENDANCE_SPREADSHEET_ID,
          sheetName: isLegacyTab(s.attendance_sheet_3_tab) ? 'T' : s.attendance_sheet_3_tab,
        },
      },
    };
  },

  /**
   * Switch active Attendance Database sheet mode (TLN / TL / T) & sync to Admin Settings Google Sheet
   */
  async setAttendanceDatabaseScheme(
    config: AttendanceDatabaseConfig
  ): Promise<{ success: boolean; settings: PortalSettings; error?: string }> {
    const current = this.getPortalSettings();
    const mode = normalizeAttendanceMode(config.activeMode);
    current.attendance_sheet_mode = mode;
    current.attendance_sheet_1_id = config.sources.subject_lecture_total.spreadsheetId.trim();
    current.attendance_sheet_1_tab = (config.sources.subject_lecture_total.sheetName || '').trim() || 'TLN';
    current.attendance_sheet_2_id = config.sources.subject_total.spreadsheetId.trim();
    current.attendance_sheet_2_tab = (config.sources.subject_total.sheetName || '').trim() || 'TL';
    current.attendance_sheet_3_id = config.sources.total_only.spreadsheetId.trim();
    current.attendance_sheet_3_tab = (config.sources.total_only.sheetName || '').trim() || 'T';

    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(current));
    this._lastSettingsFetch = Date.now() + 8000;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('portal_settings_changed', { detail: current }));
    }

    const format = attendanceModeToShortFormat(mode);
    const payload = {
      action: 'SET_ATTENDANCE_SCHEME',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      format,
      mode,
    };

    let res = await this.postToScript(payload);

    if (!res.success) {
      const scriptUrl = this.getScriptUrl();
      if (scriptUrl) {
        try {
          const qs = new URLSearchParams({
            action: 'SET_ATTENDANCE_SCHEME',
            spreadsheetId: ADMIN_SPREADSHEET_ID,
            format,
            mode,
          });
          const gRes = await fetch(`${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}${qs.toString()}`);
          if (gRes.ok) {
            const gJson = await gRes.json();
            if (gJson?.success) {
              res = { success: true, data: gJson };
            } else {
              res = { success: false, error: gJson?.error || res.error };
            }
          }
        } catch {}
      }
    }

    if (res.success) {
      return { success: true, settings: current };
    }
    return {
      success: false,
      settings: current,
      error: res.error || 'Saved locally, but could not sync to Admin Google Sheet.',
    };
  },

  /**
   * Get Today's Schedule override status (auto | holiday | break)
   */
  getScheduleStatus(): {
    mode: ScheduleOverrideMode;
    holidayDate: string;
    resumeDate: string;
    reason: string;
  } {
    const s = this.getPortalSettings();
    const raw = (s.schedule_mode || 'auto').toLowerCase();
    return {
      mode: raw === 'holiday' || raw === 'break' ? raw : 'auto',
      holidayDate: s.schedule_holiday_date || '',
      resumeDate: s.schedule_resume_date || '',
      reason: s.schedule_reason || '',
    };
  },

  /**
   * Update Today's Schedule mode (Regular / Holiday Today / Semester Break),
   * sync to Admin Settings Google Sheet, and optionally record Holiday Today in Academic Calendar (Sem-N).
   */
  async setScheduleStatus(params: {
    mode: ScheduleOverrideMode;
    holidayDate?: string;
    resumeDate?: string;
    reason?: string;
    addToCalendar?: boolean;
    semester?: number;
  }): Promise<{
    success: boolean;
    calendarAdded?: boolean;
    settings: PortalSettings;
    error?: string;
  }> {
    const current = this.getPortalSettings();
    const mode: ScheduleOverrideMode =
      params.mode === 'holiday' || params.mode === 'break' ? params.mode : 'auto';
    const holidayDate = (params.holidayDate || '').trim();
    const resumeDate = (params.resumeDate || '').trim();
    const reason = (params.reason || '').trim();

    current.schedule_mode = mode;
    current.schedule_holiday_date = holidayDate;
    current.schedule_resume_date = resumeDate;
    current.schedule_reason = reason;

    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(current));
    this._lastSettingsFetch = Date.now() + 8000;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('portal_settings_changed', { detail: current }));
    }

    const payload = {
      action: 'SET_SCHEDULE_STATUS',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      schedule_mode: mode,
      schedule_holiday_date: holidayDate,
      schedule_resume_date: resumeDate,
      schedule_reason: reason,
    };

    let res = await this.postToScript(payload);
    if (!res.success) {
      const scriptUrl = this.getScriptUrl();
      if (scriptUrl) {
        try {
          const qs = new URLSearchParams({
            action: 'SET_SCHEDULE_STATUS',
            spreadsheetId: ADMIN_SPREADSHEET_ID,
            schedule_mode: mode,
            schedule_holiday_date: holidayDate,
            schedule_resume_date: resumeDate,
            schedule_reason: reason,
          });
          const gRes = await fetch(`${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}${qs.toString()}`);
          if (gRes.ok) {
            const gJson = await gRes.json();
            if (gJson?.success) {
              res = { success: true, data: gJson };
            } else {
              res = { success: false, error: gJson?.error || res.error };
            }
          }
        } catch {}
      }
    }

    let calendarAdded = false;
    if (mode === 'holiday' && params.addToCalendar && holidayDate) {
      try {
        const sem = params.semester || current.current_semester || 3;
        const { academicCalendarService } = await import('./academicCalendarService');
        const calRes = await academicCalendarService.fetchSemesterCalendar(sem, true);
        const existing = calRes.success && calRes.data ? calRes.data : [];
        const holidayTitle = reason || 'Declared Holiday';
        const alreadyExists = existing.some(
          (ev) =>
            ev.date === holidayDate &&
            ev.category === 'Holiday' &&
            ev.title.trim().toLowerCase() === holidayTitle.toLowerCase()
        );
        const nextList = alreadyExists
          ? existing
          : [
              ...existing,
              {
                id: `cal-s${sem}-${Date.now()}`,
                semester: sem,
                date: holidayDate,
                endDate: '',
                title: holidayTitle,
                category: 'Holiday',
                description: 'Marked from Admin Schedule Override',
              },
            ];
        const saveCalRes = await this.saveAcademicCalendarToSheet(sem, nextList);
        if (saveCalRes.success) {
          academicCalendarService.clearCache(sem);
          calendarAdded = !alreadyExists;
        }
      } catch {
        // Non-fatal if calendar sync fails
      }
    }

    if (res.success) {
      return { success: true, calendarAdded, settings: current };
    }
    return {
      success: false,
      calendarAdded,
      settings: current,
      error: res.error || 'Saved locally, but could not sync to Admin Google Sheet.',
    };
  },

  _cachedPortalSections: null as PortalSectionsConfig | null,
  _lastPortalSectionsFetch: 0,

  /**
   * Read Portal Sections visibility config from memory or localStorage
   */
  getPortalSections(): PortalSectionsConfig {
    if (this._cachedPortalSections) return this._cachedPortalSections;
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.PORTAL_SECTIONS);
      if (raw) {
        const normalized = normalizePortalSections(JSON.parse(raw));
        this._cachedPortalSections = normalized;
        return normalized;
      }
    } catch {}
    const defaults = { ...DEFAULT_PORTAL_SECTIONS };
    this._cachedPortalSections = defaults;
    return defaults;
  },

  /**
   * Save Portal Sections visibility config locally and optionally emit change event
   */
  setPortalSections(
    sections: PortalSectionsConfig,
    emitEvent = true,
    cooldownMs = 0
  ): PortalSectionsConfig {
    const normalized = normalizePortalSections(sections);
    this._cachedPortalSections = normalized;
    this._lastPortalSectionsFetch = Date.now() + cooldownMs;
    try {
      localStorage.setItem(STORAGE_KEYS.PORTAL_SECTIONS, JSON.stringify(normalized));
    } catch (e) {
      console.warn('Error saving portal sections to localStorage:', e);
    }
    if (emitEvent && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('portal_sections_changed', { detail: normalized })
      );
    }
    return normalized;
  },

  /**
   * Fetch live Portal Sections visibility from 'PortalSections' tab via Apps Script & GViz CSV
   */
  async fetchPortalSections(force = false): Promise<PortalSectionsConfig> {
    const cached = this.getPortalSections();
    const now = Date.now();

    if (this._lastPortalSectionsFetch && this._lastPortalSectionsFetch > now) {
      return cached;
    }
    if (!force && this._lastPortalSectionsFetch && now - this._lastPortalSectionsFetch < 2000) {
      return cached;
    }

    const adminSheetId = ADMIN_SPREADSHEET_ID;
    const scriptUrl = this.getScriptUrl();

    // 1. Zero-cache Apps Script fetch directly first (zero Netlify compute); only use proxy if no scriptUrl is set
    if (force && (scriptUrl || (typeof window !== 'undefined' && !import.meta.env.DEV))) {
      const endpoints: string[] = [];
      if (scriptUrl) {
        endpoints.push(
          `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=GET_PORTAL_SECTIONS&spreadsheetId=${encodeURIComponent(adminSheetId)}&_cb=${now}`
        );
      } else if (typeof window !== 'undefined' && !import.meta.env.DEV) {
        endpoints.push(
          `/api/admin-proxy?action=GET_PORTAL_SECTIONS&spreadsheetId=${encodeURIComponent(adminSheetId)}&_cb=${now}`
        );
      }

      for (const endpoint of endpoints) {
        try {
          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 3000);
          const response = await fetch(endpoint, { signal: ctrl.signal });
          clearTimeout(tid);

          if (response.ok) {
            const json = await response.json();
            if (json.success && Array.isArray(json.sections)) {
              const parsed = parsePortalSectionsRows(json.sections, false);
              if (parsed) {
                const changed = !arePortalSectionsEqual(cached, parsed);
                return this.setPortalSections(parsed, changed);
              }
            }
          }
        } catch {
          // Try next endpoint / GViz fallback
        }
      }
    }

    // 2. Direct GViz CSV fetch checking 'PortalSections' tab
    if (adminSheetId) {
      const isDev = import.meta.env.DEV;
      for (const sheetName of PORTAL_SECTIONS_SHEET_NAMES) {
        try {
          const cacheBuster = `&_cb=${Date.now()}`;
          const gvizUrl = isDev
            ? `/api/sheets-proxy/spreadsheets/d/${adminSheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}&headers=1${cacheBuster}`
            : `https://docs.google.com/spreadsheets/d/${adminSheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}&headers=1${cacheBuster}`;
          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 2200);
          const res = await fetch(gvizUrl, { signal: ctrl.signal });
          clearTimeout(tid);

          if (res.ok) {
            const text = await res.text();
            if (text && !text.includes('<!DOCTYPE html>')) {
              const rows = parseCSV(text);
              const parsed = parsePortalSectionsRows(rows, true);
              if (parsed) {
                const changed = !arePortalSectionsEqual(cached, parsed);
                return this.setPortalSections(parsed, changed);
              }
            }
          }
        } catch {
          // Try next sheet name
        }
      }
    }

    return cached;
  },

  /**
   * Persist updated Portal Sections visibility to 'PortalSections' tab in Admin Google Sheet
   */
  async savePortalSections(
    sections: PortalSectionsConfig
  ): Promise<{ success: boolean; data: PortalSectionsConfig; error?: string }> {
    const normalized = this.setPortalSections(sections, true, 8000);
    const adminEmail = this.getAdminUser()?.email || 'Administrator';
    const scriptUrl = this.getScriptUrl();
    const adminSheetId = ADMIN_SPREADSHEET_ID;

    let synced = false;
    let lastError: string | undefined;

    const payload = {
      action: 'SET_PORTAL_SECTIONS',
      spreadsheetId: adminSheetId,
      sections: normalized,
      updatedBy: adminEmail,
    };

    if (typeof window !== 'undefined' && !import.meta.env.DEV) {
      try {
        const res = await fetch('/api/admin-proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const json = await res.json().catch(() => null);
        if (res.ok && json && json.success !== false) {
          synced = true;
        } else if (json?.error) {
          lastError = json.error;
        }
      } catch (err: any) {
        lastError = err?.message;
      }
    }

    if (!synced && scriptUrl) {
      try {
        const getUrl = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=SET_PORTAL_SECTIONS&sections=${encodeURIComponent(JSON.stringify(normalized))}&updatedBy=${encodeURIComponent(adminEmail)}&spreadsheetId=${encodeURIComponent(adminSheetId)}`;
        const getRes = await fetch(getUrl).catch(() => null);
        if (getRes && getRes.ok) {
          synced = true;
        }
      } catch {}

      if (!synced) {
        try {
          await fetch(scriptUrl, {
            method: 'POST',
            mode: 'no-cors',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(payload),
          });
          synced = true;
        } catch (err: any) {
          lastError = err?.message || lastError;
        }
      }
    }

    return {
      success: synced,
      data: normalized,
      error: !synced ? lastError || 'Unable to save section settings to Google Sheets. Check Netlify environment variables.' : undefined,
    };
  },

  /**
   * Calculate aggregated Admin Dashboard stats
   */
  getAdminStats(passedLogs?: LoginLog[]): AdminStats {
    const logs = passedLogs || this.getLogs();
    const requests = this.getChangeRequests();
    const settings = this.getPortalSettings();

    const todayStr = new Date().toISOString().slice(0, 10);
    const todayLogs = logs.filter((l) => l.timestamp.startsWith(todayStr));
    const successfulLogins = logs.filter((l) => l.status === 'SUCCESS').length;
    const deniedLogins = logs.filter((l) => l.status === 'DENIED' || l.status === 'BLOCKED').length;
    const pendingRequests = requests.filter((r) => r.status === 'PENDING').length;

    return {
      total_logins: logs.length,
      today_logins: todayLogs.length,
      successful_logins: successfulLogins,
      denied_logins: deniedLogins,
      current_students_count: profileService.getAllLocal().length,
      pending_change_requests: pendingRequests,
      is_portal_locked: settings.is_locked,
      blocked_users_count: this.getBlockedUsers().length,
    };
  },

  /**
   * Fetch a student's idle-synced Drive activity log (.jsonl) via Apps Script
   */
  async fetchStudentActivityLogs(usn: string): Promise<{
    success: boolean;
    events: StudentActivityEvent[];
    lastUpdated?: string | null;
    error?: string;
  }> {
    const cleanUsn = usn.trim().toUpperCase();
    if (!cleanUsn) {
      return { success: false, events: [], error: 'Student USN is required.' };
    }

    const scriptUrl = this.getScriptUrl();
    if (!scriptUrl) {
      return { success: false, events: [], error: 'Backend endpoint not configured.' };
    }

    const tryFetch = async (url: string) => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 9000);
      try {
        const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
        if (!res.ok) return null;
        return await res.json();
      } catch {
        return null;
      } finally {
        clearTimeout(timeoutId);
      }
    };

    const query = `action=GET_ACTIVITY_LOGS&usn=${encodeURIComponent(cleanUsn)}&folderId=${encodeURIComponent(ACTIVITY_LOGS_DRIVE_FOLDER_ID)}&spreadsheetId=${encodeURIComponent(ADMIN_SPREADSHEET_ID)}`;
    let json = await tryFetch(`${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}${query}`);

    if (!json && typeof window !== 'undefined' && !window.location.hostname.includes('localhost')) {
      json = await tryFetch(`/.netlify/functions/admin-proxy?${query}`);
    }

    if (json && json.success) {
      return {
        success: true,
        events: Array.isArray(json.events) ? json.events : [],
        lastUpdated: json.lastUpdated || null,
      };
    }

    return {
      success: false,
      events: [],
      error: json?.error || 'Could not load student activity logs.',
    };
  },

  /**
   * Export logs as CSV format string
   */
  exportLogsCSV(passedLogs?: LoginLog[]): string {
    const logs = passedLogs || this.getLogs();
    const headers = ['ID', 'Timestamp', 'Student Name', 'USN', 'Email', 'Status', 'Device', 'Reason'];
    const rows = logs.map((l) => [
      `"${l.id}"`,
      `"${new Date(l.timestamp).toLocaleString()}"`,
      `"${l.student_name}"`,
      `"${l.usn}"`,
      `"${l.email}"`,
      `"${l.status}"`,
      `"${l.device || ''}"`,
      `"${l.reason || ''}"`,
    ]);
    return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  },
};
