import {
  AttendanceDatabaseConfig,
  AttendanceSheetMode,
  StudentAttendanceRecord,

} from '../types/attendance';
import { records } from './portal';
import { adminSheetService } from './adminSheetService';
import { ATTENDANCE_SPREADSHEET_ID, SEMESTER_ATTENDANCE_SHEETS } from '../config/sheetsConfig';

// In-memory cache & in-flight deduplication keyed by scheme+sheet+tab+semester
const attendanceCache = new Map<string, StudentAttendanceRecord[]>();
const inFlightAttendance = new Map<
  string,
  Promise<{
    success: boolean;
    data?: StudentAttendanceRecord[];
    isUnavailable?: boolean;
    error?: string;
  }>
>();

const buildCacheKey = (
  mode: AttendanceSheetMode,
  spreadsheetId: string,
  sheetName: string,
  semester: number
): string => `${mode}:${spreadsheetId}:${sheetName}:${semester}`;

const fetchedAt = new Map<string, number>();
function fresh(key: string) {
  return (fetchedAt.get(key) ?? 0) > Date.now() - 120000 && attendanceCache.has(key);
}
window.addEventListener('portal-session-change', () => attendanceService.clearCache());
// Clear in-memory and sessionStorage caches whenever admin switches database scheme
if (typeof window !== 'undefined') {
  window.addEventListener('portal_settings_changed', () => {
    attendanceCache.clear();
  });
}

export const attendanceService = {
  getActiveConfig(): AttendanceDatabaseConfig {
    return adminSheetService.getAttendanceDatabaseConfig();
  },

  getActiveSchemeMode(): AttendanceSheetMode {
    return this.getActiveConfig().activeMode;
  },

  clearCache() {
    attendanceCache.clear();
    inFlightAttendance.clear();
    try {
      if (typeof sessionStorage !== 'undefined') {
        Object.keys(sessionStorage)
          .filter((k) => k.startsWith('student_portal_attendance_'))
          .forEach((k) => sessionStorage.removeItem(k));
      }
    } catch {}
  },

  _resolveTargetSource(semester: number = 3): { mode: AttendanceSheetMode; spreadsheetId: string; sheetName: string } {
    const cfg = this.getActiveConfig();
    const src = cfg.sources[cfg.activeMode];
    const defaultTab = cfg.activeMode === 'subject_total' ? 'TL' : cfg.activeMode === 'total_only' ? 'T' : 'TLN';
    const spreadsheetId =
      semester === 3
        ? src.spreadsheetId || ATTENDANCE_SPREADSHEET_ID
        : SEMESTER_ATTENDANCE_SHEETS[semester] || '';
    return {
      mode: cfg.activeMode,
      spreadsheetId,
      sheetName: src.sheetName || defaultTab,
    };
  },

  hasCachedSemesterAttendance(semester: number): boolean {
    const { mode, spreadsheetId, sheetName } = this._resolveTargetSource(semester);
    if (!spreadsheetId) return false;
    const cacheKey = buildCacheKey(mode, spreadsheetId, sheetName, semester);
    return fresh(cacheKey);
  },

  getCachedStudentAttendance(usn: string, semester: number = 3): StudentAttendanceRecord | null {
    const { mode, spreadsheetId, sheetName } = this._resolveTargetSource(semester);
    if (!spreadsheetId) return null;
    const cacheKey = buildCacheKey(mode, spreadsheetId, sheetName, semester);
    if (!fresh(cacheKey)) return null;
    const list = attendanceCache.get(cacheKey);

    if (!list) return null;
    const cleanUsn = usn.trim().toUpperCase();
    return list.find((s) => s.usn.trim().toUpperCase() === cleanUsn) || null;
  },

  async fetchSemesterAttendance(
    semester: number,
    forceRefresh: boolean = false
  ): Promise<{
    success: boolean;
    data?: StudentAttendanceRecord[];
    isUnavailable?: boolean;
    error?: string;
  }> {
    const { mode, spreadsheetId, sheetName } = this._resolveTargetSource(semester);
    if (!spreadsheetId) {
      return {
        success: false,
        isUnavailable: true,
        error: `Attendance records for Semester ${semester} are not available yet.`,
      };
    }

    const cacheKey = buildCacheKey(mode, spreadsheetId, sheetName, semester);
    if (!forceRefresh && fresh(cacheKey)) return { success: true, data: attendanceCache.get(cacheKey)! };
    const current = inFlightAttendance.get(cacheKey);
    if (current) return current;
    const task = records<StudentAttendanceRecord>('attendance', {semester, mode, spreadsheetId, sheetName})
      .then(result => {
        if (result.success) {
          attendanceCache.set(cacheKey, result.data);
          fetchedAt.set(cacheKey, Date.now());
        }
        return result;
      }).finally(() => inFlightAttendance.delete(cacheKey));
    inFlightAttendance.set(cacheKey, task);
    return task;
  },


  async getStudentAttendance(
    usn: string,
    semester: number = 3,
    forceRefresh: boolean = false
  ): Promise<{
    success: boolean;
    data?: StudentAttendanceRecord;
    isUnavailable?: boolean;
    error?: string;
  }> {
    const res = await this.fetchSemesterAttendance(semester, forceRefresh);
    if (!res.success || !res.data) {
      return {
        success: false,
        isUnavailable: res.isUnavailable,
        error: res.error || `Semester ${semester} attendance is not available.`,
      };
    }

    const cleanUsn = usn.trim().toUpperCase();
    const student = res.data.find((s) => s.usn.trim().toUpperCase() === cleanUsn);

    if (!student) {
      return {
        success: false,
        error: `No attendance record found for USN: ${usn} in Semester ${semester}.`,
      };
    }

    return { success: true, data: student };
  },
};
