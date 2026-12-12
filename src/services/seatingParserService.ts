import { Student } from '../types/auth';
import { ParsedTheoryRoomGroup, SeatingEntry, SeatingMode } from '../types/seating';
import { normalizeDateString } from './examDates';

export const stripFloorAndShiftWords = (txt: string): string =>
  String(txt || '')
    .replace(/\b(ground|first|second|third|fourth|fifth|basement|floor|shift|1st|2nd|3rd|4th|gf|ff|sf|tf)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

export interface ParsedUsnInfo {
  raw: string;
  branch: string;
  year: number;
  isLateral: boolean;
  prefix: string;
  num: number;
  padWidth: number;
}

export const parseUsnParts = (usn: string): ParsedUsnInfo | null => {
  const clean = String(usn || '').trim().toUpperCase();
  if (!clean) return null;

  // Matches institutional USNs: CS25131, CS26D002, ME25TCS001, EE23TET001, CD26104, etc.
  const m = clean.match(/^([A-Z]{2,4})(\d{2})(D|T[A-Z]{2})?(\d+)$/);
  if (!m) return null;

  const branch = m[1];
  const year = parseInt(m[2], 10);
  const tag = m[3] || '';
  const numStr = m[4];
  return {
    raw: clean,
    branch,
    year,
    isLateral: tag === 'D',
    prefix: `${branch}${m[2]}${tag}`,
    num: parseInt(numStr, 10),
    padWidth: numStr.length,
  };
};

const getUsnOrderTuple = (info: ParsedUsnInfo, baseCohortYear?: number): number => {
  // Lateral-entry (e.g. CS26Dxxx) joins cohort year (year - 1 = 25) and follows regular roll numbers
  const cohort = info.isLateral && baseCohortYear !== undefined && info.year === baseCohortYear + 1
    ? baseCohortYear
    : info.year;
  const latRank = info.isLateral ? 1 : 0;
  return cohort * 10_000_000 + latRank * 100_000 + info.num;
};

export const compareUsns = (a: string, b: string): number => {
  const cleanA = String(a || '').trim().toUpperCase();
  const cleanB = String(b || '').trim().toUpperCase();
  if (cleanA === cleanB) return 0;

  const pa = parseUsnParts(cleanA);
  const pb = parseUsnParts(cleanB);
  if (pa && pb) {
    if (pa.branch !== pb.branch) return pa.branch.localeCompare(pb.branch);
    const cohortA = pa.year - (pa.isLateral ? 1 : 0);
    const cohortB = pb.year - (pb.isLateral ? 1 : 0);
    if (cohortA !== cohortB) return cohortA - cohortB;
    const latA = pa.isLateral ? 1 : 0;
    const latB = pb.isLateral ? 1 : 0;
    if (latA !== latB) return latA - latB;
    return pa.num - pb.num;
  }

  return cleanA.localeCompare(cleanB, undefined, { numeric: true, sensitivity: 'base' });
};

export const isUsnInRange = (targetUsn: string, fromUsn: string, toUsn: string): boolean => {
  const targetClean = targetUsn.trim().toUpperCase();
  const fromClean = fromUsn.trim().toUpperCase();
  const toClean = toUsn.trim().toUpperCase();

  if (!fromClean) return false;
  if (!toClean || /^-+$/.test(toClean) || toClean === 'NA') {
    return targetClean === fromClean;
  }

  if (targetClean === fromClean || targetClean === toClean) return true;

  const t = parseUsnParts(targetClean);
  const f = parseUsnParts(fromClean);
  const to = parseUsnParts(toClean);
  if (!t || !f || !to) {
    return targetClean >= fromClean && targetClean <= toClean;
  }

  // Same department range (e.g. CS25111..CS25146 or CS25139..CS26D031 or CS26D008..CS26D030)
  if (f.branch === to.branch && t.branch === f.branch) {
    const baseYear = Math.min(f.year, to.year);
    const tVal = getUsnOrderTuple(t, baseYear);
    const fVal = getUsnOrderTuple(f, baseYear);
    const toVal = getUsnOrderTuple(to, baseYear);
    if (fVal <= toVal) {
      return tVal >= fVal && tVal <= toVal;
    }
  }

  return false;
};

export const isMdmOrOeCourse = (course: string): boolean => {
  const c = String(course || '').trim().toLowerCase();
  if (!c) return false;
  return /\b(mdm|oe|n-mdm|n-oec|n-pec|wfbfd|defm|dcd|est|edp|sps|mdmba|mdmef|mdmit|mdmwd|oecme|oecet|oeccd|oecee|peccs|pecee|pecet|pecme|peccd|peccm)\b|business economics|business analytics|digital electronics|web fundamentals|energy systems|digital circuit|ethics\s*(?:&|and)\s*data\s*priv|solar photovoltaic/i.test(
    c
  );
};

export type CourseElectiveKind = 'MDM' | 'OE' | 'CORE';

export const classifyCourseElectiveType = (course: string): CourseElectiveKind => {
  const c = String(course || '').trim().toLowerCase();
  if (!c) return 'CORE';

  if (
    /n-mdm|\bmdm\b|mdmba|mdmef|mdmit|mdmwd|\b(wfbfd|defm|iba)\b|business economics|business analytics|web fundamentals|digital electronics\s*(?:&|and)\s*fundamental/i.test(
      c
    )
  ) {
    return 'MDM';
  }

  if (
    /n-oec|\boe\b|open\s+elective|oecme|oecet|oeccd|oecee|\b(dcd|est|edp|sps)\b|energy systems|digital circuit|ethics\s*(?:&|and)\s*data\s*priv|solar photovoltaic/i.test(
      c
    )
  ) {
    return 'OE';
  }

  return 'CORE';
};

const STOP_WORDS = new Set([
  'and',
  'of',
  'to',
  'in',
  'for',
  'the',
  'with',
  'a',
  'an',
  'on',
  'mdm',
  'oe',
]);

const normalizeElectiveWord = (w: string): string => {
  const clean = w.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (clean === 'privarcy') return 'privacy';
  return clean;
};

interface SubjectSignature {
  courseCodes: string[];
  shortCodes: string[];
  words: string[];
  acronym: string;
  normalizedTitle: string;
}

const extractSubjectSignature = (rawSubject: string): SubjectSignature => {
  const text = String(rawSubject || '').trim();
  const upper = text.toUpperCase();

  // Extract formal course codes like N-MDMEF301T, N-OECET301T, etc.
  const courseCodes = Array.from(new Set(upper.match(/N-[A-Z0-9]{4,}/g) || []));

  // Extract short bracketed tags like [BE], [WFBFD], [IBA], [DEFM], [EST], [DCD], [EDP], [SPS]
  // as well as uppercase acronyms in titles like "WFBFD" or "DEFM"
  const shortCodesSet = new Set<string>();
  const bracketMatches = upper.match(/[\[(]([A-Z]{2,8})[\])]/g) || [];
  for (const bm of bracketMatches) {
    const tag = bm.slice(1, -1).trim();
    if (tag && tag !== 'MDM' && tag !== 'OE') shortCodesSet.add(tag);
  }
  const capsWords = text.match(/\b[A-Z]{2,8}\b/g) || [];
  for (const cw of capsWords) {
    if (!['MDM', 'OE', 'NA', 'CSE', 'III', 'VII'].includes(cw)) {
      shortCodesSet.add(cw);
    }
  }

  // Strip bracketed codes to get clean human-readable title words
  const stripped = text
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/&/g, ' ');
  const words = stripped
    .split(/[\s,.\-:/]+/)
    .map(normalizeElectiveWord)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));

  const acronym = words.map((w) => w[0].toUpperCase()).join('');
  if (acronym.length >= 2 && acronym.length <= 8) {
    shortCodesSet.add(acronym);
  }

  return {
    courseCodes,
    shortCodes: Array.from(shortCodesSet),
    words: Array.from(new Set(words)),
    acronym,
    normalizedTitle: words.join(' '),
  };
};

