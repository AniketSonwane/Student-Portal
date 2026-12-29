import { parseProfileCSV, parseElectivesCSV } from '../../src/services/profileParser';
import { parseAttendance } from '../../src/services/attendanceParser';
import { parseMasterSheetCSV, parseSemDetailsCSV, parseNptelCSV } from '../../src/services/sheetParser';
import { requireAccess, matchStudent, scope } from './access';
import type { Student } from '../../src/types/auth';

export const env = (name:string) => process.env[name] || process.env['VITE_' + name] || '';
export const sheet = (name:string) => env('GOOGLE_SHEETS_' + name + '_ID');
export async function bridge(op:string, data:unknown, target = 'GOOGLE_SHEETS_ADMIN_API_URL') {
  const secret = process.env.PORTAL_SCRIPT_SECRET;
  const url = env(target) || env('GOOGLE_SHEETS_ADMIN_API_URL');
  if (!secret || secret.length < 32) {
    console.error('PORTAL_SCRIPT_SECRET is missing or too short in Functions environment');
    throw new Error();
  }
  if (!url.startsWith('https://script.google.com/')) {
    console.error('Apps Script deployment URL is missing or invalid in Functions environment');
    throw new Error();
  }
  const response = await fetch(url, {method:'POST', body:JSON.stringify({secret,op,data}),
    headers:{'Content-Type':'text/plain'},signal:AbortSignal.timeout(20000)});
  if (!response.ok) {
    console.error('Apps Script HTTP failure', response.status);
    throw new Error();
  }
  const result = await response.json().catch(() => null);
  const userValidationError =
    result &&
    result.success === false &&
    ['ALREADY_SUBMITTED', 'FORM_CLOSED', 'DEADLINE_PASSED', 'VALIDATION_ERROR', 'ACCESS_DENIED'].includes(result.code);
  if (!result || (result.success === false && !userValidationError)) {
    console.error('Apps Script rejected request or returned invalid JSON. Check deployment and shared secret.');
    throw new Error();
  }
  return result;
}
export async function access(email:string) {
  const admin = [env('ADMIN_EMAIL'),env('ADMIN_EMAILS')].join(',').toLowerCase().split(/[,;\s]+/).filter(Boolean).includes(email);
  if (admin) return {student:null, blocked:[]};
  const policy = await bridge('access',{admin:sheet('ADMIN'),profile:sheet('PROFILE')});
  if (!Array.isArray(policy.blocked) || typeof policy.locked !== 'boolean') throw new Error();
  const student = matchStudent(email,parseProfileCSV(policy.csv),policy.blocked,policy.locked);
  return {student,blocked:policy.blocked};
}
export async function records(input:Record<string,any>, student:Student|null) {
  const {kind,semester,mode} = input;
  if (kind === 'profile') return student ? [student] : parseProfileCSV((await bridge('sheets',{id:sheet('PROFILE'),tabs:[['']]})).csv[0]);
  requireAccess(Number.isInteger(semester) && semester >= 1 && semester <= 8);
  const sem = 'SEM'+semester;
  if (kind === 'marks') {
    const tabs = [['Master-Sheet']];
    if (semester <= 3) tabs.push([sem+'-Details',...(semester===3 ? ['Sheet8',env('GOOGLE_SHEETS_SEM3_DETAILS_GID')] : [])]);
    if (semester === 3) tabs.push(['NPTEL',env('GOOGLE_SHEETS_SEM3_NPTEL_GID')]);
    const {csv} = await bridge('sheets',{id:sheet(sem),tabs});
    return scope(parseMasterSheetCSV(csv[0],semester,csv[1]?parseSemDetailsCSV(csv[1]):undefined,csv[2]?parseNptelCSV(csv[2]):undefined),student);
  }
  if (kind === 'electives') {
    const {csv} = await bridge('sheets',{id:sheet('PROFILE'),tabs:[[sem+'-MDM/OE',sem+'-mdm./oe',sem+' mdm/oe','MDM/OE']]});
    return scope(Array.from(parseElectivesCSV(csv[0])?.values() || []),student);
  }
  requireAccess(kind === 'attendance' && ['subject_lecture_total','subject_total','total_only'].includes(mode));
  const ids = semester === 3 ? ['ATTENDANCE','ATTENDANCE_SCHEME2','ATTENDANCE_SCHEME3'].map(sheet) : [sheet('ATTENDANCE_'+sem)];
  requireAccess(input.spreadsheetId && ids.includes(input.spreadsheetId));
  const tab = input.sheetName;
  requireAccess(['TLN','TL','T',...env('ATTENDANCE_TABS').split(',').filter(Boolean)].includes(tab));
  const {csv} = await bridge('sheets',{id:input.spreadsheetId,tabs:[[tab]]});
  return scope(parseAttendance(csv[0],semester,mode),student);
}

