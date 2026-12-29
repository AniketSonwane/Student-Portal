import { OAuth2Client } from 'google-auth-library';
import { Denied, normalized, requireAccess, session, sign } from '../lib/access';
import { access, bridge, env, records, recordsVerified, sheet } from '../lib/data';
import type { Student } from '../../src/types/auth';

type Payload = Record<string,any>;
const client = new OAuth2Client();
async function identity(input: Payload) {
  const audience = env('GOOGLE_CLIENT_ID');
  if (!audience) {
    console.error('Missing Google client ID in Functions environment');
    throw new Error();
  }
  const credential = input.credential;
  requireAccess(typeof credential === 'string' && credential.length > 0 && credential.length < 8192);
  try {
    if (input.accessToken === true) {
      const info = await client.getTokenInfo(credential);
      requireAccess(info.aud === audience && info.expiry_date > Date.now());
      const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers:{Authorization:'Bearer '+credential},signal:AbortSignal.timeout(6000)
      });
      const user = await res.json();
      requireAccess(res.ok && user.email_verified === true && user.email);
      return normalized(user.email);
    }
    const ticket = await client.verifyIdToken({idToken:credential,audience});
    const user = ticket.getPayload();
    requireAccess(user?.email_verified && user.email);
    return normalized(user.email);
  } catch { throw new Denied(); }
}

const datasets = new Map(Object.entries({
  GET_NOTICES:'NOTICES', GET_ACADEMIC_CALENDAR:'ACADEMIC_CALENDAR', GET_EVENTS:'EVENTS',
  GET_FACULTY_DIRECTORY:'FACULTY', GET_ASSIGNMENTS:'ASSIGNMENTS', GET_EXAM_SEATING:'SEATING',
  GET_NOTIFICATIONS:'ADMIN', GET_STUDENT_REQUESTS:'ADMIN', GET_SEMESTER_FILES:'ADMIN', GET_STUDY_MATERIAL:'ADMIN',
  GET_FORMS:'ADMIN'
}));
export function studentAction(input:Payload, student:Student, method:string) {
  const action = input.action;
  const base = {action,spreadsheetId:sheet('ADMIN'),usn:student.usn};
  if (method === 'GET') {
    const source = datasets.get(action);
    requireAccess(source && sheet(source));
    const semester = Number(input.semester || student.current_semester);
    requireAccess(Number.isInteger(semester) && semester >= 1 && semester <= 8);
    const study = action === 'GET_STUDY_MATERIAL';
    const folderId = env('GOOGLE_DRIVE_'+(study?'STUDY_':'')+'SEM'+semester+'_FOLDER_ID');
    const extra = action === 'GET_FORMS' && typeof input.formId === 'string' && input.formId.trim()
      ? { formId: input.formId.trim().slice(0, 120) }
      : {};
    return {...base,spreadsheetId:sheet(source),semester,folderId,rootFolderId:env('GOOGLE_DRIVE_SEMESTER_ROOT_FOLDER_ID'),...extra};
  }
  if (action === 'ADD_ACTIVITY_LOGS') {
    requireAccess(normalized(input.usn) === normalized(student.usn) && Array.isArray(input.events));
    return {...base,activityFolderId:env('GOOGLE_DRIVE_ACTIVITY_LOGS_FOLDER_ID'),
      events:input.events.map((event:Payload)=>({...event,usn:student.usn}))};
  }
  if (action === 'ADD_LOG') {
    return {...base,log:{...input.log,usn:student.usn,student_name:student.name,email:student.college_email,status:'SUCCESS',timestamp:new Date().toISOString()}};
  }
  if (action === 'SUBMIT_FORM') {
    requireAccess(typeof input.formId === 'string' && input.formId.length > 0 && input.formId.length < 120);
    requireAccess(input.answers && typeof input.answers === 'object' && !Array.isArray(input.answers));
    return {
      ...base,
      formId: input.formId,
      answers: input.answers,
      prefilled: input.prefilled && typeof input.prefilled === 'object' ? input.prefilled : {},
      resubmit: input.resubmit === true,
      student: {
        usn: student.usn,
        name: student.name,
        email: student.college_email || student.google_email || '',
        semester: student.current_semester,
        phone: student.phone || '',
      },
    };
  }
  requireAccess(action === 'ADD_REQUEST' || action === 'ADD_REQUESTS_BATCH');
  const items = action === 'ADD_REQUEST' ? [input.request] : input.requests;
  requireAccess(Array.isArray(items) && items.length > 0 && items.length <= 100);
  const requests = items.map(r=>({...r,student_usn:student.usn,student_name:student.name,status:'PENDING',admin_note:''}));
  return {...base,requests,request:requests[0]};
}

