import { ADMIN_SPREADSHEET_ID } from '../config/sheetsConfig';
import { adminSheetService } from './adminSheetService';
import { parseCSV } from './sheetParser';
import { PortalNotification, PortalNotificationType } from '../types/admin';

const CACHE_KEY = 'student_portal_notifications_cache';
const READ_STORAGE_PREFIX = 'student_portal_notifications_read_';
const LOGIN_POPUP_SEEN_PREFIX = 'student_portal_login_popups_seen_';
const POLL_COOLDOWN_MS = 4000;
const AUTO_READ_AGE_MS = 24 * 60 * 60 * 1000; // Frontend-only: auto-clear stale unread badges > 24h old across devices

const parseBooleanFlag = (val: unknown): boolean => {
  if (val === true) return true;
  const s = String(val || '').trim().toLowerCase();
  return s === 'true' || s === 'yes' || s === '1';
};

interface ReadState {
  readIds: string[];
  clearedBefore?: string;
}

const normalizeType = (raw: string): PortalNotificationType => {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'NOTICE' || s === 'NOTICES') return 'NOTICE';
  if (s === 'SEMESTER_DATA' || s === 'SEMESTER DATA' || s === 'FILE' || s === 'FILES') return 'SEMESTER_DATA';
  if (s === 'EXAM' || s === 'EXAMS' || s === 'EXAM_DATES' || s === 'EXAM DATES') return 'EXAM';
  return 'CUSTOM';
};

const parseNotificationRows = (rows: any[][], skipHeader = true): PortalNotification[] => {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  let startIdx = 0;
  if (skipHeader && rows.length > 0) {
    const h0 = String(rows[0]?.[0] || '').trim().toLowerCase();
    const h2 = String(rows[0]?.[2] || '').trim().toLowerCase();
    const h3 = String(rows[0]?.[3] || '').trim().toLowerCase();
    if (h0 === 'id' || h2 === 'type' || h3 === 'title') {
      startIdx = 1;
    } else {
      // Header does not look like Notifications sheet (e.g. GViz fell back to default tab)
      return [];
    }
  }

  const parsed: PortalNotification[] = [];
  for (let i = startIdx; i < rows.length; i++) {
    const r = rows[i];
    if (!r || !r[0]) continue;
    const id = String(r[0] || '').trim();
    const title = String(r[3] || '').trim();
    if (!id || id.toLowerCase() === 'id' || !title) continue;

    parsed.push({
      id,
      timestamp: String(r[1] || new Date().toISOString()).trim(),
      type: normalizeType(String(r[2] || 'CUSTOM')),
      title,
      message: String(r[4] || '').trim(),
      section: String(r[5] || 'Portal').trim(),
      targetSemester: String(r[6] || 'ALL').trim().toUpperCase() || 'ALL',
      route: String(r[7] || '/dashboard').trim() || '/dashboard',
      createdBy: String(r[8] || 'Administrator').trim(),
      loginPopup: parseBooleanFlag(r[9]),
    });
  }

  // Newest first
  parsed.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  return parsed;
};

class NotificationService {
  private cached: PortalNotification[] | null = null;
  private lastFetchAt = 0;
  private inFlight: Promise<PortalNotification[]> | null = null;
  private knownIds: Set<string> | null = null;

