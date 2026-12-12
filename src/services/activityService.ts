import { Student } from '../types/auth';
import { ActivityEventType, StudentActivityEvent } from '../types/admin';
import { adminSheetService } from './adminSheetService';
import { ADMIN_SPREADSHEET_ID, ACTIVITY_LOGS_DRIVE_FOLDER_ID } from '../config/sheetsConfig';

const STORAGE_KEYS = {
  QUEUE: 'student_portal_activity_queue',
  SESSION: 'student_portal_activity_session',
  LAST_EVENT_AT: 'student_portal_activity_last_event_at',
};

const IDLE_FLUSH_MS = 15 * 1000; // Sync to Google Drive after 15s of inactivity
const PERIODIC_SYNC_MS = 15 * 1000; // Periodic background sync while actively browsing
const MAX_LOCAL_QUEUE = 200;
const FLUSH_THRESHOLD = 5;
const MAX_BATCH_EVENTS = 50;
const MAX_KEEPALIVE_EVENTS = 25;
const MAX_KEEPALIVE_BYTES = 45000; // Stay safely under browsers' 64 KB keepalive fetch limit
const SEARCH_DEBOUNCE_MS = 1000;
const INTERACTION_THROTTLE_MS = 2000;

interface StoredSession {
  sessionId: string;
  usn: string;
  startedAt: number;
}

const getDeviceLabel = (): string => {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent;
  if (/Mobile|Android|iPhone|iPad/i.test(ua)) return 'Mobile Device';
  if (ua.includes('Macintosh')) return 'macOS';
  if (ua.includes('Windows')) return 'Windows PC';
  if (ua.includes('Linux')) return 'Linux PC';
  return 'Web Browser';
};

const readQueue = (): StudentActivityEvent[] => {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.QUEUE);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const writeQueue = (events: StudentActivityEvent[]): void => {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (events.length === 0) {
      localStorage.removeItem(STORAGE_KEYS.QUEUE);
      return;
    }
    const capped = events.length > MAX_LOCAL_QUEUE ? events.slice(-MAX_LOCAL_QUEUE) : events;
    localStorage.setItem(STORAGE_KEYS.QUEUE, JSON.stringify(capped));
  } catch {
    // Ignore storage quota issues silently
  }
};

