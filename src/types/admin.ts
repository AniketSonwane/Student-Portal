import { AttendanceSheetMode } from './attendance';

export type ScheduleOverrideMode = 'auto' | 'holiday' | 'break';

export interface LoginLog {
  id: string;
  timestamp: string; // ISO string or formatted date
  student_name: string;
  email: string;
  usn: string;
  status: 'SUCCESS' | 'DENIED' | 'BLOCKED';
  device?: string;
  ip?: string;
  reason?: string;
}

export interface BlockedUser {
  id?: string;
  timestamp: string;
  userId: string;
  studentName?: string;
  reason?: string;
  blockedBy?: string;
}

export interface ChangeRequest {
  id: string;
  student_usn: string;
  student_name: string;
  field_name: string; // e.g., 'Phone Number', 'Blood Group', 'Attendance Discrepancy'
  old_value: string;
  new_value: string;
  reason?: string;
  submitted_at: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  admin_note?: string;
}

export interface PortalSettings {
  is_locked: boolean;
  lock_reason?: string;
  locked_at?: string;
  locked_by?: string;
  current_semester?: number;
  attendance_sheet_mode?: AttendanceSheetMode;
  attendance_sheet_1_id?: string;
  attendance_sheet_1_tab?: string;
  attendance_sheet_2_id?: string;
  attendance_sheet_2_tab?: string;
  attendance_sheet_3_id?: string;
  attendance_sheet_3_tab?: string;
  schedule_mode?: ScheduleOverrideMode;
  schedule_holiday_date?: string;
  schedule_resume_date?: string;
  schedule_reason?: string;
  allowed_admin_emails: string[];
}

export type PortalSectionKey =
  | 'profile'
  | 'marks'
  | 'semester_data'
  | 'study_material'
  | 'attendance'
  | 'timetable'
  | 'exam_dates'
  | 'academic_calendar'
  | 'events'
  | 'faculty_directory'
  | 'seating'
  | 'assignments'
  | 'notices'
  | 'settings';

export type PortalSectionStatus = 'enabled' | 'maintenance' | 'disabled';

export type PortalSectionsConfig = Record<PortalSectionKey, PortalSectionStatus>;

export interface PortalSectionDefinition {
  key: PortalSectionKey;
  label: string;
  description: string;
}

export const PORTAL_SECTION_DEFINITIONS: PortalSectionDefinition[] = [
  { key: 'notices', label: 'Notices', description: 'Announcements, circulars & attachments' },
  { key: 'marks', label: 'Semester Marks', description: 'Grades, SGPA & academic statements' },
  { key: 'attendance', label: 'Attendance', description: 'Subject-wise class attendance summaries' },
  { key: 'timetable', label: 'Timetable', description: 'Weekly class lecture schedule' },
  { key: 'exam_dates', label: 'Exam Dates', description: 'CAE, Unit Test & ESE exam schedules' },
  { key: 'academic_calendar', label: 'Academic Calendar', description: 'Semester important dates, holidays & exams' },
  { key: 'events', label: 'Events & Competitions', description: 'Campus events, hackathons & competitions' },
  { key: 'faculty_directory', label: 'Faculty Directory', description: 'Subject faculty contacts, seating rooms & batches' },
  { key: 'seating', label: 'Exam Seating', description: 'Daily exam room allotment, bench layout & seat numbers' },
  { key: 'assignments', label: 'Assignments & Deadlines', description: 'Semester assignments, due dates & linked Semester Data docs' },
  { key: 'semester_data', label: 'Semester Data', description: 'Curriculum files, notes & lab manuals' },
  { key: 'study_material', label: 'Study Material', description: 'Semester folders, notes, PYQs & references' },
  { key: 'profile', label: 'Profile', description: 'Student personal & contact records' },
  { key: 'settings', label: 'Settings', description: 'Theme, correction requests & sign out' },
];

export interface AdminStats {
  total_logins: number;
  today_logins: number;
  successful_logins: number;
  denied_logins: number;
  current_students_count: number;
  pending_change_requests: number;
  is_portal_locked: boolean;
  blocked_users_count?: number;
}

export type ActivityEventType = 'PAGE_OPEN' | 'SEARCH' | 'ITEM_OPEN' | 'DOWNLOAD';

export interface StudentActivityEvent {
  id: string;
  sessionId: string;
  timestamp: string;
  usn: string;
  studentName: string;
  email: string;
  type: ActivityEventType;
  section: string;
  detail: string;
  device?: string;
}

export type PortalNotificationType = 'NOTICE' | 'SEMESTER_DATA' | 'EXAM' | 'CUSTOM';

export interface PortalNotification {
  id: string;
  timestamp: string;
  type: PortalNotificationType;
  title: string;
  message: string;
  section: string;
  targetSemester: string; // 'ALL' | '1' | '2' | '3'
  route: string;
  createdBy?: string;
  loginPopup?: boolean;
}
