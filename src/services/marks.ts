import { StudentSemesterMarks } from '../types/marks';
import { SEMESTER_SHEETS_CONFIG, SUPPORTED_SEMESTERS } from '../config/sheetsConfig';
import { records } from './portal';

export interface GlobalCourseSearchResult {
  code: string;
  name: string;
  semester: number;
  type: 'Theory' | 'Practical' | 'Activity';
  total: string;
  maxTotal: number;
  grade: string;
  isCompleted: boolean;
}

const MARKS_CACHE_TTL_MS = 2 * 60 * 1000; // 2 minutes

const marksCache = new Map<number, { data: StudentSemesterMarks[]; timestamp: number }>();
const inFlightMarks = new Map<
  number,
  Promise<{ success: boolean; data?: StudentSemesterMarks[]; error?: string }>
>();

window.addEventListener('portal-session-change', () => marksService.clearCache());
export const marksService = {
  /**
   * Synchronously check if fresh semester marks exist in memory
   */
  hasCachedSemesterMarks(semester: number): boolean {
    const cached = marksCache.get(semester);
    return Boolean(cached && Date.now() - cached.timestamp < MARKS_CACHE_TTL_MS);
  },

  /**
   * Synchronously read cached student marks if available and fresh
   */
  getCachedStudentMarks(usn: string, semester: number = 1): StudentSemesterMarks | null {
    const cached = marksCache.get(semester);
    if (!cached || Date.now() - cached.timestamp >= MARKS_CACHE_TTL_MS) return null;
    const cleanUsn = usn.trim().toUpperCase();
    return cached.data.find((m) => m.usn.trim().toUpperCase() === cleanUsn) || null;
  },

  /**
   * Clear in-memory marks cache (all semesters or a specific one)
   */
  clearCache(semester?: number): void {
    if (typeof semester === 'number') {
      marksCache.delete(semester);
      inFlightMarks.delete(semester);
    } else {
      marksCache.clear();
      inFlightMarks.clear();
    }
  },

  /**
   * Fetch all student marks from a semester's Google Sheet Master-Sheet (with short-lived cache & deduplication)
   */
  async fetchSemesterMarks(
    semester: number,
    forceRefresh: boolean = false
  ): Promise<{ success: boolean; data?: StudentSemesterMarks[]; error?: string }> {
    const config = SEMESTER_SHEETS_CONFIG[semester];
    if (!config || !config.spreadsheetId) {
      return {
        success: false,
        error: `Semester ${semester} marks record has not been connected yet.`,
      };
    }

    const running = inFlightMarks.get(semester);
    if (running) return running;
    if (!forceRefresh) {
      const cached = marksCache.get(semester);
      if (cached && Date.now() - cached.timestamp < MARKS_CACHE_TTL_MS) {
        return { success: true, data: cached.data };
      }

    }

    const fetchPromise = records<StudentSemesterMarks>('marks', {semester})
      .then((res) => {
        if (res.success && res.data) {
          marksCache.set(semester, { data: res.data, timestamp: Date.now() });
        }
        return res;
      })
      .finally(() => {
        inFlightMarks.delete(semester);
      });

    inFlightMarks.set(semester, fetchPromise);
    return fetchPromise;
  },

  /**
   * Retrieve semester marks for a student by USN and semester
   */
  async getStudentMarks(
    usn: string,
    semester: number = 1,
    forceRefresh: boolean = false
  ): Promise<{ success: boolean; data?: StudentSemesterMarks; error?: string }> {
    const res = await this.fetchSemesterMarks(semester, forceRefresh);
    if (!res.success || !res.data) {
      return {
        success: false,
        error: res.error || `Semester ${semester} marks are not available.`,
      };
    }

    const cleanUsn = usn.trim().toUpperCase();
    const student = res.data.find(
      (m) => m.usn.trim().toUpperCase() === cleanUsn
    );

    if (!student) {
      return {
        success: false,
        error: `No marks record found for USN: ${usn} in Semester ${semester}.`,
      };
    }

    return {
      success: true,
      data: student,
    };
  },

  /**
   * Get list of semesters where marks exist for a student (parallelized)
   */
  async getAvailableSemestersForStudent(usn: string): Promise<number[]> {
    const cleanUsn = usn.trim().toUpperCase();
    const configuredSems = Array.from(SUPPORTED_SEMESTERS).filter(
      (sem) => Boolean(SEMESTER_SHEETS_CONFIG[sem]?.spreadsheetId)
    );
    const responses = await Promise.all(configuredSems.map((sem) => this.fetchSemesterMarks(sem)));
    const available: number[] = [];
    responses.forEach((res, idx) => {
      if (res.success && res.data && res.data.some((m) => m.usn.trim().toUpperCase() === cleanUsn)) {
        available.push(configuredSems[idx]);
      }
    });
    return available.length > 0 ? available : [1, 2, 3];
  },

  /**
   * Search courses across all connected semester sheets for a student (parallelized)
   */
  async searchAllSemesters(usn: string, query: string): Promise<GlobalCourseSearchResult[]> {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return [];

    const results: GlobalCourseSearchResult[] = [];
    const semResponses = await Promise.all(
      SUPPORTED_SEMESTERS.map(async (sem) => ({
        sem,
        res: await this.getStudentMarks(usn, sem),
      }))
    );

    for (const { sem, res } of semResponses) {
      if (res.success && res.data && res.data.subjects) {
        res.data.subjects.forEach((sub) => {
          if (
            sub.code.toLowerCase().includes(trimmed) ||
            sub.name.toLowerCase().includes(trimmed)
          ) {
            results.push({
              code: sub.code,
              name: sub.name,
              semester: sem,
              type: sub.type,
              total: sub.total,
              maxTotal: sub.maxTotal,
              grade: sub.grade,
              isCompleted: sub.grade !== '-' && sub.grade !== 'IP',
            });
          }
        });
      }
    }

    return results;
  },

  /**
   * Get all marks for student selection/inspection (fetches live from Google Sheets)
   */
  async getAllMarks(semester: number = 1): Promise<StudentSemesterMarks[]> {
    const res = await this.fetchSemesterMarks(semester);
    return res.success && res.data ? res.data : [];
  },
};