const getOrCreateSessionId = (usn: string): string => {
  const cleanUsn = usn.trim().toUpperCase();
  if (typeof window === 'undefined' || !window.sessionStorage) {
    return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  }
  try {
    const raw = sessionStorage.getItem(STORAGE_KEYS.SESSION);
    if (raw) {
      const parsed: StoredSession = JSON.parse(raw);
      if (parsed && parsed.usn === cleanUsn && parsed.sessionId) {
        return parsed.sessionId;
      }
    }
    const next: StoredSession = {
      sessionId: `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      usn: cleanUsn,
      startedAt: Date.now(),
    };
    sessionStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(next));
    return next.sessionId;
  } catch {
    return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  }
};

class StudentActivityTracker {
  private activeStudent: Student | null = null;
  private idleTimer: number | null = null;
  private periodicTimer: number | null = null;
  private listenersAttached = false;
  private isFlushing = false;
  private lastInteractionPing = 0;
  private searchTimers: Record<string, number> = {};
  private lastSearchSent: Record<string, string> = {};
  private lastEventSignature = '';
  private lastEventTime = 0;

  private isTrackingDisabled(student?: Student | null): boolean {
    const target = student !== undefined ? student : this.activeStudent;
    if (!target || !target.usn) return true;
    if (typeof window !== 'undefined' && localStorage.getItem('student_portal_admin_inspecting') === 'true') {
      return true;
    }
    const email = (target.google_email || target.college_email || '').trim().toLowerCase();
    if (email && adminSheetService.isAuthorizedAdminEmail(email)) {
      return true;
    }
    return false;
  }

  /**
   * Bind current logged-in student & manage 2-minute idle flush lifecycle.
   */
  setActiveStudent(student: Student | null): void {
    if (!student || this.isTrackingDisabled(student)) {
      this.activeStudent = null;
      this.clearIdleTimer();
      this.detachLifecycleListeners();
      return;
    }

    const prevUsn = this.activeStudent?.usn;
    this.activeStudent = student;
    getOrCreateSessionId(student.usn);
    this.attachLifecycleListeners();

    // If leftover local events from an earlier closed session exist, flush them cleanly
    if (prevUsn !== student.usn) {
      this.flushIfStaleOnStartup();
    }
    this.startPeriodicSync();
    this.scheduleIdleFlush();
  }

  /**
   * Start a fresh session id (called right after student sign-in).
   */
  startNewSession(student: Student): void {
    if (this.isTrackingDisabled(student)) return;
    try {
      sessionStorage.removeItem(STORAGE_KEYS.SESSION);
    } catch {}
    getOrCreateSessionId(student.usn);
    this.setActiveStudent(student);
    this.enqueueEvent('PAGE_OPEN', 'Session', 'Signed in to Student Portal');
    void this.flushQueue(false);
  }

  private startPeriodicSync(): void {
    if (typeof window === 'undefined' || this.periodicTimer !== null) return;
    this.periodicTimer = window.setInterval(() => {
      if (this.activeStudent && !this.isFlushing && readQueue().length > 0) {
        void this.flushQueue(false);
      }
    }, PERIODIC_SYNC_MS);
  }

  private stopPeriodicSync(): void {
    if (this.periodicTimer !== null) {
      window.clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
  }

  private flushIfStaleOnStartup(): void {
    const queue = readQueue();
    if (queue.length === 0) return;
    try {
      const lastAt = Number(localStorage.getItem(STORAGE_KEYS.LAST_EVENT_AT) || '0');
      if (!lastAt || Date.now() - lastAt >= IDLE_FLUSH_MS) {
        void this.flushQueue(false);
      }
    } catch {}
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private scheduleIdleFlush(): void {
    if (typeof window === 'undefined') return;
    this.clearIdleTimer();
    const queue = readQueue();
    if (queue.length === 0 && !this.activeStudent) return;

    this.idleTimer = window.setTimeout(() => {
      this.idleTimer = null;
      void this.flushQueue(false);
    }, IDLE_FLUSH_MS);
  }

  private handleUserInteraction = (): void => {
    const now = Date.now();
    if (now - this.lastInteractionPing < INTERACTION_THROTTLE_MS) return;
    this.lastInteractionPing = now;
    if (this.activeStudent && !this.isTrackingDisabled()) {
      this.scheduleIdleFlush();
    }
  };

  private handlePageHide = (): void => {
    this.flushPendingDebouncedSearches();
    if (readQueue().length > 0) {
      void this.flushQueue(true);
    }
  };

  private handleVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      this.handlePageHide();
    }
  };

  private attachLifecycleListeners(): void {
    if (this.listenersAttached || typeof window === 'undefined') return;
    this.listenersAttached = true;

    window.addEventListener('pointerdown', this.handleUserInteraction, { passive: true });
    window.addEventListener('keydown', this.handleUserInteraction, { passive: true });
    window.addEventListener('scroll', this.handleUserInteraction, { passive: true });
    window.addEventListener('touchstart', this.handleUserInteraction, { passive: true });
    window.addEventListener('pagehide', this.handlePageHide);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  private detachLifecycleListeners(): void {
    this.stopPeriodicSync();
    if (!this.listenersAttached || typeof window === 'undefined') return;
    this.listenersAttached = false;

    window.removeEventListener('pointerdown', this.handleUserInteraction);
    window.removeEventListener('keydown', this.handleUserInteraction);
    window.removeEventListener('scroll', this.handleUserInteraction);
    window.removeEventListener('touchstart', this.handleUserInteraction);
    window.removeEventListener('pagehide', this.handlePageHide);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  private enqueueEvent(type: ActivityEventType, section: string, detail: string): void {
    if (this.isTrackingDisabled()) return;
    const student = this.activeStudent!;
    const cleanDetail = detail.trim().slice(0, 300);
    if (!cleanDetail) return;

    const now = Date.now();
    const signature = `${student.usn}|${type}|${section}|${cleanDetail}`;
    // Skip accidental rapid duplicates (e.g. React StrictMode double mounts) within 2.5 seconds
    if (signature === this.lastEventSignature && now - this.lastEventTime < 2500) {
      return;
    }
    this.lastEventSignature = signature;
    this.lastEventTime = now;

    const event: StudentActivityEvent = {
      id: `act-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      sessionId: getOrCreateSessionId(student.usn),
      timestamp: new Date(now).toISOString(),
      usn: student.usn.trim().toUpperCase(),
      studentName: student.name || '',
      email: student.google_email || student.college_email || '',
      type,
      section: section.trim(),
      detail: cleanDetail,
      device: getDeviceLabel(),
    };

    const nextQueue = [...readQueue(), event];
    writeQueue(nextQueue);
    try {
      localStorage.setItem(STORAGE_KEYS.LAST_EVENT_AT, String(now));
    } catch {}

    if (nextQueue.length >= FLUSH_THRESHOLD) {
      void this.flushQueue(false);
    } else {
      this.scheduleIdleFlush();
    }
  }

  /**
   * Track opening a portal page/route.
   */
  trackPageOpen(section: string, detail?: string): void {
    this.enqueueEvent('PAGE_OPEN', section, detail || `Opened ${section}`);
  }

  /**
   * Track opening a specific item (notice, file preview, subject, semester switch, statement).
   */
  trackItemOpen(section: string, itemLabel: string): void {
    this.enqueueEvent('ITEM_OPEN', section, itemLabel);
  }

  /**
   * Track downloading a file, circular attachment, or PDF statement.
   */
  trackDownload(section: string, fileName: string): void {
    this.enqueueEvent('DOWNLOAD', section, `Downloaded: ${fileName}`);
  }

  /**
   * Debounced search tracking: logs only once typing settles for 1s (min 2 chars).
   */
  trackSearch(section: string, query: string): void {
    if (this.isTrackingDisabled()) return;

    if (this.searchTimers[section]) {
      window.clearTimeout(this.searchTimers[section]);
      delete this.searchTimers[section];
    }

    const clean = query.trim();
    if (clean.length < 2) {
      return;
    }

    this.searchTimers[section] = window.setTimeout(() => {
      delete this.searchTimers[section];
      if (this.lastSearchSent[section]?.toLowerCase() === clean.toLowerCase()) {
        return;
      }
      this.lastSearchSent[section] = clean;
      this.enqueueEvent('SEARCH', section, `Searched: "${clean}"`);
    }, SEARCH_DEBOUNCE_MS);
  }

  private flushPendingDebouncedSearches(): void {
    Object.keys(this.searchTimers).forEach((sec) => {
      window.clearTimeout(this.searchTimers[sec]);
      delete this.searchTimers[sec];
    });
  }

  /**
   * Flush buffered local events to the student's Google Drive JSONL file via Apps Script.
   */
  async flushQueue(keepalive = false): Promise<void> {
    if (this.isFlushing && !keepalive) return;

    const currentQueue = readQueue();
    if (currentQueue.length === 0) return;

    const scriptUrl = adminSheetService.getScriptUrl();
    const canUseProxy = typeof window !== 'undefined' && !import.meta.env.DEV;
    if (!scriptUrl && !canUseProxy) return;

    this.isFlushing = true;
    this.clearIdleTimer();

    // For keepalive flushes (pagehide / tab background), cap payload count & byte length under browser 64 KB limit;
    // for regular flushes, remove events from localStorage only after confirmed backend sync.
    const batchSnapshot = keepalive ? currentQueue.slice(0, MAX_KEEPALIVE_EVENTS) : currentQueue;
    if (keepalive) {
      const sentIds = new Set(batchSnapshot.map((e) => e.id));
      writeQueue(readQueue().filter((e) => !sentIds.has(e.id)));
    }

    // Group events by student USN in case multiple sessions ever overlapped on a shared device
    const byUsn = new Map<string, StudentActivityEvent[]>();
    for (const ev of batchSnapshot) {
      const key = (ev.usn || '').trim().toUpperCase();
      if (!key) continue;
      const list = byUsn.get(key) || [];
      list.push(ev);
      byUsn.set(key, list);
    }

    const failedEvents: StudentActivityEvent[] = [];
    const confirmedIds = new Set<string>();

    try {
      for (const [usn, usnEvents] of byUsn.entries()) {
        // Chunk into safe batches so neither keepalive nor Apps Script gets oversized payloads
        const chunkSize = keepalive ? MAX_KEEPALIVE_EVENTS : MAX_BATCH_EVENTS;
        for (let offset = 0; offset < usnEvents.length; offset += chunkSize) {
          let chunk = usnEvents.slice(offset, offset + chunkSize);

          if (keepalive) {
            // Shrink chunk if JSON byte size exceeds MAX_KEEPALIVE_BYTES (leave excess for next startup)
            while (chunk.length > 1) {
              const testBody = JSON.stringify({
                action: 'ADD_ACTIVITY_LOGS',
                spreadsheetId: ADMIN_SPREADSHEET_ID,
                activityFolderId: ACTIVITY_LOGS_DRIVE_FOLDER_ID,
                usn,
                events: chunk,
              });
              if (new Blob([testBody]).size <= MAX_KEEPALIVE_BYTES) break;
              const dropped = chunk.pop()!;
              failedEvents.push(dropped);
            }
          }

          const payload = JSON.stringify({
            action: 'ADD_ACTIVITY_LOGS',
            spreadsheetId: ADMIN_SPREADSHEET_ID,
            activityFolderId: ACTIVITY_LOGS_DRIVE_FOLDER_ID,
            usn,
            events: chunk,
          });

          let synced = false;
          try {
            if (scriptUrl) {
              const response = await fetch(scriptUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: payload,
                keepalive,
              });
              if (keepalive) {
                synced = true;
              } else if (response.ok) {
                const text = await response.text();
                try {
                  const json = JSON.parse(text);
                  synced = json?.success !== false;
                } catch {
                  synced = true;
                }
              }
            }
          } catch {
            // Fall through to Netlify proxy
          }

          if (!synced && !keepalive && canUseProxy) {
            try {
              const proxyRes = await fetch('/api/admin-proxy', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: payload,
              });
              if (proxyRes.ok) {
                const pJson = await proxyRes.json();
                synced = pJson?.success !== false;
              }
            } catch {}
          }

          if (synced) {
            chunk.forEach((ev) => confirmedIds.add(ev.id));
          } else if (!keepalive) {
            failedEvents.push(...chunk);
          }
        }
      }

      if (!keepalive && confirmedIds.size > 0) {
        const latest = readQueue().filter((e) => !confirmedIds.has(e.id));
        writeQueue(latest);
      } else if (keepalive && failedEvents.length > 0) {
        const latest = readQueue();
        writeQueue([...failedEvents, ...latest]);
      }
    } finally {
      this.isFlushing = false;
      if (readQueue().length > 0 && this.activeStudent) {
        this.scheduleIdleFlush();
      }
    }
  }
}

export const activityService = new StudentActivityTracker();
