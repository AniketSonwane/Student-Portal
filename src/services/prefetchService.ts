import { Student } from '../types/auth';
import { marksService } from './marks';
import { attendanceService } from './attendance';
import { timetableService } from './timetable';
import { examDatesService } from './examDates';
import { peekPostLoginRedirect, ROUTES } from '../utils/constants';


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

// Warm the current dashboard only. Skip when opening a direct form link so GET_FORMS runs first.
export function prefetchStudentPortalData(student: Student | null | undefined): void {
  if (!student?.usn) return;
  if (typeof window !== 'undefined') {
    const redirect = peekPostLoginRedirect();
    if (
      window.location.pathname === ROUTES.FORMS ||
      (redirect && redirect.startsWith(ROUTES.FORMS))
    ) {
      return;
    }
  }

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
        if (lastPrefetchedUsn !== cleanUsn) return;
        await Promise.allSettled([
          attendanceService.fetchSemesterAttendance(currentSem),
          marksService.fetchSemesterMarks(currentSem),
          timetableService.fetchTimetable(currentSem, false),
          examDatesService.fetchExamDates(undefined, false),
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