export const doesElectiveSubjectMatch = (pdfCourse: string, studentElective: string): boolean => {
  if (!pdfCourse || !studentElective) return false;
  const a = extractSubjectSignature(pdfCourse);
  const b = extractSubjectSignature(studentElective);

  // 1. Exact course code match (e.g. N-MDMEF301T === N-MDMEF301T)
  if (a.courseCodes.length > 0 && b.courseCodes.length > 0) {
    if (a.courseCodes.some((code) => b.courseCodes.includes(code))) return true;
    // Different explicit N-... course codes on both sides -> definite mismatch
    return false;
  }

  // 2. Exact short acronym match (e.g. WFBFD, DEFM, IBA, BE, EST, DCD, EDP, SPS)
  if (a.shortCodes.some((sc) => b.shortCodes.includes(sc))) {
    return true;
  }

  // 3. Phrase or content-word overlap (handles minor spelling differences like Privarcy/Privacy)
  if (a.normalizedTitle && b.normalizedTitle) {
    if (a.normalizedTitle.includes(b.normalizedTitle) || b.normalizedTitle.includes(a.normalizedTitle)) {
      return true;
    }
  }
  const sharedWords = a.words.filter((w) => b.words.includes(w));
  if (sharedWords.length >= 2) return true;
  if (sharedWords.length === 1 && (a.words.length === 1 || b.words.length === 1)) return true;

  return false;
};

export const doesStudentMatchCourseElective = (
  usn: string,
  course: string,
  rosterMap: Map<string, Student>,
  hasMdmData: boolean,
  hasOeData: boolean
): boolean => {
  const kind = classifyCourseElectiveType(course);
  if (kind === 'CORE') return true;

  const student = rosterMap.get(usn.trim().toUpperCase());
  if (kind === 'MDM') {
    if (!hasMdmData) return true;
    if (!student || student.mdm === undefined) return false;
    return student.mdm ? doesElectiveSubjectMatch(course, student.mdm) : false;
  }

  if (kind === 'OE') {
    if (!hasOeData) return true;
    if (!student || student.oe === undefined) return false;
    return student.oe ? doesElectiveSubjectMatch(course, student.oe) : false;
  }

  return true;
};

