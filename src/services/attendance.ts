import {
  AttendanceDatabaseConfig,
  AttendanceSheetMode,
  StudentAttendanceRecord,
  SubjectAttendance,
} from '../types/attendance';
import { parseCSV } from './sheetParser';
import { STUDENT_MDM_ALLOCATIONS, STUDENT_OE_ALLOCATIONS } from '../config/electiveAllocations';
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

function getAttendanceStatus(pct: number): 'Safe' | 'Warning' | 'Critical' {
  if (pct >= 75) return 'Safe';
  if (pct >= 65) return 'Warning';
  return 'Critical';
}

function extractTotalFromHeader(headerCell?: string): number | undefined {
  if (!headerCell) return undefined;
  const match = headerCell.match(/\[(\d+)\]/);
  return match ? parseInt(match[1], 10) : undefined;
}

function findHeaderCol(header: string[] | undefined, patterns: RegExp[], fallback: number): number {
  if (!header || header.length === 0) return fallback;
  for (const pat of patterns) {
    const idx = header.findIndex((h) => pat.test((h || '').trim().toLowerCase()));
    if (idx !== -1) return idx;
  }
  return fallback;
}

function parseNumericPct(raw?: string): number | null {
  if (!raw) return null;
  const clean = raw.trim().replace(/%/g, '');
  if (!clean || clean === '-' || clean.includes('#')) return null;
  const num = parseFloat(clean);
  return isNaN(num) ? null : num;
}

