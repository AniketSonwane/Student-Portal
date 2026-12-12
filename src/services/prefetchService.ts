import { Student } from '../types/auth';
import { marksService } from './marks';
import { attendanceService } from './attendance';
import { timetableService } from './timetable';
import { examDatesService } from './examDates';
import { noticeService } from './noticeService';
import { semesterDataService } from './semesterData';
import { notificationService } from './notificationService';
import { facultyService } from './facultyService';
import { seatingService } from './seatingService';
import { SUPPORTED_SEMESTERS } from '../config/sheetsConfig';
import { assignmentsService } from './assignmentsService';

const PREFETCH_COOLDOWN_MS = 90 * 1000; // 90 seconds per USN

let lastPrefetchedUsn: string | null = null;
let lastPrefetchedAt = 0;
let activePrefetchPromise: Promise<void> | null = null;

/**
 * Schedule a low-priority callback when the main thread is idle,
 * falling back to a short timeout so login animations stay 60fps.
 */
function scheduleIdle(task: () => void, fallbackDelayMs = 80): void {
  if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
    (window as any).requestIdleCallback(task, { timeout: 500 });
  } else {
    setTimeout(task, fallbackDelayMs);
  }
}

/**
 * Silently warm all primary student portal caches right after login
 * so navigating to Dashboard, Marks, Attendance, Timetable, Exam Dates,
 * Notices, or Semester Data feels instantaneous.
 */
export function prefetchStudentPortalData(student: Student | null | undefined): void {
  if (!student?.usn) return;

  const cleanUsn = student.usn.trim().toUpperCase();
  const now = Date.now();

  if (
    lastPrefetchedUsn === cleanUsn &&
    now - lastPrefetchedAt < PREFETCH_COOLDOWN_MS
  ) {
    return;
  }

  if (activePrefetchPromise && lastPrefetchedUsn === cleanUsn) {
    return;
  }

  lastPrefetchedUsn = cleanUsn;
  lastPrefetchedAt = now;

  const currentSem = student.current_semester || 3;

  scheduleIdle(() => {
    const run = async () => {
      try {
        // Stage 1: Highest priority data needed immediately on Dashboard & Marks/Attendance
        const stage1: Promise<unknown>[] = [
          attendanceService.fetchSemesterAttendance(currentSem),
          ...SUPPORTED_SEMESTERS.map((sem) => marksService.fetchSemesterMarks(sem)),
        ];

        await Promise.allSettled(stage1);

        // Stage 2: Secondary portal sections warmed cleanly in the background
        await new Promise((resolve) => setTimeout(resolve, 120));

        await Promise.allSettled([
          timetableService.fetchTimetable(currentSem, false),
          examDatesService.fetchExamDates(undefined, false),
          noticeService.fetchNotices(false),
          semesterDataService.fetchSemesterFiles(currentSem, false),
          facultyService.fetchSemesterFaculty(currentSem, false),
          seatingService.fetchSemesterSeating(currentSem, false),
          assignmentsService.fetchSemesterAssignments(currentSem, false),
          notificationService.fetchNotifications(false),
        ]);
      } catch {
        // Background prefetch errors must never affect active UX
      } finally {
        activePrefetchPromise = null;
      }
    };

    activePrefetchPromise = run();
  });
}

/**
 * Reset prefetch tracking on sign out or blocked-session termination
 */
export function resetPrefetchState(): void {
  lastPrefetchedUsn = null;
  lastPrefetchedAt = 0;
  activePrefetchPromise = null;
}