export const expandUsnRangeForRoom = (
  fromUsn: string,
  toUsn: string,
  expectedTotal: number,
  knownClassRoster: Map<string, Student>
): string[] => {
  const fClean = fromUsn.trim().toUpperCase();
  const tClean = toUsn.trim().toUpperCase();

  if (!fClean) return [];
  if (!tClean || /^-+$/.test(tClean) || tClean === 'NA') {
    return [fClean];
  }

  const f = parseUsnParts(fClean);
  const t = parseUsnParts(tClean);
  if (!f || !t || f.branch !== t.branch) {
    return [fClean, tClean].filter((u, idx, arr) => arr.indexOf(u) === idx);
  }

  // Known roster USNs inside this exact range sorted naturally
  const knownInRange = Array.from(knownClassRoster.keys())
    .filter((u) => isUsnInRange(u, fClean, tClean))
    .sort((a, b) => {
      const pa = parseUsnParts(a);
      const pb = parseUsnParts(b);
      if (!pa || !pb) return a.localeCompare(b);
      return getUsnOrderTuple(pa, f.year) - getUsnOrderTuple(pb, f.year);
    });

  // Same prefix sequential range (e.g. CS25111..CS25146 or ET25036..ET25070 or CD26104..CD26125)
  if (f.prefix === t.prefix && t.num >= f.num && t.num - f.num <= 160) {
    const seq: string[] = [];
    for (let n = f.num; n <= t.num; n++) {
      seq.push(`${f.prefix}${String(n).padStart(f.padWidth, '0')}`);
    }

    // If sequential span has dropped/non-existent IDs (like B-004 CS25156..CS25192 -> 35 out of 37),
    // prune IDs that lie inside the known portal class span (e.g. min..max of knownClassRoster) when those IDs aren't active.
    if (expectedTotal > 0 && seq.length > expectedTotal && knownInRange.length > 0) {
      const knownSet = new Set(knownInRange);
      const knownRegularNums = knownInRange
        .map((u) => parseUsnParts(u))
        .filter((p): p is ParsedUsnInfo => Boolean(p && !p.isLateral && p.prefix === f.prefix))
        .map((p) => p.num);

      if (knownRegularNums.length > 0) {
        const minKnown = Math.min(...knownRegularNums);
        const maxKnown = Math.max(...knownRegularNums);
        const pruned = seq.filter((u) => {
          const p = parseUsnParts(u);
          if (!p) return true;
          if (p.num >= minKnown && p.num <= maxKnown) {
            return knownSet.has(u);
          }
          return true;
        });
        if (pruned.length >= expectedTotal - 2) {
          return pruned.slice(0, expectedTotal || pruned.length);
        }
      }
    }

    if (expectedTotal > 0 && seq.length > expectedTotal) {
      return seq.slice(0, expectedTotal);
    }
    return seq;
  }

  // Mixed regular + lateral range (e.g. ET25036..ET26D008 or CS25139..CS26D031)
  const combined: string[] = [];
  if (!f.isLateral && t.isLateral && f.branch === t.branch) {
    // Generate regular IDs up to max regular estimate + lateral IDs 001..t.num
    const maxLat = Math.min(40, t.num);
    const regularNeeded = Math.max(0, (expectedTotal || 35) - maxLat);
    if (knownInRange.length > 0 && Math.abs(knownInRange.length - (expectedTotal || knownInRange.length)) <= 3) {
      return knownInRange;
    }
    for (let i = 0; i < regularNeeded; i++) {
      combined.push(`${f.prefix}${String(f.num + i).padStart(f.padWidth, '0')}`);
    }
    const latPrefix = `${t.branch}${String(t.year).padStart(2, '0')}D`;
    for (let j = 1; j <= maxLat; j++) {
      combined.push(`${latPrefix}${String(j).padStart(t.padWidth, '0')}`);
    }
    return expectedTotal > 0 ? combined.slice(0, expectedTotal) : combined;
  }

  return knownInRange.length > 0 ? knownInRange : [fClean, tClean];
};

const extractDateFromHeader = (text: string): string => {
  const m = text.match(/date(?:\s*of\s*exam)?\s*[:\-–]+\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})/i);
  if (m && m[1]) {
    return normalizeDateString(m[1]).isoDate;
  }
  const fallback = text.match(/(\d{1,2}\.\d{1,2}\.20\d{2})/);
  if (fallback && fallback[1]) {
    return normalizeDateString(fallback[1]).isoDate;
  }
  return new Date().toISOString().slice(0, 10);
};

const extractExamTitleFromHeader = (lines: string[]): string => {
  for (const line of lines.slice(0, 14)) {
    if (
      /(end\s+semester|mid\s+semester|cae|unit\s+test|examination|practical)/i.test(line) &&
      !/controller\s+of\s+examination/i.test(line)
    ) {
      return line.replace(/\s+/g, ' ').trim();
    }
  }
  return 'Semester Examination';
};

export interface ParsedTheoryPdfResult {
  examDate: string;
  examTitle: string;
  roomGroups: ParsedTheoryRoomGroup[];
}

interface PdfHorizDivider {
  x1: number;
  x2: number;
  y: number;
}

const USN_TOKEN_RE = /^[A-Z]{2,4}\d{2}(?:D|T[A-Z]{2})?\d+$/;

const mulPdfMatrix = (m1: number[], m2: number[]): number[] => [
  m1[0] * m2[0] + m1[2] * m2[1],
  m1[1] * m2[0] + m1[3] * m2[1],
  m1[0] * m2[2] + m1[2] * m2[3],
  m1[1] * m2[2] + m1[3] * m2[3],
  m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
  m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
];

const applyPdfMatrix = (m: number[], x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
];

const extractPdfHorizontalDividers = (
  opList: { fnArray: number[]; argsArray: any[] },
  ops: { save: number; restore: number; transform: number; constructPath: number; rectangle: number }
): PdfHorizDivider[] => {
  const raw: PdfHorizDivider[] = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack: number[][] = [];

  const pushHoriz = (px1: number, py1: number, px2: number, py2: number) => {
    if (Math.abs(py1 - py2) <= 1.5 && Math.abs(px2 - px1) >= 8) {
      raw.push({
        x1: Math.min(px1, px2),
        x2: Math.max(px1, px2),
        y: (py1 + py2) / 2,
      });
    }
  };

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];

    if (fn === ops.save) {
      stack.push([...ctm]);
    } else if (fn === ops.restore) {
      ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
    } else if (fn === ops.transform && Array.isArray(args) && args.length >= 6) {
      ctm = mulPdfMatrix(ctm, args);
    } else if (fn === ops.rectangle && Array.isArray(args) && args.length >= 4) {
      const [rx, ry, rw, rh] = args;
      const [px1, py1] = applyPdfMatrix(ctm, rx, ry);
      const [px2, py2] = applyPdfMatrix(ctm, rx + rw, ry + rh);
      if (Math.abs(py2 - py1) <= 3.0 && Math.abs(px2 - px1) >= 8) {
        raw.push({
          x1: Math.min(px1, px2),
          x2: Math.max(px1, px2),
          y: (py1 + py2) / 2,
        });
      }
    } else if (fn === ops.constructPath && Array.isArray(args?.[1])) {
      for (const buf of args[1]) {
        if (!buf || typeof buf.length !== 'number') continue;
        let cx = 0;
        let cy = 0;
        let sx = 0;
        let sy = 0;
        let k = 0;
        while (k < buf.length) {
          const drawOp = buf[k++];
          if (drawOp === 0) {
            sx = cx = buf[k++];
            sy = cy = buf[k++];
          } else if (drawOp === 1) {
            const nx = buf[k++];
            const ny = buf[k++];
            const [px1, py1] = applyPdfMatrix(ctm, cx, cy);
            const [px2, py2] = applyPdfMatrix(ctm, nx, ny);
            pushHoriz(px1, py1, px2, py2);
            cx = nx;
            cy = ny;
          } else if (drawOp === 2) {
            k += 4;
            cx = buf[k++];
            cy = buf[k++];
          } else if (drawOp === 3) {
            k += 2;
            cx = buf[k++];
            cy = buf[k++];
          } else if (drawOp === 4) {
            const [px1, py1] = applyPdfMatrix(ctm, cx, cy);
            const [px2, py2] = applyPdfMatrix(ctm, sx, sy);
            pushHoriz(px1, py1, px2, py2);
            cx = sx;
            cy = sy;
          } else {
            break;
          }
        }
      }
    }
  }

  // Deduplicate coinciding border edges (e.g. top+bottom of 0.5pt border rect)
  raw.sort((a, b) => b.y - a.y || a.x1 - b.x1);
  const deduped: PdfHorizDivider[] = [];
  for (const d of raw) {
    const prev = deduped[deduped.length - 1];
    if (
      prev &&
      Math.abs(prev.y - d.y) <= 0.8 &&
      Math.abs(prev.x1 - d.x1) <= 2 &&
      Math.abs(prev.x2 - d.x2) <= 2
    ) {
      continue;
    }
    deduped.push(d);
  }
  return deduped;
};