function parsePairedSubjectLayout(
  r: string[],
  semester: number,
  headerRow: string[] | undefined,
  includeLectures: boolean,
  mode: AttendanceSheetMode
): StudentAttendanceRecord | null {
  const srn = (r[0] || '').trim();
  const usn = (r[1] || '').trim();
  const name = (r[2] || '').trim();

  if (!usn || !name || usn.toLowerCase().includes('usn')) {
    return null;
  }

  const cleanUsn = usn.toUpperCase();
  const mdmAlloc = STUDENT_MDM_ALLOCATIONS[cleanUsn];
  const oeAlloc = STUDENT_OE_ALLOCATIONS[cleanUsn];
  const subjects: SubjectAttendance[] = [];

  const commonDefs = [
    { code: 'CAO', name: 'Computer Architecture and Organization', attCol: 3, pctCol: 4, fallbackTotal: 36 },
    { code: 'DSA', name: 'Data Structures & Algorithms', attCol: 5, pctCol: 6, fallbackTotal: 31 },
    { code: 'DSAL', name: 'Data Structures & Algorithms Lab', attCol: 7, pctCol: 8, fallbackTotal: 12 },
    { code: 'ED', name: 'Entrepreneurship Development', attCol: 9, pctCol: 10, fallbackTotal: 21 },
    { code: 'DMGT', name: 'Discrete Mathematics & Graph Theory', attCol: 11, pctCol: 12, fallbackTotal: 52 },
    { code: 'ES', name: 'Environmental Studies', attCol: 13, pctCol: 14, fallbackTotal: 21 },
    { code: 'FCC', name: 'Fundamentals of Cloud Computing Lab', attCol: 15, pctCol: 16, fallbackTotal: 10 },
  ];

  for (const def of commonDefs) {
    const rawAtt = r[def.attCol];
    const numAtt = parseFloat((rawAtt || '').trim());
    const hasAtt = !isNaN(numAtt);

    const rawPct = r[def.pctCol];
    const cleanPct = rawPct ? rawPct.trim().replace('%', '') : '';
    const numPct = parseFloat(cleanPct);
    const hasPct = !isNaN(numPct);

    const total = (headerRow ? extractTotalFromHeader(headerRow[def.attCol]) : undefined) ?? def.fallbackTotal;
    const attended = hasAtt ? Math.round(numAtt) : undefined;
    const pctStr = hasPct ? numPct.toFixed(2) : cleanPct || '-';
    const finalPct = hasPct ? numPct : attended !== undefined && total ? (attended / total) * 100 : 0;

    subjects.push({
      code: def.code,
      name: def.name,
      percentage: pctStr,
      numericPercentage: finalPct,
      attendedLectures: includeLectures ? attended : undefined,
      totalLectures: includeLectures ? total : undefined,
      attendedDisplay:
        includeLectures && attended !== undefined
          ? total
            ? `${attended} / ${total}`
            : `${attended}`
          : undefined,
      isAllotted: true,
      status: getAttendanceStatus(finalPct),
      category: 'Common',
    });
  }

  // MDM Theory
  const mdmAttRaw = r[17];
  const mdmPctRaw = r[18];
  const mdmPctClean = mdmPctRaw ? mdmPctRaw.trim().replace('%', '') : '';
  if (mdmPctClean && mdmPctClean !== '-' && !mdmPctClean.includes('#')) {
    const numPct = parseFloat(mdmPctClean);
    const hasPct = !isNaN(numPct);
    const numAtt = parseFloat(mdmAttRaw || '');
    const attended = !isNaN(numAtt) ? Math.round(numAtt) : undefined;
    const finalPct = hasPct ? numPct : 0;
    subjects.push({
      code: mdmAlloc ? mdmAlloc.code : 'MDM',
      name: mdmAlloc ? mdmAlloc.name : 'MDM Theory',
      percentage: hasPct ? numPct.toFixed(2) : mdmPctClean,
      numericPercentage: finalPct,
      attendedLectures: includeLectures ? attended : undefined,
      totalLectures: undefined,
      attendedDisplay: includeLectures && attended !== undefined ? `${attended}` : undefined,
      isAllotted: true,
      status: getAttendanceStatus(finalPct),
      category: 'MDM',
    });
  }

  // MDM Lab
  const mdmLabAttRaw = r[19];
  const mdmLabPctRaw = r[20];
  const mdmLabPctClean = mdmLabPctRaw ? mdmLabPctRaw.trim().replace('%', '') : '';
  if (mdmLabPctClean && mdmLabPctClean !== '-' && !mdmLabPctClean.includes('#')) {
    const numPct = parseFloat(mdmLabPctClean);
    const hasPct = !isNaN(numPct);
    const numAtt = parseFloat(mdmLabAttRaw || '');
    const attended = !isNaN(numAtt) ? Math.round(numAtt) : undefined;
    const finalPct = hasPct ? numPct : 0;
    subjects.push({
      code: mdmAlloc?.labCode ? mdmAlloc.labCode : 'MDML',
      name: mdmAlloc?.labName ? mdmAlloc.labName : 'MDM Lab',
      percentage: hasPct ? numPct.toFixed(2) : mdmLabPctClean,
      numericPercentage: finalPct,
      attendedLectures: includeLectures ? attended : undefined,
      totalLectures: undefined,
      attendedDisplay: includeLectures && attended !== undefined ? `${attended}` : undefined,
      isAllotted: true,
      status: getAttendanceStatus(finalPct),
      category: 'MDM',
    });
  }

  // Open Elective
  const oeAttRaw = r[21];
  const oePctRaw = r[22];
  const oePctClean = oePctRaw ? oePctRaw.trim().replace('%', '') : '';
  if (oePctClean && oePctClean !== '-' && !oePctClean.includes('#')) {
    const numPct = parseFloat(oePctClean);
    const hasPct = !isNaN(numPct);
    const numAtt = parseFloat(oeAttRaw || '');
    const attended = !isNaN(numAtt) ? Math.round(numAtt) : undefined;
    const finalPct = hasPct ? numPct : 0;
    subjects.push({
      code: oeAlloc ? oeAlloc.code : 'OE',
      name: oeAlloc ? oeAlloc.name : 'Open Elective (OE)',
      percentage: hasPct ? numPct.toFixed(2) : oePctClean,
      numericPercentage: finalPct,
      attendedLectures: includeLectures ? attended : undefined,
      totalLectures: undefined,
      attendedDisplay: includeLectures && attended !== undefined ? `${attended}` : undefined,
      isAllotted: true,
      status: getAttendanceStatus(finalPct),
      category: 'OE',
    });
  }

  const rawAvg = (r[23] || '').trim().replace('%', '');
  const numAvg = parseFloat(rawAvg);
  const isValidAvg = !isNaN(numAvg);
  const enrolledAvg =
    subjects.length > 0
      ? subjects.reduce((acc, s) => acc + s.numericPercentage, 0) / subjects.length
      : 0;

  const finalAvg =
    isValidAvg && Math.abs(numAvg - enrolledAvg) < 5
      ? numAvg
      : enrolledAvg > 0
      ? enrolledAvg
      : isValidAvg
      ? numAvg
      : 0;

  const totalAttended = includeLectures
    ? subjects.reduce((sum, s) => sum + (s.attendedLectures || 0), 0)
    : 0;
  const totalDelivered = includeLectures
    ? subjects.reduce((sum, s) => sum + (s.totalLectures || 0), 0)
    : 0;

  return {
    srn,
    usn,
    name,
    semester,
    subjects,
    totalAverage: finalAvg.toFixed(2),
    numericAverage: finalAvg,
    totalAttendedLectures: totalAttended > 0 ? totalAttended : undefined,
    totalDeliveredLectures: totalDelivered > 0 ? totalDelivered : undefined,
    status: getAttendanceStatus(finalAvg),
    schemeMode: mode,
  };
}

