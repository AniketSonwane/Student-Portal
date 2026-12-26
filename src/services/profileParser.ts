import { Student } from '../types/auth';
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
