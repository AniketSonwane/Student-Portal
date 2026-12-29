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
   * Sessions stay signed in indefinitely until explicit logout, account block, or maintenance lock.
   */
  isTimeoutExempt(): boolean {
    return true;
  },

  /**
   * Client-side timeout disabled: users and admins stay logged in until they log out themselves.
   */
  isSessionExpired(): boolean {
    return false;
  },

  /**
   * Returns Infinity because automatic session timeout is disabled.
   */
  getRemainingSessionTime(): number {
    return Infinity;
  },

  /**
   * Clear ONLY student inspection/preview keys without touching the Admin session or calling server LOGOUT.
   */
  exitStudentInspection(): void {
    localStorage.removeItem('student_portal_admin_inspecting');
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(LOGIN_TIME_KEY);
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
