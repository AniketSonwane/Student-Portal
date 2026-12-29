const defaultAdminEmail = (import.meta.env.VITE_ADMIN_EMAIL as string) || '';

export const APP_CONFIG = {
  name: 'Student Portal',
  subtitle: 'Academic Records & Performance',
  version: '1.0.0',
  adminEmail: defaultAdminEmail,
  adminContactUrl: `mailto:${defaultAdminEmail}`,
};

export const ROUTES = {
  LOGIN: '/login',
  DASHBOARD: '/dashboard',
  PROFILE: '/profile',
  MARKS: '/marks',
  STATEMENT: '/statement',
  ATTENDANCE: '/attendance',
  EXAM_DATES: '/exam-dates',
  ACADEMIC_CALENDAR: '/academic-calendar',
  EVENTS: '/events',
  FACULTY_DIRECTORY: '/faculty-directory',
  SEATING: '/seating',
  ASSIGNMENTS: '/assignments',
  FORMS: '/forms',
  TIMETABLE: '/timetable',
  SEMESTER_DATA: '/semester-data',
  STUDY_MATERIAL: '/study-material',
  NOTICES: '/notices',
  SETTINGS: '/settings',
  TERMS: '/terms',
  ADMIN: '/admin',
} as const;

const REDIRECT_STORAGE_KEY = 'student_portal_redirect_after_login';

export function getSafeRedirectPath(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return null;
  }
  const pathOnly = trimmed.split(/[?#]/)[0].toLowerCase();
  if (pathOnly === ROUTES.LOGIN || pathOnly === ROUTES.ADMIN || pathOnly.startsWith(`${ROUTES.ADMIN}/`)) {
    return null;
  }
  return trimmed;
}

export function savePostLoginRedirect(path: string | null | undefined): void {
  const safe = getSafeRedirectPath(path);
  if (!safe) return;
  try {
    sessionStorage.setItem(REDIRECT_STORAGE_KEY, safe);
  } catch {}
}

export function peekPostLoginRedirect(): string | null {
  try {
    return getSafeRedirectPath(sessionStorage.getItem(REDIRECT_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function consumePostLoginRedirect(): string | null {
  try {
    const val = getSafeRedirectPath(sessionStorage.getItem(REDIRECT_STORAGE_KEY));
    sessionStorage.removeItem(REDIRECT_STORAGE_KEY);
    return val;
  } catch {
    return null;
  }
}