  getLocalNotifications(): PortalNotification[] {
    if (this.cached) return this.cached;
    if (typeof window === 'undefined' || !window.localStorage) return [];
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.cached = parsed;
          return parsed;
        }
      }
    } catch {}
    return [];
  }

  private saveLocalNotifications(list: PortalNotification[], emitNewAlerts = true): void {
    const prevKnown = this.knownIds;
    this.cached = list;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem(CACHE_KEY, JSON.stringify(list));
      }
    } catch {}

    if (prevKnown === null) {
      this.knownIds = new Set(list.map((n) => n.id));
    } else if (emitNewAlerts) {
      const cutoff = Date.now() - 15 * 60 * 1000;
      const newcomers: PortalNotification[] = [];
      for (const n of list) {
        if (!prevKnown.has(n.id)) {
          prevKnown.add(n.id);
          const ts = new Date(n.timestamp).getTime();
          if (!isNaN(ts) && ts >= cutoff) {
            newcomers.push(n);
          }
        }
      }
      if (newcomers.length > 0 && typeof window !== 'undefined') {
        const newest = newcomers[0];
        window.dispatchEvent(new CustomEvent('portal_new_notification', { detail: newest }));
        this.tryTriggerSystemNotification(newest);
      }
    } else {
      list.forEach((n) => prevKnown.add(n.id));
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('portal_notifications_changed', { detail: list }));
    }
  }

  private tryTriggerSystemNotification(notif: PortalNotification): void {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    // Skip browser popup if user is already an admin inside /admin
    if (window.location.pathname === '/admin') return;
    try {
      const n = new Notification(notif.title, {
        body: notif.message || `${notif.section} update`,
        tag: notif.id,
      });
      n.onclick = () => {
        window.focus();
        window.dispatchEvent(new CustomEvent('portal:open-notifications'));
        n.close();
      };
    } catch {
      // Mobile Safari / restricted contexts may reject constructor
    }
  }

  async requestBrowserPermission(): Promise<NotificationPermission | 'unsupported'> {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    try {
      return await Notification.requestPermission();
    } catch {
      return Notification.permission;
    }
  }

  getBrowserPermission(): NotificationPermission | 'unsupported' {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    return Notification.permission;
  }

  private getReadKey(usn?: string): string {
    const clean = (usn || 'GUEST').trim().toUpperCase();
    return `${READ_STORAGE_PREFIX}${clean}`;
  }

  getReadState(usn?: string): ReadState {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { readIds: [] };
    }
    try {
      const raw = localStorage.getItem(this.getReadKey(usn));
      if (!raw) return { readIds: [] };
      const parsed = JSON.parse(raw);
      return {
        readIds: Array.isArray(parsed?.readIds) ? parsed.readIds : [],
        clearedBefore: parsed?.clearedBefore,
      };
    } catch {
      return { readIds: [] };
    }
  }

  private saveReadState(usn: string | undefined, state: ReadState): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      const trimmed: ReadState = {
        readIds: state.readIds.slice(-300),
        clearedBefore: state.clearedBefore,
      };
      localStorage.setItem(this.getReadKey(usn), JSON.stringify(trimmed));
      window.dispatchEvent(new CustomEvent('portal_notifications_read_changed'));
    } catch {}
  }

  isRead(notif: PortalNotification, usn?: string): boolean {
    const tNotif = new Date(notif.timestamp).getTime();
    if (!isNaN(tNotif) && Date.now() - tNotif > AUTO_READ_AGE_MS) {
      return true;
    }
    const st = this.getReadState(usn);
    if (st.readIds.includes(notif.id)) return true;
    if (st.clearedBefore) {
      const tClear = new Date(st.clearedBefore).getTime();
      if (!isNaN(tNotif) && !isNaN(tClear) && tNotif <= tClear) {
        return true;
      }
    }
    return false;
  }

  markAsRead(notifId: string, usn?: string): void {
    const st = this.getReadState(usn);
    if (!st.readIds.includes(notifId)) {
      this.saveReadState(usn, {
        ...st,
        readIds: [...st.readIds, notifId],
      });
    }
  }

  markAllAsRead(list: PortalNotification[], usn?: string): void {
    const st = this.getReadState(usn);
    const idSet = new Set(st.readIds);
    let newestTs = st.clearedBefore ? new Date(st.clearedBefore).getTime() : 0;
    for (const n of list) {
      idSet.add(n.id);
      const t = new Date(n.timestamp).getTime();
      if (!isNaN(t) && t > newestTs) newestTs = t;
    }
    this.saveReadState(usn, {
      readIds: Array.from(idSet),
      clearedBefore: newestTs > 0 ? new Date(newestTs).toISOString() : new Date().toISOString(),
    });
  }

  filterForStudent(list: PortalNotification[], studentSemester?: number | string): PortalNotification[] {
    const semStr = studentSemester ? String(studentSemester).trim() : '';
    return list.filter((n) => {
      if (!n.targetSemester || n.targetSemester === 'ALL') return true;
      if (!semStr) return true;
      return n.targetSemester === semStr;
    });
  }

  getUnreadCount(list: PortalNotification[], usn?: string, studentSemester?: number | string): number {
    const relevant = this.filterForStudent(list, studentSemester);
    return relevant.filter((n) => !this.isRead(n, usn)).length;
  }

  private getSeenPopupKey(usn?: string): string {
    const clean = (usn || 'GUEST').trim().toUpperCase();
    return `${LOGIN_POPUP_SEEN_PREFIX}${clean}`;
  }

  getSeenLoginPopupIds(usn?: string): string[] {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    try {
      const raw = localStorage.getItem(this.getSeenPopupKey(usn));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
    } catch {
      return [];
    }
  }

  hasSeenLoginPopup(notifId: string, usn?: string): boolean {
    return this.getSeenLoginPopupIds(usn).includes(notifId);
  }

  markLoginPopupSeen(notifId: string, usn?: string): void {
    if (typeof window === 'undefined' || !window.localStorage || !notifId) return;
    try {
      const prev = this.getSeenLoginPopupIds(usn);
      if (prev.includes(notifId)) return;
      const next = [...prev, notifId].slice(-300);
      localStorage.setItem(this.getSeenPopupKey(usn), JSON.stringify(next));
    } catch {}
  }

  getPendingLoginPopup(
    list: PortalNotification[],
    usn?: string,
    studentSemester?: number | string
  ): PortalNotification | null {
    const relevant = this.filterForStudent(list, studentSemester);
    const now = Date.now();
    for (const notif of relevant) {
      const tNotif = new Date(notif.timestamp).getTime();
      if (!isNaN(tNotif) && now - tNotif > AUTO_READ_AGE_MS) continue;
      if (notif.loginPopup && !this.hasSeenLoginPopup(notif.id, usn)) {
        return notif;
      }
    }
    return null;
  }

  /**
   * Fetch live Notifications from Admin Google Sheet ('Notifications' tab).
   * Uses fast GViz CSV primary path (~150ms) and falls back to Apps Script Web App.
   */
  async fetchNotifications(force = false): Promise<PortalNotification[]> {
    const now = Date.now();
    const local = this.getLocalNotifications();

    if (!force && this.lastFetchAt && now - this.lastFetchAt < POLL_COOLDOWN_MS) {
      return local;
    }

    if (this.inFlight && !force) {
      return this.inFlight;
    }

    const run = async (): Promise<PortalNotification[]> => {
      // Fast-path 1: GViz CSV direct read from Notifications tab
      if (ADMIN_SPREADSHEET_ID) {
        try {
          const isLocal =
            typeof window !== 'undefined' &&
            (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
          const gvizUrl = isLocal
            ? `/api/sheets-proxy/spreadsheets/d/${ADMIN_SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=Notifications&headers=1&_=${Date.now()}`
            : `https://docs.google.com/spreadsheets/d/${ADMIN_SPREADSHEET_ID}/gviz/tq?tqx=out:csv&sheet=Notifications&headers=1&_=${Date.now()}`;

          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 3500);
          const res = await fetch(gvizUrl, { cache: 'no-store', signal: ctrl.signal });
          clearTimeout(tid);

          if (res.ok) {
            const csv = await res.text();
            if (csv && !csv.trim().startsWith('<')) {
              const rows = parseCSV(csv);
              if (rows.length > 0) {
                const h0 = String(rows[0][0] || '').trim().toLowerCase();
                const h2 = String(rows[0][2] || '').trim().toLowerCase();
                const h3 = String(rows[0][3] || '').trim().toLowerCase();
                if (h0 === 'id' && h2 === 'type' && h3 === 'title') {
                  const list = parseNotificationRows(rows, true);
                  this.lastFetchAt = Date.now();
                  this.saveLocalNotifications(list, true);
                  return list;
                }
              }
            }
          }
        } catch {
          // Fall through to Apps Script endpoint
        }
      }

      // Path 2: Apps Script GET_NOTIFICATIONS (creates Notifications tab automatically if missing)
      const scriptUrl = adminSheetService.getScriptUrl();
      if (!scriptUrl) return local;

      const tryJson = async (url: string) => {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 7000);
        try {
          const r = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
          if (!r.ok) return null;
          return await r.json();
        } catch {
          return null;
        } finally {
          clearTimeout(tid);
        }
      };

      const query = `action=GET_NOTIFICATIONS&spreadsheetId=${encodeURIComponent(ADMIN_SPREADSHEET_ID)}`;
      let json = await tryJson(`${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}${query}`);
      if (!json && typeof window !== 'undefined' && !window.location.hostname.includes('localhost')) {
        json = await tryJson(`/.netlify/functions/admin-proxy?${query}`);
      }

      if (json && json.success && Array.isArray(json.notifications)) {
        const list = parseNotificationRows(json.notifications, true);
        this.lastFetchAt = Date.now();
        this.saveLocalNotifications(list, true);
        return list;
      }

      return local;
    };

    this.inFlight = run().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  /**
   * Publish a new notification to the Admin Sheet 'Notifications' tab.
   */
  async createNotification(input: {
    type: PortalNotificationType;
    title: string;
    message: string;
    section: string;
    targetSemester?: string;
    route?: string;
    createdBy?: string;
    loginPopup?: boolean;
  }): Promise<{ success: boolean; notification?: PortalNotification; error?: string }> {
    const newNotif: PortalNotification = {
      id: `notif-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      type: input.type,
      title: input.title.trim(),
      message: input.message.trim(),
      section: input.section.trim() || 'Portal',
      targetSemester: (input.targetSemester || 'ALL').trim().toUpperCase(),
      route: input.route || '/dashboard',
      createdBy: input.createdBy || 'Administrator',
      loginPopup: Boolean(input.loginPopup),
    };

    // Optimistically prepend locally (suppress toast on admin's own device)
    const current = this.getLocalNotifications();
    if (!this.knownIds) this.knownIds = new Set();
    this.knownIds.add(newNotif.id);
    this.saveLocalNotifications([newNotif, ...current], false);

    const scriptUrl = adminSheetService.getScriptUrl();
    if (!scriptUrl) {
      return { success: false, error: 'Backend script endpoint is not configured.' };
    }

    const res = await adminSheetService.postToScript({
      action: 'ADD_NOTIFICATION',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      notification: newNotif,
    });

    if (res.success) {
      this.lastFetchAt = Date.now();
      return { success: true, notification: newNotif };
    }

    // GET fallback for strict cross-origin environments
    try {
      const qs = new URLSearchParams({
        action: 'ADD_NOTIFICATION',
        spreadsheetId: ADMIN_SPREADSHEET_ID,
        id: newNotif.id,
        timestamp: newNotif.timestamp,
        type: newNotif.type,
        title: newNotif.title,
        message: newNotif.message,
        section: newNotif.section,
        targetSemester: newNotif.targetSemester,
        route: newNotif.route,
        createdBy: newNotif.createdBy || 'Administrator',
        loginPopup: newNotif.loginPopup ? 'TRUE' : 'FALSE',
      });
      const gRes = await fetch(`${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}${qs.toString()}`);
      if (gRes.ok) {
        const json = await gRes.json();
        if (json?.success) {
          this.lastFetchAt = Date.now();
          return { success: true, notification: newNotif };
        }
      }
    } catch {}

    return { success: false, notification: newNotif, error: res.error || 'Could not save notification.' };
  }

  /**
   * Delete a notification (or 'ALL') from the Admin Sheet 'Notifications' tab.
   */
  async deleteNotification(id: string): Promise<{ success: boolean; error?: string }> {
    const cleanId = id.trim();
    const prev = this.getLocalNotifications();
    const next = cleanId === 'ALL' ? [] : prev.filter((n) => n.id !== cleanId);
    this.saveLocalNotifications(next, false);

    const scriptUrl = adminSheetService.getScriptUrl();
    if (!scriptUrl) return { success: false, error: 'Backend script endpoint not configured.' };

    const res = await adminSheetService.postToScript({
      action: 'DELETE_NOTIFICATION',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      id: cleanId,
    });

    if (res.success) return { success: true };

    try {
      const qs = new URLSearchParams({
        action: 'DELETE_NOTIFICATION',
        spreadsheetId: ADMIN_SPREADSHEET_ID,
        id: cleanId,
      });
      const gRes = await fetch(`${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}${qs.toString()}`);
      if (gRes.ok) {
        const json = await gRes.json();
        if (json?.success) return { success: true };
      }
    } catch {}

    return { success: false, error: res.error || 'Could not delete notification.' };
  }
}

export const notificationService = new NotificationService();
