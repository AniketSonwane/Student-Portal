export type AcademicEventCategory =
  | 'Academic'
  | 'Holiday'
  | 'Exam'
  | 'Practical'
  | 'Deadline'
  | 'Event';

export interface AcademicCalendarEvent {
  id: string;
  semester: number;
  date: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD (optional multi-day range)
  formattedDate: string;
  dayOfWeek: string;
  title: string;
  category: AcademicEventCategory;
  description?: string;
  // Merged Exam metadata (when sourced automatically from examDatesService)
  isExam?: boolean;
  examType?: string;
  subjectCode?: string;
  timings?: string;
  venue?: string;
}

export interface AcademicCalendarResponse {
  success: boolean;
  data?: AcademicCalendarEvent[];
  error?: string;
}
