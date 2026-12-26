export type AttendanceSheetMode = 'subject_lecture_total' | 'subject_total' | 'total_only';

export interface AttendanceSheetSource {
  spreadsheetId: string;
  sheetName?: string;
}

export interface AttendanceDatabaseConfig {
  activeMode: AttendanceSheetMode;
  sources: Record<AttendanceSheetMode, AttendanceSheetSource>;
}

export const ATTENDANCE_SCHEME_OPTIONS: Array<{
  mode: AttendanceSheetMode;
  shortLabel: string;
  defaultTab: string;
  title: string;
  description: string;
  badgeText: string;
}> = [
  {
    mode: 'subject_lecture_total',
    shortLabel: 'TLN',
    defaultTab: 'TLN',
    title: 'Total + Lecture-wise + No. of Lectures (TLN)',
    description: 'Shows subject %, attended/total lecture counts, and overall total average.',
    badgeText: 'TLN Tab',
  },
  {
    mode: 'subject_total',
    shortLabel: 'TL',
    defaultTab: 'TL',
    title: 'Total + Lecture-wise (TL)',
    description: 'Shows each subject attendance percentage and overall total average.',
    badgeText: 'TL Tab',
  },
  {
    mode: 'total_only',
    shortLabel: 'T',
    defaultTab: 'T',
    title: 'Total Only (T)',
    description: 'Shows overall student total attendance percentage and eligibility status.',
    badgeText: 'T Tab',
  },
];

export interface SubjectAttendance {
  code: string;
  name: string;
  percentage: string;
  numericPercentage: number;
  attendedLectures?: number;
  totalLectures?: number;
  attendedDisplay?: string;
  isAllotted: boolean;
  status: 'Safe' | 'Warning' | 'Critical';
  category?: 'Common' | 'MDM' | 'OE';
}

export interface StudentAttendanceRecord {
  srn: string;
  usn: string;
  name: string;
  semester: number;
  subjects: SubjectAttendance[];
  totalAverage: string;
  numericAverage: number;
  totalAttendedLectures?: number;
  totalDeliveredLectures?: number;
  status: 'Safe' | 'Warning' | 'Critical';
  schemeMode?: AttendanceSheetMode;
}