/**
 * Single round-trip student RECORDS fetch (auth + data inside one cached Apps Script call).
 * Cuts Netlify Function compute time & Apps Script round-trips in half.
 */
export async function recordsVerified(input:Record<string,any>, email:string) {
  const {kind,semester,mode} = input;
  const base = { email, admin: sheet('ADMIN'), profile: sheet('PROFILE'), kind };
  if (kind === 'profile') {
    const res = await bridge('records_verified', base);
    if (res.success === false && res.code === 'ACCESS_DENIED') return { denied: true as const, data: [] };
    if (!res.csv?.[0] || !res.student?.usn) throw new Error();
    const list = parseProfileCSV(res.csv[0]);
    return { denied: false as const, data: list.filter(s => String(s.usn || '').trim().toLowerCase() === String(res.student.usn).trim().toLowerCase()) };
  }
  requireAccess(Number.isInteger(semester) && semester >= 1 && semester <= 8);
  const sem = 'SEM' + semester;
  if (kind === 'marks') {
    const tabs = [['Master-Sheet']];
    if (semester <= 3) tabs.push([sem+'-Details',...(semester===3 ? ['Sheet8',env('GOOGLE_SHEETS_SEM3_DETAILS_GID')] : [])]);
    if (semester === 3) tabs.push(['NPTEL',env('GOOGLE_SHEETS_SEM3_NPTEL_GID')]);
    const res = await bridge('records_verified', { ...base, id: sheet(sem), tabs });
    if (res.success === false && res.code === 'ACCESS_DENIED') return { denied: true as const, data: [] };
    if (!res.csv?.[0] || !res.student?.usn) throw new Error();
    const parsed = parseMasterSheetCSV(res.csv[0],semester,res.csv[1]?parseSemDetailsCSV(res.csv[1]):undefined,res.csv[2]?parseNptelCSV(res.csv[2]):undefined);
    return { denied: false as const, data: scope(parsed, { usn: res.student.usn } as Student) };
  }
  if (kind === 'electives') {
    const res = await bridge('records_verified', { ...base, id: sheet('PROFILE'), tabs: [[sem+'-MDM/OE',sem+'-mdm./oe',sem+' mdm/oe','MDM/OE']] });
    if (res.success === false && res.code === 'ACCESS_DENIED') return { denied: true as const, data: [] };
    if (!res.csv?.[0] || !res.student?.usn) throw new Error();
    return { denied: false as const, data: scope(Array.from(parseElectivesCSV(res.csv[0])?.values() || []), { usn: res.student.usn } as Student) };
  }
  requireAccess(kind === 'attendance' && ['subject_lecture_total','subject_total','total_only'].includes(mode));
  const ids = semester === 3 ? ['ATTENDANCE','ATTENDANCE_SCHEME2','ATTENDANCE_SCHEME3'].map(sheet) : [sheet('ATTENDANCE_'+sem)];
  requireAccess(input.spreadsheetId && ids.includes(input.spreadsheetId));
  const tab = input.sheetName;
  requireAccess(['TLN','TL','T',...env('ATTENDANCE_TABS').split(',').filter(Boolean)].includes(tab));
  const res = await bridge('records_verified', { ...base, id: input.spreadsheetId, tabs: [[tab]] });
  if (res.success === false && res.code === 'ACCESS_DENIED') return { denied: true as const, data: [] };
  if (!res.csv?.[0] || !res.student?.usn) throw new Error();
  return { denied: false as const, data: scope(parseAttendance(res.csv[0],semester,mode), { usn: res.student.usn } as Student) };
}