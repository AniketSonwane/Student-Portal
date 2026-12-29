import { LoginResponse, Student } from '../types/auth';
import { signIn, signOut } from './portal';
import { adminSheetService } from './adminSheetService';
import { formsService } from './formsService';
import { peekPostLoginRedirect, ROUTES } from '../utils/constants';
import { PortalForm } from '../types/forms';

const TOKEN_KEY = 'student_portal_token';
const USER_KEY = 'student_portal_user';
const LOGIN_TIME_KEY = 'student_portal_login_time';

export const SESSION_DURATION_MS = 30 * 60 * 1000; // 30 minutes in milliseconds

export const authService = {
  /**
   * Session duration: 30 minutes in milliseconds
   */
  SESSION_DURATION_MS,

  /**
   * Save login timestamp
   */
  setLoginTime(timestamp: number = Date.now()) {
    localStorage.setItem(LOGIN_TIME_KEY, timestamp.toString());
  },

  /**
   * Retrieve login timestamp
   */
  getLoginTime(): number | null {
    const raw = localStorage.getItem(LOGIN_TIME_KEY);
    if (!raw) return null;
    const time = parseInt(raw, 10);
    return isNaN(time) ? null : time;
  },

  /**
   * Determine whether current session is exempt from the 30-minute session timeout.
   * Any authenticated administrator session (including during student inspection)
   * has its own server expiry. Only student sessions are subject to the 30-minute timeout.
   */
  isTimeoutExempt(): boolean {
    const isAdmin = adminSheetService.isAdminAuthenticated();
    const isInspecting = localStorage.getItem('student_portal_admin_inspecting') === 'true';

    // 1. Admin inspecting student records never times out
    if (isInspecting && isAdmin) {
      return true;
    }

    // 2. If a student is logged in directly, they are strictly subject to the 30-min timeout
    const currentStudent = this.getCurrentStudent();
    if (currentStudent) {
      return false;
    }

    // 3. Admin timeout is handled by the server
    if (isAdmin) {
      return true;
    }

    return false;
  },

  /**
   * Check if current session has expired (after 30 minutes of login).
   * The server enforces administrator expiry separately.
   */
  isSessionExpired(): boolean {
    if (this.isTimeoutExempt()) return false;

    const loginTime = this.getLoginTime();
    if (!loginTime) return true;
    return Date.now() - loginTime >= SESSION_DURATION_MS;
  },

  /**
   * Get remaining session time in milliseconds.
   * Returns Infinity for primary administrator sessions.
   */
  getRemainingSessionTime(): number {
    if (this.isTimeoutExempt()) return Infinity;

    const loginTime = this.getLoginTime();
    if (!loginTime) return 0;
    return Math.max(0, SESSION_DURATION_MS - (Date.now() - loginTime));
  },

  async loginWithGoogle(credential: string, kind?: string): Promise<LoginResponse> {
    let prefetchFormId: string | undefined;
    try {
      const pending = peekPostLoginRedirect();
      const urlParams = new URLSearchParams(window.location.search);
      const fromRedirect = urlParams.get('redirect') || pending || '';
      if (fromRedirect.startsWith(ROUTES.FORMS) && fromRedirect.includes('?')) {
        prefetchFormId = new URLSearchParams(fromRedirect.split('?')[1]).get('form') || undefined;
      } else if (window.location.pathname === ROUTES.FORMS) {
        prefetchFormId = urlParams.get('form') || undefined;
      }
    } catch {}

    const {isAdmin, student, email, prefetchedForm} = await signIn(credential, kind === 'access', false, prefetchFormId);
    if (isAdmin) {
      adminSheetService.setAdminAuthenticated(true, {email,name:'Administrator'});
      return {success:true,isAdmin:true};
    }
    if (!student) return {success:false,error:{code:'DENIED',message:'Unable to confirm enrollment.'}};
    if (prefetchFormId && prefetchedForm && typeof prefetchedForm === 'object') {
      formsService.seedSingleForm(prefetchFormId, prefetchedForm as PortalForm);
    }
    localStorage.setItem(USER_KEY, JSON.stringify(student));
    localStorage.setItem(TOKEN_KEY, 'session');
    this.setLoginTime();
    void adminSheetService.recordLog({email,student_name:student.name,usn:student.usn,status:'SUCCESS'});
    return {success:true,data:{student,token:'session'}};
  },

  /**
   * Retrieve cached authenticated student
   */
  getCurrentStudent(): Student | null {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Student;
    } catch {
      return null;
    }
  },

  /**
   * Update cached student profile data
   */
  updateCurrentStudent(updated: Partial<Student>): Student | null {
    const current = this.getCurrentStudent();
    if (!current) return null;
    const merged = { ...current, ...updated };
    localStorage.setItem(USER_KEY, JSON.stringify(merged));
    return merged;
  },

  /**
   * Retrieve cached token
   */
  getToken() {
    return localStorage.getItem(TOKEN_KEY);
  },

  /**
   * Sign out current student
   */
  logout() {
    signOut();
  },
};