type Event = {httpMethod:string,headers:Record<string,string>,body?:string,queryStringParameters?:Record<string,string>};
export const handlePortal = async (event:Event) => {
  const headers:Record<string,string> = {'Content-Type':'application/json','Cache-Control':'private, no-store'};
  const reply = (value:unknown,statusCode=200)=>({statusCode,headers,body:JSON.stringify(value)});
  const cookie = (value:string,seconds:number) => {
    headers['Set-Cookie']='__Host-portal='+value+'; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age='+seconds;
  };
  let authenticated = false;
  try {
    const method = event.httpMethod;
    requireAccess(['GET','POST'].includes(method) && event.headers['x-portal'] === '1');
    const input:Payload = method === 'GET' ? event.queryStringParameters || {} : JSON.parse(event.body || '{}');
    const action = input.action;
    if (method === 'POST' && action === 'LOGOUT') { cookie('',0); return reply({success:true}); }
    if (method === 'GET' && ['SETTINGS','GET_PORTAL_SECTIONS'].includes(action)) {
      // Cache public config on Netlify CDN to save function invocations & credits
      headers['Cache-Control'] = 'public, max-age=30, s-maxage=60, stale-while-revalidate=120';
      const publicData = await bridge('GET',{action,spreadsheetId:sheet('ADMIN')});
      if (action === 'SETTINGS') {
        const allowed = /^(is_locked|lock_reason|current_semester|attendance_format|attendance_sheet_mode|attendance_sheet_[123]_(id|tab)|schedule_(mode|holiday_date|resume_date|reason))$/i;
        return reply({success:true,settings:publicData.settings.filter((row:string[])=>allowed.test(row[0]))});
      }
      return reply({success:true,sections:publicData.sections});
    }
    const secret = process.env.PORTAL_SESSION_SECRET;
    if (!secret || secret.length < 32) {
      console.error('PORTAL_SESSION_SECRET is missing or too short in Functions environment');
      return reply({success:false,code:'AUTH_UNAVAILABLE',error:'Sign-in is temporarily unavailable.'},503);
    }
    const login = action === 'LOGIN' && method === 'POST';
    const token = event.headers.cookie?.match(/(?:^|;\s*)__Host-portal=([^;]+)/)?.[1] || '';
    if (action === 'GET_BLOCKED_USERS' && !token) return reply({success:true,blocked:[]});
    const email = login ? await identity(input) : session(token,secret);
    // Fast single round-trip paths for student reads & form submits (saves latency + Netlify compute credits)
    if (!login) {
      const adminList = [env('ADMIN_EMAIL'),env('ADMIN_EMAILS')].join(',').toLowerCase().split(/[,;\s]+/).filter(Boolean);
      const isStudentCaller = !adminList.includes(email);
      if (isStudentCaller) {
        if (method === 'GET' && action === 'GET_FORMS') {
          const res = await bridge('get_forms_verified', {
            email,
            admin: sheet('ADMIN'),
            profile: sheet('PROFILE'),
            semester: input.semester ? Number(input.semester) : 0,
            formId: typeof input.formId === 'string' ? input.formId.trim().slice(0, 120) : '',
          });
          if (res.success === false && res.code === 'ACCESS_DENIED') {
            return reply({success:false,error:'Access denied. Check your college account or sign in again.'},403);
          }
          if (res.success !== true) throw new Error();
          return reply(res);
        }
        if (method === 'GET' && datasets.has(action)) {
          const source = datasets.get(action)!;
          requireAccess(sheet(source));
          const semVal = input.semester ? Number(input.semester) : 0;
          if (semVal) requireAccess(Number.isInteger(semVal) && semVal >= 1 && semVal <= 8);
          const study = action === 'GET_STUDY_MATERIAL';
          const folderId = semVal ? env('GOOGLE_DRIVE_'+(study?'STUDY_':'')+'SEM'+semVal+'_FOLDER_ID') : '';
          const res = await bridge('get_verified', {
            email,
            admin: sheet('ADMIN'),
            profile: sheet('PROFILE'),
            params: {
              action,
              spreadsheetId: sheet(source),
              ...(semVal ? { semester: semVal } : {}),
              folderId,
              rootFolderId: env('GOOGLE_DRIVE_SEMESTER_ROOT_FOLDER_ID'),
            },
          });
          if (res.success === false && res.code === 'ACCESS_DENIED') {
            return reply({success:false,error:'Access denied. Check your college account or sign in again.'},403);
          }
          if (res.success !== true) throw new Error();
          // Browser cache for non-personal semester reference datasets (saves Netlify invocations)
          if (['GET_NOTICES','GET_ACADEMIC_CALENDAR','GET_EVENTS','GET_FACULTY_DIRECTORY','GET_ASSIGNMENTS'].includes(action)) {
            headers['Cache-Control'] = 'private, max-age=60, stale-while-revalidate=120';
          }
          return reply(res);
        }
        if (action === 'RECORDS') {
          const recRes = await recordsVerified(input, email);
          if (recRes.denied) {
            return reply({success:false,error:'Access denied. Check your college account or sign in again.'},403);
          }
          return reply({success:true,data:recRes.data});
        }
        if (method === 'POST' && action === 'SUBMIT_FORM') {
          requireAccess(typeof input.formId === 'string' && input.formId.length > 0 && input.formId.length < 120);
          requireAccess(input.answers && typeof input.answers === 'object' && !Array.isArray(input.answers));
          const res = await bridge('submit_form_verified', {
            email,
            admin: sheet('ADMIN'),
            profile: sheet('PROFILE'),
            formId: input.formId,
            answers: input.answers,
            prefilled: input.prefilled && typeof input.prefilled === 'object' ? input.prefilled : {},
            resubmit: input.resubmit === true,
          });
          if (res.success === false && res.code === 'ACCESS_DENIED') {
            return reply({success:false,error:'Access denied. Check your college account or sign in again.'},403);
          }
          if (res.success === false && res.code) {
            return reply({success:false,code:res.code,error:res.error || 'Could not submit form.'}, res.code === 'ALREADY_SUBMITTED' ? 409 : 400);
          }
          if (res.success !== true) throw new Error();
          return reply(res);
        }
      }
    }
    const {student} = await access(email);
    authenticated = true;
    if (login || action === 'SESSION') {
      requireAccess(!input.adminOnly || !student);
      // Persistent session (365 days): users and admins stay logged in until explicit logout
      const seconds = 365 * 24 * 60 * 60;
      if (login) cookie(sign(email,Date.now()+seconds*1000,secret),seconds);
      let prefetchedForm: unknown = null;
      if (login && student && typeof input.prefetchFormId === 'string' && input.prefetchFormId.trim()) {
        try {
          const cleanId = input.prefetchFormId.trim().slice(0, 120);
          const fRes = await bridge('GET', {
            action: 'GET_FORMS',
            spreadsheetId: sheet('ADMIN'),
            semester: student.current_semester,
            usn: student.usn,
            formId: cleanId,
          });
          if (fRes?.success && Array.isArray(fRes.forms) && fRes.forms[0]) {
            prefetchedForm = fRes.forms[0];
          }
        } catch {
          // Never block sign-in if form prefetch fails
        }
      }
      return reply({success:true,student,email,isAdmin:!student,...(prefetchedForm ? { prefetchedForm } : {})});
    }
    if (action === 'PROBE') {
      requireAccess(!student && input.spreadsheetId && Object.entries(process.env).some(([key,value]) =>
        /^(VITE_)?GOOGLE_SHEETS_.*_ID$/.test(key) && value === input.spreadsheetId));
      return reply(await bridge('probe',{id:input.spreadsheetId,tab:input.sheetName}));
    }
    if (action === 'RECORDS') return reply({success:true,data:await records(input,student)});
    if (student && action === 'GET_BLOCKED_USERS') return reply({success:true,blocked:[]});
    const data = student ? studentAction(input,student,method) : {
      ...input,
      spreadsheetId: input.spreadsheetId || sheet('ADMIN'),
      ...(action === 'SAVE_FORM' || action === 'DUPLICATE_FORM' ? { folderId: input.folderId || env('GOOGLE_DRIVE_FORMS_FOLDER_ID') } : {}),
    };
    const target = action === 'SAVE_TIMETABLE' ? 'GOOGLE_SHEETS_TIMETABLE_API_URL' :
      ['ADD_EXAM_DATE','EDIT_EXAM_DATE','UPDATE_EXAM_DATE','DELETE_EXAM_DATE'].includes(action) ?
      'GOOGLE_SHEETS_EXAM_DATES_API_URL' : 'GOOGLE_SHEETS_ADMIN_API_URL';
    const result = await bridge(method,data,target);
    if (student && action === 'GET_EXAM_SEATING') {
      return reply({success:true,entries:result.entries.filter((row:Payload)=>normalized(row.usn)===normalized(student.usn))});
    }
    if (action === 'SUBMIT_FORM' && result.success === false && result.code) {
      return reply({success:false,code:result.code,error:result.error || 'Could not submit form.'}, result.code === 'ALREADY_SUBMITTED' ? 409 : 400);
    }
    if (method === 'POST' && result.success !== true) throw new Error();
    return reply(result);
  } catch (error) {
    if (error instanceof Denied) return reply({success:false,error:'Access denied. Check your college account or sign in again.'},authenticated ? 403 : 401);
    return reply({success:false,error:'Could not confirm the operation. Refresh before trying again.'},502);
  }
};
// Netlify's web-standard entry point. Keep the same policy engine as the dev server.
export default async function portal(request: Request): Promise<Response> {
  const result = await handlePortal({
    httpMethod: request.method,
    headers: Object.fromEntries(request.headers.entries()),
    queryStringParameters: Object.fromEntries(new URL(request.url).searchParams),
    body: request.method === 'POST' ? await request.text() : undefined,
  });
  return new Response(result.body, {
    status: result.statusCode,
    headers: { ...result.headers, 'X-Portal-API': 'web-1' },
  });
}
