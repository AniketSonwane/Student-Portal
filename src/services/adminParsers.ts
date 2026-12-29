import { LoginLog, BlockedUser, PortalSectionKey, PortalSectionStatus, PortalSectionsConfig, PORTAL_SECTION_DEFINITIONS, PortalSettings } from '../types/admin';
import { AttendanceSheetMode } from '../types/attendance';
export const INVALID_IDENTIFIERS = new Set(['', 'na', 'n/a', 'none', '-', 'null', 'undefined']);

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
  forms: 'enabled',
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

export function parseLoginLogRows(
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

export function normalizeAttendanceMode(val: unknown): AttendanceSheetMode {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'tl' || s === '2' || s === 'subject_total') return 'subject_total';
  if (s === 't' || s === '3' || s === 'total_only') return 'total_only';
  if (s === 'tln' || s === '1' || s === 'subject_lecture_total') return 'subject_lecture_total';
  return VALID_ATTENDANCE_MODES.has(s as AttendanceSheetMode)
    ? (s as AttendanceSheetMode)
    : 'subject_lecture_total';
}

export function attendanceModeToShortFormat(mode: AttendanceSheetMode): 'TLN' | 'TL' | 'T' {
  if (mode === 'subject_total') return 'TL';
  if (mode === 'total_only') return 'T';
  return 'TLN';
}

export function applySettingKeyValue(settings: PortalSettings, rawKey: unknown, rawVal: unknown) {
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

export function normalizePortalSections(input?: Partial<Record<string, unknown>> | null): PortalSectionsConfig {
  const result: PortalSectionsConfig = { ...DEFAULT_PORTAL_SECTIONS };
  if (!input || typeof input !== 'object') return result;

  for (const key of Object.keys(DEFAULT_PORTAL_SECTIONS) as PortalSectionKey[]) {
    if (Object.prototype.hasOwnProperty.call(input, key)) {
      result[key] = normalizePortalSectionStatus(input[key]);
    }
  }
  return result;
}

export function arePortalSectionsEqual(a: PortalSectionsConfig, b: PortalSectionsConfig): boolean {
  return (Object.keys(DEFAULT_PORTAL_SECTIONS) as PortalSectionKey[]).every(
    (k) => a[k] === b[k]
  );
}

export function parsePortalSectionsRows(rows: any[][], requireHeader: boolean): PortalSectionsConfig | null {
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

export function normalizeIdentifier(val: string): string {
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

export function parseBlockedUserRows(rows: any[][], requireHeader: boolean): BlockedUser[] | null {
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