function parseGenericAttendanceRow(
  r: string[],
  semester: number,
  headerRow: string[] | undefined,
  mode: AttendanceSheetMode
): StudentAttendanceRecord | null {
  const srnCol = findHeaderCol(headerRow, [/^sr/, /s\.?no/, /^sl/], 0);
  const usnCol = findHeaderCol(headerRow, [/usn/, /roll/, /prn/, /^id$/], 1);
  const nameCol = findHeaderCol(headerRow, [/name/, /student/], 2);

  const srn = (r[srnCol] || '').trim();
  const usn = (r[usnCol] || '').trim();
  const name = (r[nameCol] || '').trim();

  if (!usn || !name || usn.toLowerCase().includes('usn')) {
    return null;
  }

  const totalCol = findHeaderCol(
    headerRow,
    [/^total\s*(avg|average|%|attendance|pct)?$/, /overall/, /average/, /aggregate/],
    Math.max(0, (headerRow?.length || r.length) - 1)
  );

  const rawTotalPct = parseNumericPct(r[totalCol]);

  // Mode 3: Total Only (Tab T has Student details SRN, USN, Student Name, Average [Col 3], plus helper 'Out of 10' cols at 17+)
  if (mode === 'total_only') {
    const totalColExact = findHeaderCol(
      headerRow,
      [/^average\s*%?$/i, /^total\s*(avg|average|%|attendance|pct)?$/i, /overall/i, /aggregate/i],
      3
    );
    let finalAvg = parseNumericPct(r[totalColExact]);
    if (finalAvg === null) {
      for (let c = 3; c < r.length; c++) {
        const h = (headerRow?.[c] || '').toLowerCase();
        if (h.includes('out of')) continue;
        const parsed = parseNumericPct(r[c]);
        if (parsed !== null) {
          finalAvg = parsed;
          break;
        }
      }
    }
    const safeAvg = finalAvg ?? 0;
    const attendedCol = findHeaderCol(headerRow, [/^attended/, /present/], -1);
    const deliveredCol = findHeaderCol(headerRow, [/^delivered/, /conducted/, /lectures$/], -1);
    const attendedVal = attendedCol >= 0 ? parseFloat((r[attendedCol] || '').trim()) : NaN;
    const deliveredVal = deliveredCol >= 0 ? parseFloat((r[deliveredCol] || '').trim()) : NaN;

    return {
      srn,
      usn,
      name,
      semester,
      subjects: [],
      totalAverage: safeAvg.toFixed(2),
      numericAverage: safeAvg,
      totalAttendedLectures: !isNaN(attendedVal) ? Math.round(attendedVal) : undefined,
      totalDeliveredLectures: !isNaN(deliveredVal) ? Math.round(deliveredVal) : undefined,
      status: getAttendanceStatus(safeAvg),
      schemeMode: 'total_only',
    };
  }

  // Generic header-driven columns for Subject-wise + Lectures + Total (Mode 1) or Subject-wise + Total (Mode 2)
  const subjects: SubjectAttendance[] = [];
  const skipCols = new Set([srnCol, usnCol, nameCol, totalCol]);
  const hdrs = headerRow || r.map((_, i) => `Subject ${i}`);

  let c = 0;
  while (c < Math.max(r.length, hdrs.length)) {
    if (skipCols.has(c)) {
      c++;
      continue;
    }
    const h = (hdrs[c] || '').trim();
    const hLower = h.toLowerCase();
    if (
      !h ||
      hLower === 'section' ||
      hLower === 'batch' ||
      hLower === 'sem' ||
      hLower === 'semester' ||
      hLower === 'status'
    ) {
      c++;
      continue;
    }

    const nextH = (hdrs[c + 1] || '').trim();
    const nextLower = nextH.toLowerCase();

    // Check if paired [Subject Attended, Subject %] columns
    if (
      c + 1 < hdrs.length &&
      !skipCols.has(c + 1) &&
      (nextLower.includes('%') || nextLower.includes('pct') || nextLower.includes('percent'))
    ) {
      const attNum = parseFloat((r[c] || '').trim());
      const pctNum = parseNumericPct(r[c + 1]);
      if (pctNum !== null) {
        const cleanName = h.replace(/\[.*?\]/g, '').replace(/attended/i, '').trim() || `Sub ${subjects.length + 1}`;
        const code = cleanName.split(/\s+/).length === 1
          ? cleanName.toUpperCase()
          : cleanName
              .split(/\s+/)
              .map((w) => w[0])
              .join('')
              .toUpperCase()
              .slice(0, 6);
        const headerTotal = extractTotalFromHeader(h);
        const includeLec = mode === 'subject_lecture_total';
        const attended = !isNaN(attNum) ? Math.round(attNum) : undefined;
        subjects.push({
          code,
          name: cleanName,
          percentage: pctNum.toFixed(2),
          numericPercentage: pctNum,
          attendedLectures: includeLec ? attended : undefined,
          totalLectures: includeLec ? headerTotal : undefined,
          attendedDisplay:
            includeLec && attended !== undefined
              ? headerTotal
                ? `${attended} / ${headerTotal}`
                : `${attended}`
              : undefined,
          isAllotted: true,
          status: getAttendanceStatus(pctNum),
          category: 'Common',
        });
      }
      c += 2;
      continue;
    }

    // Single percentage column for this subject
    const pctNum = parseNumericPct(r[c]);
    if (pctNum !== null) {
      const cleanName = h.replace(/\[.*?\]/g, '').replace(/%/g, '').trim();
      const code = cleanName.split(/\s+/).length === 1
        ? cleanName.toUpperCase()
        : cleanName
            .split(/\s+/)
            .map((w) => w[0])
            .join('')
            .toUpperCase()
            .slice(0, 6);
      subjects.push({
        code,
        name: cleanName,
        percentage: pctNum.toFixed(2),
        numericPercentage: pctNum,
        isAllotted: true,
        status: getAttendanceStatus(pctNum),
        category: 'Common',
      });
    }
    c++;
  }

  const computedAvg =
    subjects.length > 0
      ? subjects.reduce((acc, s) => acc + s.numericPercentage, 0) / subjects.length
      : 0;
  const finalAvg = rawTotalPct !== null ? rawTotalPct : computedAvg;

  const totalAtt =
    mode === 'subject_lecture_total'
      ? subjects.reduce((sum, s) => sum + (s.attendedLectures || 0), 0)
      : 0;
  const totalDel =
    mode === 'subject_lecture_total'
      ? subjects.reduce((sum, s) => sum + (s.totalLectures || 0), 0)
      : 0;

  return {
    srn,
    usn,
    name,
    semester,
    subjects,
    totalAverage: finalAvg.toFixed(2),
    numericAverage: finalAvg,
    totalAttendedLectures: totalAtt > 0 ? totalAtt : undefined,
    totalDeliveredLectures: totalDel > 0 ? totalDel : undefined,
    status: getAttendanceStatus(finalAvg),
    schemeMode: mode,
  };
}

