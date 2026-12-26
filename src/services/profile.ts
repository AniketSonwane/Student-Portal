import { Student } from '../types/auth';

export const PROFILE_SPREADSHEET_ID =
  (import.meta.env.VITE_GOOGLE_SHEETS_PROFILE_ID as string) || '';

import { StudentElectiveRecord } from './profileParser';
export * from './profileParser';
import { records } from './portal';
let cachedProfileDirectory: Student[] = [];
let updated = 0;
window.addEventListener('portal-session-change', () => { cachedProfileDirectory = []; updated = 0; });
export const profileService = {
  /**
   * Fetch all student profile records from Google Sheet with fallback
   */
  async fetchAllStudents(forceRefresh = false): Promise<{
    success: boolean;
    data: Student[];
    error?: string;
  }> {
    if (!forceRefresh && updated > Date.now() - 60000) return { success: true, data: cachedProfileDirectory };
    const result = await records<Student>('profile');
    if (result.success) {
      cachedProfileDirectory = result.data;
      updated = Date.now();
    }
    return result;
  },

  /**
   * Get student profile by USN directly from Google Sheet
   */
  async getStudentByUsn(usn: string, forceRefresh = false): Promise<Student | null> {
    const cleanUsn = usn.trim().toUpperCase();
    const res = await this.fetchAllStudents(forceRefresh);
    const student = res.data.find(
      (s) => s.usn.trim().toUpperCase() === cleanUsn
    );
    return student || null;
  },

  /**
   * Get student profile by email (college_email or google_email)
   */
  async getStudentByEmail(email: string, forceRefresh = false): Promise<Student | null> {
    const cleanEmail = email.trim().toLowerCase();
    const res = await this.fetchAllStudents(forceRefresh);
    const student = res.data.find(
      (s) =>
        (s.college_email && s.college_email.toLowerCase() === cleanEmail) ||
        (s.google_email && s.google_email.toLowerCase() === cleanEmail)
    );
    return student || null;
  },

  /**
   * Fetch MDM and OE elective subjects per USN from the 2nd tab (e.g. `sem3-MDM/OE`)
   * of the Student Detail spreadsheet.
   */
  async fetchStudentElectives(
    semester: number = 3,
    forceRefresh = false
  ): Promise<{
    success: boolean;
    data: Map<string, StudentElectiveRecord>;
    tabName?: string;
    error?: string;
  }> {
    const result = await records<StudentElectiveRecord>('electives', {semester, forceRefresh});
    return {...result, data: new Map(result.data.map(row => [row.usn.toUpperCase(), row]))};
  },


  /**
   * Merge loaded MDM/OE records into a Student roster array without mutating the source objects.
   */
  mergeElectivesIntoRoster(
    roster: Student[],
    electivesMap: Map<string, StudentElectiveRecord>
  ): Student[] {
    if (!electivesMap || electivesMap.size === 0) return roster;
    const seen = new Set<string>();
    const merged: Student[] = roster.map((st) => {
      const key = String(st.usn || '').trim().toUpperCase();
      seen.add(key);
      const el = electivesMap.get(key);
      if (!el) return st;
      return {
        ...st,
        name: st.name && st.name !== 'NA' ? st.name : el.name || st.name,
        mdm: el.mdm,
        oe: el.oe,
      };
    });

    // Include any students listed in the MDM/OE tab even if not yet cached in Tab-1
    electivesMap.forEach((el, usn) => {
      if (seen.has(usn)) return;
      merged.push({
        student_id: usn,
        usn,
        google_email: `${usn.toLowerCase()}@student.college.edu`,
        name: el.name || usn,
        current_semester: 3,
        college_year: '2nd Year',
        mdm: el.mdm,
        oe: el.oe,
      });
    });

    return merged;
  },

  /**
   * Get synchronous in-memory loaded roster
   */
  getAllLocal(): Student[] {
    return cachedProfileDirectory || [];
  },
};
