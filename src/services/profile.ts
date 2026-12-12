import { Student } from '../types/auth';

export const PROFILE_SPREADSHEET_ID =
  (import.meta.env.VITE_GOOGLE_SHEETS_PROFILE_ID as string) || '';

/**
 * Clean cell values: if empty, whitespace, or invalid -> returns 'NA'
 */
export const cleanProfileValue = (v: string | undefined | null): string => {
  if (!v) return 'NA';
  const t = v.trim();
  if (
    !t ||
    t === '""' ||
    t === "''" ||
    t.toUpperCase() === 'N/A' ||
    t.toUpperCase() === 'NA' ||
    t === '-'
  ) {
    return 'NA';
  }
  return t;
};

/**
 * Universal CSV row parser handling quotes and newlines
 */
export function parseCSVRows(text: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentVal = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];

    if (c === '"') {
      if (inQuotes && next === '"') {
        currentVal += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === ',' && !inQuotes) {
      currentRow.push(currentVal.trim());
      currentVal = '';
    } else if ((c === '\r' || c === '\n') && !inQuotes) {
      if (c === '\r' && next === '\n') i++;
      currentRow.push(currentVal.trim());
      if (currentRow.some((col) => col.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentVal = '';
    } else {
      currentVal += c;
    }
  }

  if (currentVal || currentRow.length > 0) {
    currentRow.push(currentVal.trim());
    if (currentRow.some((col) => col.length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

/**
 * Parse Profile Google Sheet CSV text into Student records
 */
export function parseProfileCSV(csvText: string): Student[] {
  const rows = parseCSVRows(csvText);
  if (rows.length < 2) return [];

  const students: Student[] = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length < 3 || !r[1]) continue;

    const srNo = cleanProfileValue(r[0]);
    const usn = cleanProfileValue(r[1]);
    const name = cleanProfileValue(r[2]);
    const collegeEmail = cleanProfileValue(r[3]);
    const personalEmail = cleanProfileValue(r[4]);
    const phone = cleanProfileValue(r[5]);
    const gender = cleanProfileValue(r[6]);
    const bloodGroup = cleanProfileValue(r[7]);
    const ageRaw = cleanProfileValue(r[8]);
    const dob = cleanProfileValue(r[9]);
    const pob = cleanProfileValue(r[10]);
    const leetcode = cleanProfileValue(r[11]);
    const linkedin = cleanProfileValue(r[12]);
    const github = cleanProfileValue(r[13]);
    const insta = cleanProfileValue(r[14]);
    const cgpa = cleanProfileValue(r[15]);
    const currentSemRaw = cleanProfileValue(r[16]);
    const currentYearRaw = cleanProfileValue(r[17]);
    const category = cleanProfileValue(r[18]);

    const currentSem =
      currentSemRaw !== 'NA' ? parseInt(currentSemRaw, 10) || 3 : 3;

    let collegeYear = 'NA';
    if (currentYearRaw !== 'NA') {
      if (currentYearRaw === '1') collegeYear = '1st Year';
      else if (currentYearRaw === '2') collegeYear = '2nd Year';
      else if (currentYearRaw === '3') collegeYear = '3rd Year';
      else if (currentYearRaw === '4') collegeYear = '4th Year';
      else collegeYear = `Year ${currentYearRaw}`;
    }

    students.push({
      student_id: usn,
      usn,
      google_email:
        collegeEmail !== 'NA'
          ? collegeEmail
          : `${usn.toLowerCase()}@student.college.edu`,
      name,
      college_email: collegeEmail,
      personal_email: personalEmail,
      phone,
      gender,
      blood_group: bloodGroup,
      age: ageRaw !== 'NA' ? parseInt(ageRaw, 10) || ageRaw : 'NA',
      dob,
      address: pob !== 'NA' ? pob : 'NA',
      pob: pob !== 'NA' ? pob : 'NA',
      category,
      cgpa,
      current_semester: currentSem,
      college_year: collegeYear,
      sr_no: srNo,
      socials: {
        github,
        instagram: insta,
        leetcode,
        linkedin,
      },
    });
  }

  return students;
}

export interface StudentElectiveRecord {
  usn: string;
  name: string;
  mdm: string;
  oe: string;
}

const cleanElectiveCell = (v: string | undefined | null): string => {
  const cleaned = cleanProfileValue(v);
  return cleaned === 'NA' ? '' : cleaned;
};

/**
 * Parse the 2nd tab (e.g. `sem3-MDM/OE`) of the Student Detail Sheet.
 * Returns null when the CSV is not an MDM/OE sheet (for example, Google's default Tab-1 fallback).
 */
export function parseElectivesCSV(csvText: string): Map<string, StudentElectiveRecord> | null {
  const rows = parseCSVRows(csvText);
  if (rows.length < 2) return null;

  const header = rows[0].map((h) =>
    String(h || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
  );

  const usnCol = header.findIndex((h) => h === 'usn' || h.includes('rollno') || h.includes('usn'));
  const mdmCol = header.findIndex((h) => h === 'mdm' || h.includes('multidisciplinary'));
  const oeCol = header.findIndex((h) => h === 'oe' || h.includes('openelective'));
  const nameCol = header.findIndex((h) => h === 'name' || h.includes('studentname'));

  // Reject Tab-1 profile responses that lack MDM/OE columns
  if (usnCol === -1 || (mdmCol === -1 && oeCol === -1)) {
    return null;
  }

  const map = new Map<string, StudentElectiveRecord>();
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r) continue;
    const usn = String(r[usnCol] || '').trim().toUpperCase();
    if (!usn || !/[A-Z]{2,4}\d/.test(usn)) continue;

    map.set(usn, {
      usn,
      name: nameCol !== -1 ? cleanElectiveCell(r[nameCol]) : '',
      mdm: mdmCol !== -1 ? cleanElectiveCell(r[mdmCol]) : '',
      oe: oeCol !== -1 ? cleanElectiveCell(r[oeCol]) : '',
    });
  }

  return map.size > 0 ? map : null;
}

const PROFILE_SESSION_KEY = 'student_portal_profile_cache';
const electivesMemoryCache = new Map<number, { data: Map<string, StudentElectiveRecord>; ts: number }>();
const ELECTIVES_CACHE_TTL_MS = 5 * 60 * 1000;

// In-memory cache for loaded profile directory initialized from session storage
let cachedProfileDirectory: Student[] = (() => {
  try {
    const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(PROFILE_SESSION_KEY) : null;
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
})();

export const profileService = {
  /**
   * Fetch all student profile records from Google Sheet with fallback
   */
  async fetchAllStudents(forceRefresh = false): Promise<{
    success: boolean;
    data: Student[];
    error?: string;
  }> {
    if (!forceRefresh && cachedProfileDirectory && cachedProfileDirectory.length > 0) {
      return { success: true, data: cachedProfileDirectory };
    }

    const spreadsheetId = PROFILE_SPREADSHEET_ID;
    const cacheBuster = forceRefresh ? `&_t=${Date.now()}` : '';
    const endpoints = [
      `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv${cacheBuster}`,
      `/.netlify/functions/marks?spreadsheetId=${encodeURIComponent(spreadsheetId)}`,
      `/api/sheets-proxy/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv${cacheBuster}`,
    ];

    let csvText: string | null = null;
    let lastError: string = '';

    for (const url of endpoints) {
      try {
        const response = await fetch(url);
        if (response.ok) {
          const text = await response.text();
          if (text && text.length > 50 && !text.includes('<!DOCTYPE html>')) {
            csvText = text;
            break;
          }
        }
      } catch (err: any) {
        lastError = err?.message || 'Network request failed';
      }
    }

    if (!csvText) {
      if (cachedProfileDirectory && cachedProfileDirectory.length > 0) {
        return { success: true, data: cachedProfileDirectory };
      }
      return {
        success: false,
        data: [],
        error: `Unable to load student profile: ${lastError || 'Empty response'}`,
      };
    }

    try {
      const parsed = parseProfileCSV(csvText);
      if (parsed.length === 0) {
        return {
          success: false,
          data: cachedProfileDirectory || [],
          error: 'No valid student records found in student directory.',
        };
      }

      cachedProfileDirectory = parsed;
      try {
        sessionStorage.setItem(PROFILE_SESSION_KEY, JSON.stringify(parsed));
      } catch {}
      return { success: true, data: parsed };
    } catch (err: any) {
      return {
        success: false,
        data: cachedProfileDirectory || [],
        error: `Failed to load student profile records: ${err?.message || 'Invalid format'}`,
      };
    }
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
    if (!forceRefresh) {
      const cached = electivesMemoryCache.get(semester);
      if (cached && Date.now() - cached.ts < ELECTIVES_CACHE_TTL_MS) {
        return { success: true, data: cached.data };
      }
    }

    const spreadsheetId = PROFILE_SPREADSHEET_ID;
    if (!spreadsheetId) {
      return { success: false, data: new Map(), error: 'PROFILE_SPREADSHEET_ID not configured' };
    }

    const cacheBuster = forceRefresh ? `&_t=${Date.now()}` : '';
    const tabCandidates = Array.from(
      new Set([
        `sem${semester}-MDM/OE`,
        `sem${semester}-mdm./oe`,
        `sem${semester}-mdm/oe`,
        `SEM${semester}-MDM/OE`,
        `Sem${semester}-MDM/OE`,
        `sem${semester} mdm/oe`,
        'MDM/OE',
      ])
    );

    for (const tabName of tabCandidates) {
      const encodedSheet = encodeURIComponent(tabName);
      const endpoints = [
        `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&sheet=${encodedSheet}${cacheBuster}`,
        `/api/sheets-proxy/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&sheet=${encodedSheet}${cacheBuster}`,
      ];

      for (const url of endpoints) {
        try {
          const res = await fetch(url);
          if (!res.ok) continue;
          const text = await res.text();
          if (!text || text.length < 20 || text.includes('<!DOCTYPE html>')) continue;

          const parsed = parseElectivesCSV(text);
          if (parsed && parsed.size > 0) {
            electivesMemoryCache.set(semester, { data: parsed, ts: Date.now() });
            return { success: true, data: parsed, tabName };
          }
        } catch {
          // Try next endpoint / tab candidate
        }
      }
    }

    const stale = electivesMemoryCache.get(semester)?.data;
    if (stale && stale.size > 0) {
      return { success: true, data: stale };
    }
    return {
      success: false,
      data: new Map(),
      error: `Could not load sem${semester}-MDM/OE tab from Student Detail sheet.`,
    };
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