const getCellBoundsAtY = (
  dividers: PdfHorizDivider[],
  probeX: number,
  rowY: number,
  tableTopY: number,
  tableBottomY: number
): { yBottom: number; yTop: number; hasTop: boolean; hasBottom: boolean } => {
  const refY = rowY + 1.5;
  let yTop = tableTopY;
  let yBottom = tableBottomY;
  let hasTop = false;
  let hasBottom = false;

  for (const d of dividers) {
    if (probeX < d.x1 - 2 || probeX > d.x2 + 2) continue;
    if (d.y > tableTopY + 4 || d.y < tableBottomY - 4) continue;
    if (d.y > refY && d.y <= yTop) {
      yTop = d.y;
      hasTop = true;
    } else if (d.y <= refY && d.y >= yBottom) {
      yBottom = d.y;
      hasBottom = true;
    }
  }

  return { yBottom, yTop, hasTop, hasBottom };
};

const isProgCompatibleWithUsn = (progText: string, courseText: string, usn: string): boolean => {
  const u = parseUsnParts(usn);
  if (!u) return true;
  const b = u.branch;
  const p = progText.trim().toUpperCase();
  const c = courseText.toUpperCase();

  // CSE USN should never silently inherit another department's programme or departmental PEC course
  if (b === 'CS') {
    if (p && !/\bCSE\b/.test(p)) return false;
    if (/\(N-PEC(ET|EE|ME|CD|CM|IT)\d+/i.test(c)) return false;
  } else if (b === 'ET') {
    if (p && !/\bETC?\b/.test(p)) return false;
    if (/\(N-PEC(CS|EE|ME|CD|CM|IT)\d+/i.test(c)) return false;
  }
  return true;
};

export async function parseSeatingPdf(
  file: File,
  classRoster: Student[],
  customFilterUsns?: string[]
): Promise<ParsedTheoryPdfResult> {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const rosterMap = new Map<string, Student>();
  classRoster.forEach((s) => {
    if (s.usn) rosterMap.set(s.usn.trim().toUpperCase(), s);
  });
  const allowedUsns = (customFilterUsns && customFilterUsns.length > 0
    ? customFilterUsns.map((u) => u.trim().toUpperCase())
    : Array.from(rosterMap.keys())
  ).filter(Boolean);

  const arrayBuffer = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: arrayBuffer }).promise;

  interface TextCell {
    x: number;
    y: number;
    str: string;
  }

  let headerTextAll = '';
  const allHeaderLines: string[] = [];

  type RawTableRow = {
    roomNo: string;
    programme: string;
    semesterText: string;
    course: string;
    fromUsn: string;
    toUsn: string;
    total: number;
    roomCapacity: number;
  };

  const rawRows: RawTableRow[] = [];

  // Shared column anchors learned from first header row found
  let colAnchors: {
    roomX: number;
    floorX: number;
    progX: number;
    semX: number;
    courseX: number;
    fromX: number;
    toX: number;
    totalX: number;
    capX: number;
  } | null = null;

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    let horizDividers: PdfHorizDivider[] = [];
    try {
      const opList = await page.getOperatorList();
      const opsConst = (pdfjs as any).OPS || {};
      horizDividers = extractPdfHorizontalDividers(opList as any, {
        save: opsConst.save ?? 10,
        restore: opsConst.restore ?? 11,
        transform: opsConst.transform ?? 12,
        constructPath: opsConst.constructPath ?? 91,
        rectangle: opsConst.rectangle ?? 19,
      });
    } catch {
      horizDividers = [];
    }
    const items: TextCell[] = [];

    for (const raw of tc.items as any[]) {
      const s = String(raw.str || '').trim();
      if (!s) continue;
      const x = Number(raw.transform?.[4] ?? 0);
      const y = Number(raw.transform?.[5] ?? 0);
      items.push({ x, y, str: s });
    }

    // Group items by horizontal line (tolerance 4.5pt on PDF page)
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: Array<{ y: number; cells: TextCell[] }> = [];
    for (const item of items) {
      const last = lines[lines.length - 1];
      if (last && Math.abs(last.y - item.y) <= 4.5) {
        last.cells.push(item);
      } else {
        lines.push({ y: item.y, cells: [item] });
      }
    }
    lines.forEach((l) => l.cells.sort((a, b) => a.x - b.x));

    if (p === 1) {
      for (const l of lines.slice(0, 16)) {
        const joined = l.cells.map((c) => c.str).join(' ');
        allHeaderLines.push(joined);
        headerTextAll += `${joined}\n`;
      }
    }

    // Detect table header row on page 1 or reuse anchors on subsequent pages
    let tableStartIdx = 0;
    for (let li = 0; li < lines.length; li++) {
      const joined = lines[li].cells.map((c) => c.str).join(' ').toLowerCase();
      if (joined.includes('programme') && (joined.includes('course') || joined.includes('semester'))) {
        tableStartIdx = li + 1;
        // Also peek at immediate next line in case "From | To" sits directly below "Roll No."
        const probeCells = [...lines[li].cells];
        if (lines[li + 1]) {
          const nextLower = lines[li + 1].cells.map((c) => c.str).join(' ').toLowerCase();
          if (nextLower.includes('from') || nextLower.includes('no.')) {
            probeCells.push(...lines[li + 1].cells);
            tableStartIdx = li + 2;
          }
        }
        const findX = (pat: RegExp, fallback: number) => {
          const found = probeCells.find((c) => pat.test(c.str.toLowerCase()));
          return found ? found.x : fallback;
        };
        const roomX = findX(/^room/, 40);
        const floorX = findX(/floor/, 0);
        const progX = findX(/programme/, 95);
        const semX = findX(/semester/, 155);
        const courseX = findX(/course/, 205);
        const fromX = findX(/\bfrom\b/, 335);
        const toX = findX(/\bto\b/, 405);
        const totalX = findX(/\btotal\b/, 470);
        const capX = findX(/capacity/, 510);
        colAnchors = {
          roomX,
          floorX: floorX > roomX && floorX < progX ? floorX : 0,
          progX,
          semX,
          courseX,
          fromX,
          toX,
          totalX,
          capX,
        };
        break;
      }
    }

    if (!colAnchors) continue;

    // Column assignment boundaries (midpoints between adjacent anchors)
    const cutRoomFloor = colAnchors.floorX > 0 ? (colAnchors.roomX + colAnchors.floorX) / 2 : 0;
    const cutRoomProg =
      colAnchors.floorX > 0
        ? (colAnchors.floorX + colAnchors.progX) / 2
        : (colAnchors.roomX + colAnchors.progX) / 2;
    const cutProgSem = (colAnchors.progX + colAnchors.semX) / 2;
    const cutSemCourse = (colAnchors.semX + colAnchors.courseX) / 2;
    const cutCourseFrom = (colAnchors.courseX + colAnchors.fromX) / 2 + 12;
    const cutFromTo = (colAnchors.fromX + colAnchors.toX) / 2;
    const cutToTotal = (colAnchors.toX + colAnchors.totalX) / 2;
    const cutTotalCap = (colAnchors.totalX + colAnchors.capX) / 2;

    const FOOTER_LINE_RE = /total\s*[:=]>|stamp\s*&?\s*signature|officer\s+in-charge|https?:\/\//i;
    const tableTopY =
      tableStartIdx > 0 && lines[tableStartIdx - 1] ? lines[tableStartIdx - 1].y - 1 : 900;

    let firstFooterY = -1;
    const colItems = {
      room: [] as TextCell[],
      prog: [] as TextCell[],
      sem: [] as TextCell[],
      course: [] as TextCell[],
      cap: [] as TextCell[],
    };

    const parseLineBuckets = (cells: TextCell[]) => {
      const b = {
        room: [] as string[],
        prog: [] as string[],
        sem: [] as string[],
        course: [] as string[],
        from: [] as string[],
        to: [] as string[],
        total: [] as string[],
        cap: [] as string[],
      };
      for (const c of cells) {
        if (cutRoomFloor > 0 && c.x >= cutRoomFloor && c.x < cutRoomProg) continue;
        if (c.x < cutRoomProg) b.room.push(c.str);
        else if (c.x < cutProgSem) b.prog.push(c.str);
        else if (c.x < cutSemCourse) b.sem.push(c.str);
        else if (c.x < cutCourseFrom) b.course.push(c.str);
        else if (c.x < cutFromTo) b.from.push(c.str);
        else if (c.x < cutToTotal) b.to.push(c.str);
        else if (c.x < cutTotalCap) b.total.push(c.str);
        else b.cap.push(c.str);
      }
      // Rescue a left-shifted From-USN token if it landed in the tail of the Course bucket
      if (b.from.length === 0 && b.course.length > 0) {
        const tail = b.course[b.course.length - 1].trim().toUpperCase();
        if (USN_TOKEN_RE.test(tail)) {
          b.from.push(b.course.pop()!);
        }
      }
      return b;
    };

    const normalizeRoomLabel = (rawRoom: string, prevRoom = ''): string => {
      const cleaned = stripFloorAndShiftWords(rawRoom);
      if (!cleaned) return '';
      if (cleaned.toLowerCase() === 'lab' || /^[A-Z]-?\d{3}$/i.test(cleaned) || /^lab\s+[a-z]-?\d+/i.test(cleaned)) {
        if (prevRoom === 'Lab' && /^[A-Z]-?\d{3}$/i.test(cleaned)) return `Lab ${cleaned}`;
        return cleaned;
      }
      if (/^\d+$/.test(cleaned)) return '';
      const m = cleaned.match(/(?:lab\s+)?[A-Z]{1,3}\s*-?\s*\d{2,4}[A-Z]?/i);
      if (m) return m[0].replace(/\s*-\s*/, '-').replace(/\s+/g, ' ').trim();
      return cleaned.length >= 2 ? cleaned : '';
    };

    for (let li = tableStartIdx; li < lines.length; li++) {
      const lineJoined = lines[li].cells.map((c) => c.str).join(' ');
      if (FOOTER_LINE_RE.test(lineJoined)) {
        if (/stamp\s*&?\s*signature|officer\s+in-charge|https?:\/\//i.test(lineJoined)) {
          firstFooterY = Math.max(firstFooterY, lines[li].y + 1);
          break;
        }
        continue;
      }
      for (const c of lines[li].cells) {
        if (cutRoomFloor > 0 && c.x >= cutRoomFloor && c.x < cutRoomProg) continue;
        if (c.x < cutRoomProg) colItems.room.push(c);
        else if (c.x < cutProgSem) colItems.prog.push(c);
        else if (c.x < cutSemCourse) colItems.sem.push(c);
        else if (c.x < cutCourseFrom) {
          if (!USN_TOKEN_RE.test(c.str.trim().toUpperCase())) colItems.course.push(c);
        } else if (c.x >= cutTotalCap) {
          colItems.cap.push(c);
        }
      }
    }

    const tableBottomY = firstFooterY >= 0 ? firstFooterY : 0;
    const medianX = (arr: TextCell[], fallback: number): number => {
      if (arr.length === 0) return fallback;
      const xs = arr.map((i) => i.x).sort((a, b) => a - b);
      return xs[Math.floor(xs.length / 2)];
    };

    const probeRoomX = medianX(colItems.room, colAnchors.roomX);
    const probeProgX = medianX(colItems.prog, colAnchors.progX);
    const probeSemX = medianX(colItems.sem, colAnchors.semX);
    const probeCourseX = medianX(colItems.course, colAnchors.courseX);
    const probeCapX = medianX(colItems.cap, colAnchors.capX);
    const hasVectorGrid = horizDividers.some(
      (d) => d.y <= tableTopY + 2 && d.y >= tableBottomY && d.x2 - d.x1 >= 100
    );

    const collectCellText = (arr: TextCell[], yBottom: number, yTop: number): string => {
      const inside = arr
        .filter((i) => {
          const cy = i.y + 1.5;
          return cy >= yBottom && cy <= yTop;
        })
        .sort((a, b) => b.y - a.y || a.x - b.x);
      return inside.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();
    };

    let activeRoom = '';
    let activeCap = 0;
    let activeProg = '';
    let activeSem = '';
    let activeCourse = '';

    for (let li = tableStartIdx; li < lines.length; li++) {
      const rowY = lines[li].y;
      if (rowY < tableBottomY) break;
      const cells = lines[li].cells;
      const lineJoined = cells.map((c) => c.str).join(' ');
      if (FOOTER_LINE_RE.test(lineJoined)) {
        continue;
      }

      const buckets = parseLineBuckets(cells);
      const rText = normalizeRoomLabel(buckets.room.join(' '), activeRoom);
      const pText = stripFloorAndShiftWords(buckets.prog.join(' '));
      const sText = buckets.sem.join(' ').trim();
      const cText = buckets.course.join(' ').trim();
      const fText = buckets.from.join(' ').trim().toUpperCase().split(/\s+/)[0] || '';
      const tText = buckets.to.join(' ').trim().toUpperCase().split(/\s+/)[0] || '';
      const totText = buckets.total.join(' ').trim();
      const capText = buckets.cap.join(' ').trim();

      if (rText) {
        activeRoom = rText;
      }
      if (capText && /^\d+$/.test(capText)) {
        activeCap = parseInt(capText, 10);
      }
      if (pText) {
        activeProg = pText;
      }
      if (sText && /^(i|ii|iii|iv|v|vi|vii|viii|\d+)$/i.test(sText)) {
        activeSem = sText;
      }

      // Check if line holds USN data in From/To
      const hasUsn = /^[A-Z]{2,4}\d{2}[A-Z0-9]*$/.test(fText);
      if (hasUsn) {
        let cellRoom = '';
        let cellCap = 0;
        let cellProg = '';
        let cellSem = '';
        let cellCourse = '';

        if (hasVectorGrid) {
          const rBounds = getCellBoundsAtY(horizDividers, probeRoomX, rowY, tableTopY, tableBottomY);
          const cBounds = getCellBoundsAtY(horizDividers, probeCapX, rowY, tableTopY, tableBottomY);
          const pBounds = getCellBoundsAtY(horizDividers, probeProgX, rowY, tableTopY, tableBottomY);
          const sBounds = getCellBoundsAtY(horizDividers, probeSemX, rowY, tableTopY, tableBottomY);
          const crsBounds = getCellBoundsAtY(horizDividers, probeCourseX, rowY, tableTopY, tableBottomY);

          if (rBounds.hasTop || rBounds.hasBottom) {
            cellRoom = normalizeRoomLabel(collectCellText(colItems.room, rBounds.yBottom, rBounds.yTop), activeRoom);
          }
          if (cBounds.hasTop || cBounds.hasBottom) {
            const rawCap = collectCellText(colItems.cap, cBounds.yBottom, cBounds.yTop);
            const capMatch = rawCap.match(/\b(\d{1,3})\b/);
            if (capMatch) cellCap = parseInt(capMatch[1], 10);
          }
          if (pBounds.hasTop || pBounds.hasBottom) {
            cellProg = stripFloorAndShiftWords(collectCellText(colItems.prog, pBounds.yBottom, pBounds.yTop));
          }
          if (sBounds.hasTop || sBounds.hasBottom) {
            const rawSem = collectCellText(colItems.sem, sBounds.yBottom, sBounds.yTop);
            const semMatch = rawSem.match(/\b(viii|vii|vi|iv|iii|ii|i|v|\d+)\b/i);
            if (semMatch) cellSem = semMatch[1];
          }
          if (crsBounds.hasTop || crsBounds.hasBottom) {
            cellCourse = collectCellText(colItems.course, crsBounds.yBottom, crsBounds.yTop);
          }
        }

        // Fallback lookahead for vertically centered metadata in borderless / sparse-border PDFs
        let aheadRoom = '';
        let aheadCap = 0;
        let aheadProg = '';
        let aheadSem = '';
        const aheadCourses: string[] = [];
        if (!cellProg || !cellCourse || !cellRoom) {
          for (let lj = li + 1; lj < Math.min(lines.length, li + 6); lj++) {
            const nextY = lines[lj].y;
            if (nextY < tableBottomY || rowY - nextY > 32) break;
            const nbJoined = lines[lj].cells.map((c) => c.str).join(' ');
            if (FOOTER_LINE_RE.test(nbJoined)) break;
            const nb = parseLineBuckets(lines[lj].cells);
            const nbFrom = nb.from.join(' ').trim().toUpperCase();
            if (/^[A-Z]{2,4}\d{2}[A-Z0-9]*$/.test(nbFrom)) break;
            const nr = normalizeRoomLabel(nb.room.join(' '), aheadRoom || activeRoom);
            if (nr && !aheadRoom) aheadRoom = nr;
            const nCap = nb.cap.join(' ').trim();
            if (/^\d+$/.test(nCap) && !aheadCap) aheadCap = parseInt(nCap, 10);
            const np = stripFloorAndShiftWords(nb.prog.join(' '));
            if (np && !aheadProg) aheadProg = np;
            const ns = nb.sem.join(' ').trim();
            if (/^(i|ii|iii|iv|v|vi|vii|viii|\d+)$/i.test(ns) && !aheadSem) aheadSem = ns;
            const nc = nb.course.join(' ').trim();
            if (nc) aheadCourses.push(nc);
          }
        }

        const resolvedRoom = cellRoom || rText || aheadRoom || activeRoom || 'Room';
        const resolvedCap = cellCap || (/^\d+$/.test(capText) ? parseInt(capText, 10) : 0) || aheadCap || activeCap;

        let resolvedProg = cellProg || pText || aheadProg;
        if (!resolvedProg && activeProg && isProgCompatibleWithUsn(activeProg, '', fText)) {
          resolvedProg = activeProg;
        }

        const resolvedSem = cellSem || sText || aheadSem || activeSem;

        const aheadCourseJoined = aheadCourses.join(' ').trim();
        let resolvedCourse =
          cellCourse ||
          [cText, aheadCourseJoined].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
        if (!resolvedCourse && activeCourse && isProgCompatibleWithUsn(resolvedProg || activeProg, activeCourse, fText)) {
          resolvedCourse = activeCourse;
        }

        if (resolvedRoom) activeRoom = resolvedRoom;
        if (resolvedCap) activeCap = resolvedCap;
        if (resolvedProg) activeProg = resolvedProg;
        if (resolvedSem) activeSem = resolvedSem;
        if (resolvedCourse) activeCourse = resolvedCourse;

        const rowTotal = /^\d+$/.test(totText) ? parseInt(totText, 10) : 1;
        rawRows.push({
          roomNo: resolvedRoom,
          programme: resolvedProg,
          semesterText: resolvedSem,
          course: resolvedCourse,
          fromUsn: fText,
          toUsn: tText && !/^-+$/.test(tText) ? tText : '---',
          total: rowTotal,
          roomCapacity: resolvedCap || rowTotal,
        });
      } else if (!hasVectorGrid && cText && rawRows.length > 0 && !pText && !fText) {
        // Multi-line course title wrapping onto the line below (e.g. "(N-PECEE704T)")
        const prev = rawRows[rawRows.length - 1];
        if (prev.roomNo === activeRoom && !prev.course.includes(cText)) {
          prev.course = `${prev.course} ${cText}`.replace(/\s+/g, ' ').trim();
          activeCourse = prev.course;
        } else {
          activeCourse = cText;
        }
      } else if (cText) {
        activeCourse = cText;
      }
    }
  }

  // Group rawRows by roomNo and pair class groups against partner groups on each bench
  const byRoom = new Map<string, RawTableRow[]>();
  rawRows.forEach((row) => {
    const key = row.roomNo.trim().toUpperCase();
    const list = byRoom.get(key) || [];
    list.push(row);
    byRoom.set(key, list);
  });

  const roomGroups: ParsedTheoryRoomGroup[] = [];
  let gIdx = 0;
  const hasMdmData = classRoster.some((s) => Boolean(s.mdm && s.mdm.trim()));
  const hasOeData = classRoster.some((s) => Boolean(s.oe && s.oe.trim()));

  byRoom.forEach((rowsInRoom) => {
    // Identify rows matching at least one allowed student (and elective when MDM/OE data is available)
    const matchedRows: RawTableRow[] = [];

    for (const r of rowsInRoom) {
      const hasStudent = allowedUsns.some(
        (u) =>
          isUsnInRange(u, r.fromUsn, r.toUsn) &&
          doesStudentMatchCourseElective(u, r.course, rosterMap, hasMdmData, hasOeData)
      );
      if (hasStudent) matchedRows.push(r);
    }

    if (matchedRows.length === 0) return;

    // Match class students falling inside this row's roll range AND elective subject
    for (const mr of matchedRows) {
      const matchedStudents: ParsedTheoryRoomGroup['matchedStudents'] = [];
      const mrOrder = expandUsnRangeForRoom(mr.fromUsn, mr.toUsn, mr.total, rosterMap);

      mrOrder.forEach((u) => {
        if (!allowedUsns.includes(u)) return;
        if (!doesStudentMatchCourseElective(u, mr.course, rosterMap, hasMdmData, hasOeData)) return;
        const st = rosterMap.get(u);
        matchedStudents.push({
          usn: u,
          name: st?.name || u,
          section: 'C',
        });
      });

      allowedUsns.forEach((u) => {
        if (matchedStudents.some((m) => m.usn === u)) return;
        if (!isUsnInRange(u, mr.fromUsn, mr.toUsn)) return;
        if (!doesStudentMatchCourseElective(u, mr.course, rosterMap, hasMdmData, hasOeData)) return;
        const st = rosterMap.get(u);
        matchedStudents.push({
          usn: u,
          name: st?.name || u,
          section: 'C',
        });
      });

      if (matchedStudents.length === 0) continue;

      roomGroups.push({
        id: `grp-${gIdx++}`,
        roomNo: mr.roomNo,
        programme: mr.programme,
        semesterText: mr.semesterText,
        course: mr.course,
        fromUsn: mr.fromUsn,
        toUsn: mr.toUsn,
        total: mr.total,
        roomCapacity: mr.roomCapacity,
        matchedStudents,
      });
    }
  });

  return {
    examDate: extractDateFromHeader(headerTextAll),
    examTitle: extractExamTitleFromHeader(allHeaderLines),
    roomGroups,
  };
}

