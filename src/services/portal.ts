import type { Student } from '../types/auth';

export class SignInError extends Error {}

const endpoint = '/api/admin-proxy';
let generation = 0;
const pending = new Map<string, Promise<Response>>();

export function clearPrivateData() {
  generation++;
  pending.clear();
  for (const storage of [sessionStorage, localStorage]) {
    for (const key of Object.keys(storage)) {
      if (/^student_portal_(attendance_|profile_cache|forms_cache|admin_|change_requests|user$|token$|login_time$)/.test(key)) storage.removeItem(key);
    }
  }
  window.dispatchEvent(new Event('portal-session-change'));
}

export async function portalFetch(resource: string | URL | Request, options:RequestInit = {}) {
  const url = new URL(String(resource),location.origin);
  const script = url.hostname === 'script.google.com' || url.pathname === endpoint || url.pathname === '/.netlify/functions/admin-proxy';
  if (!script) return window.fetch(resource,options);
  const method = options.method || 'GET';
  const target = endpoint + url.search;
  const key = target.replace(/([?&])_(cb|t)=\d+/g,'');
  const id = generation;
  const request = async () => {
    const send = () => window.fetch(target, {
      method,body:options.body,cache:'no-store',credentials:'same-origin',keepalive:options.keepalive,
      signal:AbortSignal.timeout(30000),headers:{'X-Portal':'1','Content-Type':'application/json'}
    });
    let res: Response;
    try { res = await send(); }
    catch (error) {
      if (method !== 'GET' || !navigator.onLine || id !== generation) throw error;
      await new Promise(resolve=>setTimeout(resolve,500));
      if (id !== generation) throw error;
      res = await send();
    }
    if (id !== generation) throw new Error('Session changed.');
    if (res.status === 401 && !String(options.body).includes('"LOGIN"') && (localStorage.getItem('student_portal_user') || localStorage.getItem('student_portal_admin_user'))) {
      const onAdmin = location.pathname.startsWith('/admin');
      clearPrivateData();
      location.replace(onAdmin ? '/admin' : '/login');
    }
    if (!res.ok && method === 'POST' && typeof options.body === 'string' && options.body.startsWith('{"action":"LOGIN",')) {
      if (res.status === 401 || res.status === 403) {
        throw new SignInError('Access denied. Use your registered college or administrator account.');
      }
      throw new SignInError('The portal sign-in service is unavailable (HTTP ' + res.status + '). Please contact the administrator.');
    }
    if (!res.ok) {
      if ((res.status === 400 || res.status === 409) && method === 'POST') {
        const body = await res.clone().json().catch(() => null);
        if (body?.error && body?.code) {
          throw new Error(String(body.error));
        }
      }
      throw new Error([401,403].includes(res.status) ? 'Access denied. Check your college account.' : 'Could not confirm the operation. Refresh and try again.');
    }
    if (method === 'POST' && (await res.clone().json()).success !== true) throw new Error('Save not confirmed.');
    return res;
  };
  if (method !== 'GET') return request();
  let task = pending.get(key);
  if (!task) {
    task = request().finally(()=>{ if (pending.get(key) === task) pending.delete(key); });
    pending.set(key,task);
  }
  return (await task).clone();
}
export async function callPortal(payload:object) {
  return (await portalFetch(endpoint,{method:'POST',body:JSON.stringify(payload)})).json();
}
export async function records<T>(kind:string, options:object = {}):Promise<{success:boolean;data:T[];error?:string}> {
  try {
    return await callPortal({action:'RECORDS',kind,...options});
  } catch {
    return {success:false,data:[],error:'Could not load '+kind+'. Check your connection and retry.'};
  }
}
export async function signIn(
  credential:string,
  accessToken=false,
  adminOnly=false,
  prefetchFormId?:string
):Promise<{student:Student|null;email:string;isAdmin:boolean;prefetchedForm?:unknown}> {
  const payload: Record<string, unknown> = {action:'LOGIN',credential,accessToken,adminOnly};
  if (prefetchFormId && prefetchFormId.trim()) {
    payload.prefetchFormId = prefetchFormId.trim().slice(0, 120);
  }
  const result = await callPortal(payload);
  clearPrivateData();
  return result;
}
export function signOut() {
  clearPrivateData();
  void callPortal({action:'LOGOUT'}).catch(()=>{});
}