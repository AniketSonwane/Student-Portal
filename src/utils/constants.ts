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
  TIMETABLE: '/timetable',
  SEMESTER_DATA: '/semester-data',
  STUDY_MATERIAL: '/study-material',
  NOTICES: '/notices',
  SETTINGS: '/settings',
  TERMS: '/terms',
  ADMIN: '/admin',
} as const;