export interface ParsedPracticalExcelResult {
  examDate: string;
  examTitle: string;
  entries: SeatingEntry[];
  totalRowsInWorkbook: number;
  sheetsRead: string[];
}

export async function parseSeatingExcel(
  file: File,
  semester: number,
  classRoster: Student[],
  filterToClassOnly: boolean = true
): Promise<ParsedPracticalExcelResult> {
  const XLSX = await import('xlsx');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });

  const rosterSet = new Set(classRoster.map((s) => s.usn.trim().toUpperCase()).filter(Boolean));
  const rosterMap = new Map(classRoster.map((s) => [s.usn.trim().toUpperCase(), s]));

  let detectedExamTitle = file.name.replace(/\.(xlsx|xls|csv)$/i, '');
  let detectedExamDate = new Date().toISOString().slice(0, 10);
  const entries: SeatingEntry[] = [];
  let totalRowsInWorkbook = 0;

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
    if (!rows || rows.length === 0) continue;

    let headerRowIdx = -1;
    let roomTitleFromMeta = sheetName;
    let examFromMeta = '';

    for (let r = 0; r < Math.min(20, rows.length); r++) {
      const rowStrs = (rows[r] || []).map((v) => String(v || '').trim());
      const joined = rowStrs.filter(Boolean).join(' ');
      if (!joined) continue;

      const lower = joined.toLowerCase();
      if (lower.includes('usn') && (lower.includes('name') || lower.includes('pc') || lower.includes('seat'))) {
        headerRowIdx = r;
        break;
      }

      if (/seating\s+arrangement\s*\(([^)]+)\)/i.test(joined)) {
        const m = joined.match(/seating\s+arrangement\s*\(([^)]+)\)/i);
        if (m?.[1]) roomTitleFromMeta = m[1].trim();
      }
      if (/practical|examination|exam|dsa|lab/i.test(joined) && !/seating\s+arrangement/i.test(joined)) {
        examFromMeta = joined.replace(/\[A\d+:[A-Z]\d+\]/g, '').trim();
      }
      if (/date\s*[:\-–]+\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})/i.test(joined)) {
        const dm = joined.match(/date\s*[:\-–]+\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})/i);
        if (dm?.[1]) detectedExamDate = normalizeDateString(dm[1]).isoDate;
      }
    }

    if (examFromMeta) detectedExamTitle = examFromMeta;
    if (headerRowIdx === -1) continue;

    const hdr = (rows[headerRowIdx] || []).map((h) =>
      String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '')
    );
    const findCol = (aliases: string[], fb: number) => {
      for (const a of aliases) {
        const idx = hdr.findIndex((h) => h.includes(a));
        if (idx !== -1) return idx;
      }
      return fb;
    };

    const secCol = findCol(['section', 'sec', 'batch'], 1);
    const usnCol = findCol(['usn', 'rollno', 'roll'], 2);
    const nameCol = findCol(['name', 'studentname'], 3);
    const roomCol = findCol(['classroom', 'lab', 'room'], 4);

    for (let r = headerRowIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row) continue;
      const usn = String(row[usnCol] || '').trim().toUpperCase();
      if (!usn || !/[A-Z]{2,4}\d/.test(usn)) continue;
      totalRowsInWorkbook++;

      const roomRaw = stripFloorAndShiftWords(String(row[roomCol] || roomTitleFromMeta || sheetName)) || sheetName;
      const nameRaw = String(row[nameCol] || rosterMap.get(usn)?.name || '').trim();
      const secRaw = String(row[secCol] || 'C').trim();

      if (filterToClassOnly && rosterSet.size > 0 && !rosterSet.has(usn)) {
        continue;
      }

      const subjectLabel = examFromMeta || detectedExamTitle;
      const hasMdmData = classRoster.some((s) => Boolean(s.mdm && s.mdm.trim()));
      const hasOeData = classRoster.some((s) => Boolean(s.oe && s.oe.trim()));
      if (
        filterToClassOnly &&
        !doesStudentMatchCourseElective(usn, subjectLabel, rosterMap, hasMdmData, hasOeData)
      ) {
        continue;
      }

      entries.push({
        id: `seat-s${semester}-p-${sheetName}-${usn}-${r}`,
        semester,
        examDate: detectedExamDate,
        examTitle: detectedExamTitle,
        mode: 'PRACTICAL' as SeatingMode,
        roomNo: roomRaw,
        usn,
        studentName: nameRaw,
        section: secRaw,
        subject: examFromMeta || detectedExamTitle,
      });
    }
  }

  return {
    examDate: detectedExamDate,
    examTitle: detectedExamTitle,
    entries,
    totalRowsInWorkbook,
    sheetsRead: wb.SheetNames,
  };
}

export function materializeTheoryRoomGroups(
  groups: ParsedTheoryRoomGroup[],
  semester: number,
  examDate: string,
  examTitle: string
): SeatingEntry[] {
  const entries: SeatingEntry[] = [];
  for (const g of groups) {
    for (const st of g.matchedStudents) {
      entries.push({
        id: `seat-s${semester}-${examDate}-${g.roomNo}-${st.usn}`.replace(/\s+/g, '_'),
        semester,
        examDate,
        examTitle,
        mode: 'THEORY',
        roomNo: g.roomNo,
        usn: st.usn,
        studentName: st.name,
        section: st.section,
        subject: g.course,
      });
    }
  }
  return entries.sort((a, b) => compareUsns(a.usn, b.usn));
}