function parseAttendanceRow(
  r: string[],
  semester: number,
  headerRow: string[] | undefined,
  mode: AttendanceSheetMode
): StudentAttendanceRecord | null {
  if (mode === 'total_only' || semester !== 3) {
    return parseGenericAttendanceRow(r, semester, headerRow, mode);
  }

  const isLegacyPaired24 = r.length >= 20 || (headerRow && headerRow.length >= 20);
  if (isLegacyPaired24) {
    return parsePairedSubjectLayout(
      r,
      semester,
      headerRow,
      mode === 'subject_lecture_total',
      mode
    );
  }

  // Fallback: TL (14-column Subject-wise + Total layout: Col 3..12 subjects, Col 13 Average)
  if (r.length >= 14) {
    const srn = (r[0] || '').trim();
    const usn = (r[1] || '').trim();
    const name = (r[2] || '').trim();
    if (!usn || !name || usn.toLowerCase().includes('usn')) return null;

    const cleanUsn = usn.toUpperCase();
    const mdmAlloc = STUDENT_MDM_ALLOCATIONS[cleanUsn];
    const oeAlloc = STUDENT_OE_ALLOCATIONS[cleanUsn];
    const subjects: SubjectAttendance[] = [];

    const commonDefs = [
      { code: 'CAO', name: 'Computer Architecture and Organization', col: 3 },
      { code: 'DSA', name: 'Data Structures & Algorithms', col: 4 },
      { code: 'DSAL', name: 'Data Structures & Algorithms Lab', col: 5 },
      { code: 'ED', name: 'Entrepreneurship Development', col: 6 },
      { code: 'DMGT', name: 'Discrete Mathematics & Graph Theory', col: 7 },
      { code: 'ES', name: 'Environmental Studies', col: 8 },
      { code: 'FCC', name: 'Fundamentals of Cloud Computing Lab', col: 9 },
    ];

    for (const def of commonDefs) {
      const clean = (r[def.col] || '').trim().replace('%', '');
      const num = parseFloat(clean);
      const isValid = !isNaN(num);
      const numPct = isValid ? num : 0;
      subjects.push({
        code: def.code,
        name: def.name,
        percentage: isValid ? num.toFixed(2) : clean || '-',
        numericPercentage: numPct,
        isAllotted: true,
        status: getAttendanceStatus(numPct),
        category: 'Common',
      });
    }

    const pushElective = (rawVal: string | undefined, code: string, nameLabel: string, cat: 'MDM' | 'OE') => {
      const clean = rawVal ? rawVal.trim().replace('%', '') : '';
      if (clean && clean !== '-' && !clean.includes('#')) {
        const num = parseFloat(clean);
        const isValid = !isNaN(num);
        const numPct = isValid ? num : 0;
        subjects.push({
          code,
          name: nameLabel,
          percentage: isValid ? num.toFixed(2) : clean,
          numericPercentage: numPct,
          isAllotted: true,
          status: getAttendanceStatus(numPct),
          category: cat,
        });
      }
    };

    pushElective(r[10], mdmAlloc ? mdmAlloc.code : 'MDM', mdmAlloc ? mdmAlloc.name : 'MDM Theory', 'MDM');
    pushElective(r[11], mdmAlloc?.labCode || 'MDML', mdmAlloc?.labName || 'MDM Lab', 'MDM');
    pushElective(r[12], oeAlloc ? oeAlloc.code : 'OE', oeAlloc ? oeAlloc.name : 'Open Elective (OE)', 'OE');

    const numAvg = parseNumericPct(r[13]);
    const finalAvg =
      numAvg !== null
        ? numAvg
        : subjects.length > 0
        ? subjects.reduce((acc, s) => acc + s.numericPercentage, 0) / subjects.length
        : 0;

    return {
      srn,
      usn,
      name,
      semester,
      subjects,
      totalAverage: finalAvg.toFixed(2),
      numericAverage: finalAvg,
      status: getAttendanceStatus(finalAvg),
      schemeMode: mode,
    };
  }

  return parseGenericAttendanceRow(r, semester, headerRow, mode);
}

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
    if (attendanceCache.has(cacheKey)) return true;
    try {
      const stored =
        typeof sessionStorage !== 'undefined'
          ? sessionStorage.getItem(`student_portal_attendance_${cacheKey}`)
          : null;
      return Boolean(stored && JSON.parse(stored)?.length > 0);
    } catch {
      return false;
    }
  },

  getCachedStudentAttendance(usn: string, semester: number = 3): StudentAttendanceRecord | null {
    const { mode, spreadsheetId, sheetName } = this._resolveTargetSource(semester);
    if (!spreadsheetId) return null;
    const cacheKey = buildCacheKey(mode, spreadsheetId, sheetName, semester);

    if (!attendanceCache.has(cacheKey)) {
      try {
        const stored =
          typeof sessionStorage !== 'undefined'
            ? sessionStorage.getItem(`student_portal_attendance_${cacheKey}`)
            : null;
        if (stored) {
          const parsed: StudentAttendanceRecord[] = JSON.parse(stored);
          if (parsed && parsed.length > 0) {
            attendanceCache.set(cacheKey, parsed);
          }
        }
      } catch {}
    }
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
    const sessionKey = `student_portal_attendance_${cacheKey}`;

    if (!forceRefresh) {
      if (attendanceCache.has(cacheKey)) {
        return { success: true, data: attendanceCache.get(cacheKey)! };
      }

      try {
        const stored = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(sessionKey) : null;
        if (stored) {
          const parsedStored: StudentAttendanceRecord[] = JSON.parse(stored);
          if (parsedStored && parsedStored.length > 0) {
            attendanceCache.set(cacheKey, parsedStored);
            return { success: true, data: parsedStored };
          }
        }
      } catch {}

      const existing = inFlightAttendance.get(cacheKey);
      if (existing) {
        return existing;
      }
    }

    const fetchPromise = this._fetchSemesterAttendanceNetwork(
      semester,
      mode,
      spreadsheetId,
      sheetName,
      cacheKey,
      sessionKey
    ).finally(() => {
      inFlightAttendance.delete(cacheKey);
    });
    inFlightAttendance.set(cacheKey, fetchPromise);
    return fetchPromise;
  },

  async _fetchSemesterAttendanceNetwork(
    semester: number,
    mode: AttendanceSheetMode,
    spreadsheetId: string,
    sheetName: string,
    cacheKey: string,
    sessionKey: string
  ): Promise<{
    success: boolean;
    data?: StudentAttendanceRecord[];
    isUnavailable?: boolean;
    error?: string;
  }> {
    const encodedTab = encodeURIComponent(sheetName || 'TLN');
    const isDev = import.meta.env.DEV;
    const endpoints = isDev
      ? [
          `/api/sheets-proxy/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&sheet=${encodedTab}&_cb=${Date.now()}`,
          `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&sheet=${encodedTab}&_cb=${Date.now()}`,
        ]
      : [
          `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&sheet=${encodedTab}&_cb=${Date.now()}`,
          `/.netlify/functions/marks?spreadsheetId=${encodeURIComponent(spreadsheetId)}&sheet=${encodedTab}`,
        ];

    let csvText: string | null = null;
    let lastError = '';

    for (const url of endpoints) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (res.ok) {
          const text = await res.text();
          if (text && text.length > 20 && !text.includes('<!DOCTYPE html>')) {
            csvText = text;
            break;
          }
        }
      } catch (err: any) {
        lastError = err?.message || 'Network request failed';
      }
    }

    if (!csvText) {
      return {
        success: false,
        error: `Unable to fetch Semester ${semester} Attendance Sheet. ${lastError}`.trim(),
      };
    }

    try {
      const rows = parseCSV(csvText);
      const records: StudentAttendanceRecord[] = [];
      const headerRow = rows[0];

      for (let i = 1; i < rows.length; i++) {
        const item = parseAttendanceRow(rows[i], semester, headerRow, mode);
        if (item) {
          records.push(item);
        }
      }

      if (records.length === 0) {
        return {
          success: false,
          error: `No valid student records found in Semester ${semester} Attendance Sheet.`,
        };
      }

      attendanceCache.set(cacheKey, records);
      try {
        sessionStorage.setItem(sessionKey, JSON.stringify(records));
      } catch {}
      return { success: true, data: records };
    } catch (parseErr: any) {
      return {
        success: false,
        error: `Failed to parse Attendance Sheet: ${parseErr?.message || 'Invalid format'}`,
      };
    }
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
