import { academicCalendarService } from './academicCalendarService';
import { portalFetch as fetch } from './portal';
import {
  LoginLog,
  ChangeRequest,
  PortalSettings,
  AdminStats,
  BlockedUser,
  PortalSectionsConfig,
  ScheduleOverrideMode,
  StudentActivityEvent,
} from '../types/admin';
import { AttendanceDatabaseConfig } from '../types/attendance';
import { profileService } from './profile';
import { marksService } from './marks';
import { cleanupUnnecessaryStorage } from '../utils/cleanStorage';
import {
  TIMETABLE_SPREADSHEET_ID,
  EXAM_DATES_SPREADSHEET_ID,
  ACADEMIC_CALENDAR_SPREADSHEET_ID,
  EVENTS_SPREADSHEET_ID,
  FACULTY_DIRECTORY_SPREADSHEET_ID,
  SEATING_SPREADSHEET_ID,
  ASSIGNMENTS_SPREADSHEET_ID,
  ADMIN_SPREADSHEET_ID,
  ACTIVITY_LOGS_DRIVE_FOLDER_ID,
  PROFILE_SPREADSHEET_ID,
  ATTENDANCE_SPREADSHEET_ID,
  ATTENDANCE_SCHEME2_SPREADSHEET_ID,
  ATTENDANCE_SCHEME3_SPREADSHEET_ID,
  SEMESTER_SHEETS_CONFIG,
} from '../config/sheetsConfig';

const STORAGE_KEYS = {
  LOGS: 'student_portal_admin_logs',
  REQUESTS: 'student_portal_admin_change_requests',
  SETTINGS: 'student_portal_admin_settings',
  PORTAL_SECTIONS: 'student_portal_admin_sections',
  ADMIN_AUTH: 'student_portal_admin_authenticated',
  SHEET_URL: 'student_portal_admin_sheet_url',
  BLOCKED_USERS: 'student_portal_admin_blocked_users',
  RECENTLY_BLOCKED: 'student_portal_admin_recently_blocked',
  RECENTLY_UNBLOCKED: 'student_portal_admin_recently_unblocked',
};

const RECONCILIATION_TTL_MS = 5 * 60 * 1000;
import { INVALID_IDENTIFIERS, DEFAULT_PORTAL_SECTIONS, parseLoginLogRows, normalizeAttendanceMode, attendanceModeToShortFormat, applySettingKeyValue, normalizePortalSections, arePortalSectionsEqual, parsePortalSectionsRows, normalizeIdentifier, parseBlockedUserRows } from './adminParsers';
export { DEFAULT_PORTAL_SECTIONS } from './adminParsers';
export const adminSheetService = {
  /**
   * Get configured Google Apps Script Web App URL for Dashboard Login & Audit Logging
   */
  getScriptUrl(): string {
    return '/api/admin-proxy';
  },
  getTimetableScriptUrl(): string { return this.getScriptUrl(); },
  getExamDatesScriptUrl(): string { return this.getScriptUrl();
  },

  /**
   * Set Google Apps Script Web App URL
   */
  setScriptUrl(url: string) {
    if (!url || !url.trim() || !url.startsWith('https://script.google.com')) {
      localStorage.removeItem(STORAGE_KEYS.SHEET_URL);
    } else {
      localStorage.setItem(STORAGE_KEYS.SHEET_URL, url.trim());
    }
  },

  /**
   * Check if Admin is currently authenticated in this browser session
   */
  isAdminAuthenticated(): boolean {
    return localStorage.getItem(STORAGE_KEYS.ADMIN_AUTH) === 'true';
  },

  /**
   * Set Admin session authentication
   */
  setAdminAuthenticated(val: boolean, adminUser?: { email: string; name?: string; picture?: string }) {
    if (val) {
      localStorage.setItem(STORAGE_KEYS.ADMIN_AUTH, 'true');
      if (adminUser) {
        localStorage.setItem('student_portal_admin_user', JSON.stringify(adminUser));
      }
    } else {
      localStorage.removeItem(STORAGE_KEYS.ADMIN_AUTH);
      localStorage.removeItem('student_portal_admin_user');
    }
  },

  /**
   * Get authenticated Admin user details
   */
  getAdminUser(): { email: string; name?: string; picture?: string } | null {
    try {
      const raw = localStorage.getItem('student_portal_admin_user');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  /**
   * Get primary administrator email securely configured in environment
   */
  getPrimaryAdminEmail(): string {
    return ((import.meta.env.VITE_ADMIN_EMAIL as string) || '').toLowerCase().trim();
  },

  /**
   * Check if an email matches the primary administrator configured in environment
   */
  isPrimaryAdminEmail(email: string): boolean {
    const primary = this.getPrimaryAdminEmail();
    if (!primary) return false;
    return (email || '').toLowerCase().trim() === primary;
  },

  /**
   * Check if an email is authorized to access the Admin Portal
   */
  isAuthorizedAdminEmail(email: string): boolean {
    const raw = (email || '').toLowerCase().trim();
    if (!raw) return false;
    const allowed: string[] = [];
    const envAdmin = this.getPrimaryAdminEmail();
    if (envAdmin) allowed.push(envAdmin);
    const envAdminList = (import.meta.env.VITE_ADMIN_EMAILS as string) || '';
    if (envAdminList) {
      envAdminList.split(',').forEach((e) => allowed.push(e.trim().toLowerCase()));
    }
    return allowed.includes(raw);
  },

  _cachedLogs: [] as LoginLog[],
  _deletedRequestIds: new Set<string>(),
  _cachedBlockedUsers: null as BlockedUser[] | null,
  _lastBlockedUsersFetch: 0,

  /**
   * Retrieve all Login Logs (in-memory, direct synced with Google Sheet, no localStorage)
   */
  getLogs(): LoginLog[] {
    // Purge any legacy logs from localStorage
    if (localStorage.getItem(STORAGE_KEYS.LOGS)) {
      localStorage.removeItem(STORAGE_KEYS.LOGS);
    }
    return this._cachedLogs || [];
  },

  async fetchLiveFromSheet(): Promise<{
    success: boolean;
    logs: LoginLog[];
    requests: ChangeRequest[];
    settings: PortalSettings;
    notificationRows?: unknown[][];
    error?: string;
  }> {
    const scriptUrl = this.getScriptUrl();

    try {
      const fullUrl = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}spreadsheetId=${ADMIN_SPREADSHEET_ID}`;
      const response = await fetch(fullUrl);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const json = await response.json();
      if (!json.success || !json.data) {
        throw new Error(json.error || 'Invalid API response format');
      }

      const rawData = json.data;

      // 1. Parse Logs from sheet
      const parsedLogs = parseLoginLogRows(
        Array.isArray(rawData.logs) ? rawData.logs : [],
        (email) => this.isAuthorizedAdminEmail(email)
      );

      // Keep directly in-memory cache, do NOT store logs in localStorage
      this._cachedLogs = parsedLogs;
      localStorage.removeItem(STORAGE_KEYS.LOGS);

      // 2. Parse Change Requests from sheet
      let parsedRequests: ChangeRequest[] = [];
      if (Array.isArray(rawData.requests) && rawData.requests.length > 1) {
        for (let i = 1; i < rawData.requests.length; i++) {
          const row = rawData.requests[i];
          if (!row || !row[0]) continue;
          parsedRequests.push({
            id: String(row[0]),
            submitted_at: row[1] ? new Date(row[1]).toISOString() : new Date().toISOString(),
            student_usn: String(row[2] || ''),
            student_name: String(row[3] || ''),
            field_name: String(row[4] || ''),
            old_value: String(row[5] || ''),
            new_value: String(row[6] || ''),
            reason: String(row[7] || ''),
            status: (String(row[8] || 'PENDING').toUpperCase() as any),
            admin_note: row[9] ? String(row[9]) : '',
          });
        }
        parsedRequests.reverse();
      }

      // Always store sheet requests (and filter any demo requests and deleted requests)
      parsedRequests = parsedRequests.filter(
        (r) => !r.id.startsWith('req-0') && !this._deletedRequestIds.has(r.id)
      );
      localStorage.setItem(STORAGE_KEYS.REQUESTS, JSON.stringify(parsedRequests));

      // 3. Parse Settings from sheet
      const currentSettings = this.getPortalSettings();
      if (Array.isArray(rawData.settings) && rawData.settings.length > 0) {
        for (const row of rawData.settings) {
          if (!row || !row[0]) continue;
          applySettingKeyValue(currentSettings, row[0], row[1]);
        }
        localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(currentSettings));
        this._lastSettingsFetch = Date.now();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('portal_settings_changed', { detail: currentSettings }));
        }
      }

      // 3b. Parse Portal Sections visibility from sheet if returned
      if (Array.isArray(rawData.sections) && rawData.sections.length > 0) {
        const parsedSections = parsePortalSectionsRows(rawData.sections, false);
        if (parsedSections) {
          const prevSections = this.getPortalSections();
          this.setPortalSections(
            parsedSections,
            !arePortalSectionsEqual(prevSections, parsedSections)
          );
        }
      }

      if (Array.isArray(rawData.blocked)) {
        this.setBlockedUsers(this.reconcileBlockedUsers(parseBlockedUserRows(rawData.blocked,false) || []),false);
      }
      return {
        success: true,
        notificationRows:rawData.notifications,
        logs: parsedLogs,
        requests: parsedRequests,
        settings: currentSettings,
      };
    } catch (err: any) {

      return {
        success: false,
        logs: this.getLogs(),
        requests: this.getChangeRequests(),
        settings: this.getPortalSettings(),
        error: err?.message || 'Failed to fetch database records',
      };
    }
  },

  /**
   * Record a new student login event (directly synced to Google Sheet, no localStorage)
   */
  async recordLog(data: {
    email: string;
    student_name?: string;
    usn?: string;
    status: 'SUCCESS' | 'DENIED' | 'BLOCKED';
    reason?: string;
  }): Promise<LoginLog | null> {
    // NEVER record logs for administrator or admin inspection actions
    if (this.isAuthorizedAdminEmail(data.email) || (data.reason && data.reason.includes('Admin'))) {
      return null;
    }

    const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : 'Unknown';
    let device = 'Web Browser';
    if (userAgent.includes('Mobile')) device = 'Mobile Device';
    else if (userAgent.includes('Macintosh')) device = 'macOS';
    else if (userAgent.includes('Windows')) device = 'Windows PC';
    else if (userAgent.includes('Linux')) device = 'Linux PC';

    const newLog: LoginLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      timestamp: new Date().toISOString(),
      student_name: data.student_name || 'Unknown User',
      email: data.email,
      usn: data.usn || 'N/A',
      status: data.status,
      device,
      reason: data.reason || (data.status === 'DENIED' ? 'Unauthorized email account' : ''),
    };

    // Update in-memory cache
    if (!this._cachedLogs) this._cachedLogs = [];
    this._cachedLogs.unshift(newLog);

    // Keep localStorage free of login logs
    localStorage.removeItem(STORAGE_KEYS.LOGS);

    // Directly sync log to Google Apps Script Web App in the background (fire-and-forget)
    this.postToScript({
      action: 'ADD_LOG',
      log: newLog,
    }).catch((err) => {
      console.warn('Could not sync log to Google Sheet Web App:', err);
    });

    return newLog;
  },

  async postToScript(payload: Record<string, any>): Promise<{ success: boolean; data?: any; error?: string }> {
    try {
      const response = await fetch('/api/admin-proxy', {method:'POST',body:JSON.stringify(payload)});
      const data = await response.json();
      return {success:data.success === true,data,error:data.error};
    } catch {
      return {success:false,error:'Save unconfirmed. Refresh before retrying.'};
    }
  },
  clearLogs() {
    this._cachedLogs = [];
    localStorage.removeItem(STORAGE_KEYS.LOGS);
  },

  /**
   * Load recently blocked users buffer to prevent CDN cache overwrites
   */
  getRecentlyBlocked(): Record<string, { blockedUser: BlockedUser; timestamp: number }> {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.RECENTLY_BLOCKED);
      if (raw) return JSON.parse(raw);
    } catch {}
    return {};
  },

  saveRecentlyBlocked(data: Record<string, { blockedUser: BlockedUser; timestamp: number }>): void {
    try {
      localStorage.setItem(STORAGE_KEYS.RECENTLY_BLOCKED, JSON.stringify(data));
    } catch {}
  },

  /**
   * Load recently unblocked user IDs buffer to prevent CDN cache resurrection
   */
  getRecentlyUnblocked(): Record<string, number> {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.RECENTLY_UNBLOCKED);
      if (raw) return JSON.parse(raw);
    } catch {}
    return {};
  },

  saveRecentlyUnblocked(data: Record<string, number>): void {
    try {
      localStorage.setItem(STORAGE_KEYS.RECENTLY_UNBLOCKED, JSON.stringify(data));
    } catch {}
  },

  /**
   * Reconcile remote blocked users list with recent local admin actions
   */
  reconcileBlockedUsers(remoteList: BlockedUser[]): BlockedUser[] {
    const now = Date.now();
    const recentlyBlocked = this.getRecentlyBlocked();
    const recentlyUnblocked = this.getRecentlyUnblocked();

    for (const [k, v] of Object.entries(recentlyBlocked)) {
      if (now - v.timestamp > RECONCILIATION_TTL_MS) {
        delete recentlyBlocked[k];
      }
    }
    for (const [k, ts] of Object.entries(recentlyUnblocked)) {
      if (now - ts > RECONCILIATION_TTL_MS) {
        delete recentlyUnblocked[k];
      }
    }

    const workingMap = new Map<string, BlockedUser>();
    for (const item of remoteList) {
      const cleanKey = normalizeIdentifier(item.userId || '');
      if (!cleanKey) continue;
      if (recentlyUnblocked[cleanKey]) continue;
      workingMap.set(cleanKey, item);
    }

    for (const [cleanKey, record] of Object.entries(recentlyBlocked)) {
      if (!workingMap.has(cleanKey)) {
        workingMap.set(cleanKey, record.blockedUser);
      }
    }

    this.saveRecentlyBlocked(recentlyBlocked);
    this.saveRecentlyUnblocked(recentlyUnblocked);

    return Array.from(workingMap.values());
  },

  /**
   * Get all Blocked Users from memory or localStorage
   */
  getBlockedUsers(): BlockedUser[] {
    if (this._cachedBlockedUsers) return this._cachedBlockedUsers;
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.BLOCKED_USERS);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          this._cachedBlockedUsers = parsed;
          return parsed;
        }
      }
    } catch (e) {
      console.warn('Error reading blocked users from localStorage:', e);
    }
    return [];
  },

  /**
   * Save Blocked Users to memory and localStorage
   */
  setBlockedUsers(list: BlockedUser[], emitEvent = false): void {
    this._cachedBlockedUsers = list;
    this._lastBlockedUsersFetch = Date.now();
    try {
      localStorage.setItem(STORAGE_KEYS.BLOCKED_USERS, JSON.stringify(list));
    } catch (e) {
      console.warn('Error saving blocked users to localStorage:', e);
    }
    if (emitEvent && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('portal_blocked_users_changed', { detail: list }));
    }
  },

  /**
   * Check if student identifiers match any entry in the blocked users list
   */
  checkIfStudentIsBlocked(identifiers: (string | undefined | null)[]): BlockedUser | null {
    const searchSet = new Set<string>();
    for (const id of identifiers) {
      if (!id || typeof id !== 'string') continue;
      const norm = normalizeIdentifier(id);
      if (INVALID_IDENTIFIERS.has(norm)) continue;
      searchSet.add(norm);
    }
    if (searchSet.size === 0) return null;

    const blockedList = this.getBlockedUsers();
    for (const b of blockedList) {
      const bId = normalizeIdentifier(b.userId || '');
      if (INVALID_IDENTIFIERS.has(bId)) continue;
      if (searchSet.has(bId)) {
        return b;
      }
    }
    return null;
  },

  /**
   * Check if a single identifier is blocked
   */
  isUserBlocked(identifier: string): boolean {
    return Boolean(this.checkIfStudentIsBlocked([identifier]));
  },

  /**
   * Fetch live blocked users list from 'blocked users' tab via Apps Script & GViz CSV
   */
  async fetchBlockedUsers(force = false): Promise<BlockedUser[]> {
    const now = Date.now();
    if (!force && this._cachedBlockedUsers && now - this._lastBlockedUsersFetch < 4000) {
      return this._cachedBlockedUsers;
    }

    const adminSheetId = ADMIN_SPREADSHEET_ID;
    const scriptUrl = this.getScriptUrl();

    if (scriptUrl) {
      const endpoints = [scriptUrl+'?action=GET_BLOCKED_USERS&spreadsheetId='+adminSheetId];

      for (const endpoint of endpoints) {
        try {
          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 3500);
          const response = await fetch(endpoint, { signal: ctrl.signal });
          clearTimeout(tid);

          if (response.ok) {
            const json = await response.json();
            if (json.success && Array.isArray(json.blocked)) {
              const parsed = parseBlockedUserRows(json.blocked, false) || [];
              const reconciled = this.reconcileBlockedUsers(parsed);
              this.setBlockedUsers(reconciled, false);
              return reconciled;
            }
          }
        } catch {
          // Try next endpoint / GViz fallback
        }
      }
    }

    // 3. Fallback: local cache with reconciliation
    const current = this.getBlockedUsers();
    const reconciled = this.reconcileBlockedUsers(current);
    if (reconciled.length !== current.length) {
      this.setBlockedUsers(reconciled, false);
    }
    return reconciled;
  },

  /**
   * Block a user (stored in 'blocked users' tab of Admin Google Sheet)
   */
  async blockUser(data: {
    userId: string;
    studentName?: string;
    email?: string;
    reason?: string;
    blockedBy?: string;
  }): Promise<{ success: boolean; data?: BlockedUser; error?: string }> {
    const cleanId = (data.userId || '').trim();
    if (!cleanId) {
      return { success: false, error: 'User ID is required.' };
    }
    const cleanKey = normalizeIdentifier(cleanId);

    const newBlocked: BlockedUser = {
      timestamp: new Date().toISOString(),
      userId: cleanId,
      studentName: data.studentName?.trim() || undefined,
      reason: data.reason?.trim() || 'Blocked by administrator',
      blockedBy: data.blockedBy?.trim() || this.getAdminUser()?.email || 'Administrator',
    };

    const prevRecentlyBlocked = this.getRecentlyBlocked();
    const prevRecentlyUnblocked = this.getRecentlyUnblocked();

    const recentlyBlocked = { ...prevRecentlyBlocked };
    recentlyBlocked[cleanKey] = { blockedUser: newBlocked, timestamp: Date.now() };
    this.saveRecentlyBlocked(recentlyBlocked);

    const recentlyUnblocked = { ...prevRecentlyUnblocked };
    delete recentlyUnblocked[cleanKey];
    if (data.email) {
      delete recentlyUnblocked[normalizeIdentifier(data.email)];
    }
    this.saveRecentlyUnblocked(recentlyUnblocked);

    const current = this.getBlockedUsers();
    const emailKey = data.email ? normalizeIdentifier(data.email) : '';
    const updated = [
      newBlocked,
      ...current.filter((b) => {
        const bKey = normalizeIdentifier(b.userId || '');
        return bKey !== cleanKey && (!emailKey || bKey !== emailKey);
      }),
    ];
    this.setBlockedUsers(updated, true);

    const scriptUrl = this.getScriptUrl();
    if (!scriptUrl && import.meta.env.DEV) {
      return { success: true, data: newBlocked };
    }

    const res = await this.postToScript({
      action: 'BLOCK_USER',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      userId: cleanId,
      email: data.email?.trim() || undefined,
      studentName: newBlocked.studentName,
      reason: newBlocked.reason,
      blockedBy: newBlocked.blockedBy,
      timestamp: newBlocked.timestamp,
    });
    if (!res.success) {
      this.saveRecentlyBlocked(prevRecentlyBlocked);
      this.saveRecentlyUnblocked(prevRecentlyUnblocked);
      this.setBlockedUsers(current, true);
      return { success: false, error: res.error || 'Failed to update user block status.' };
    }
    return { success: true, data: newBlocked };
  },

  /**
   * Unblock a user (removes matching rows from 'blocked users' tab)
   */
  async unblockUser(userId: string, altIds?: string[]): Promise<{ success: boolean; error?: string }> {
    const cleanId = (userId || '').trim();
    if (!cleanId) return { success: false, error: 'User ID is required' };

    const allIds = [cleanId, ...(altIds || [])].map((id) => (id || '').trim()).filter(Boolean);
    const matchSet = new Set(allIds.map(normalizeIdentifier).filter((k) => !INVALID_IDENTIFIERS.has(k)));

    const prevRecentlyUnblocked = this.getRecentlyUnblocked();
    const prevRecentlyBlocked = this.getRecentlyBlocked();
    const recentlyUnblocked = { ...prevRecentlyUnblocked };
    const recentlyBlocked = { ...prevRecentlyBlocked };
    const now = Date.now();
    for (const key of matchSet) {
      recentlyUnblocked[key] = now;
      delete recentlyBlocked[key];
    }
    this.saveRecentlyUnblocked(recentlyUnblocked);
    this.saveRecentlyBlocked(recentlyBlocked);

    const current = this.getBlockedUsers();
    const updated = current.filter((b) => !matchSet.has(normalizeIdentifier(b.userId || '')));
    this.setBlockedUsers(updated, true);

    const scriptUrl = this.getScriptUrl();
    if (!scriptUrl && import.meta.env.DEV) {
      return { success: true };
    }

    const res = await this.postToScript({
      action: 'UNBLOCK_USER',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      userId: cleanId,
      altIds: allIds,
    });
    if (!res.success) {
      this.saveRecentlyUnblocked(prevRecentlyUnblocked);
      this.saveRecentlyBlocked(prevRecentlyBlocked);
      this.setBlockedUsers(current, true);
    }
    return { success: res.success, error: res.error };
  },

  /**
   * Retrieve all Change Requests (filtering legacy demo requests)
   */
  getChangeRequests(): ChangeRequest[] {
    const raw = localStorage.getItem(STORAGE_KEYS.REQUESTS);
    if (!raw) return [];
    try {
      const parsed: ChangeRequest[] = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((r) => !r.id.startsWith('req-0'));
    } catch {
      return [];
    }
  },

  /**
   * Purge all unnecessary and demo items from browser localStorage immediately
   */
  purgeDemoData() {
    cleanupUnnecessaryStorage();
  },

  /**
   * Submit a student change request
   */
  async submitChangeRequest(data: {
    student_usn: string;
    student_name: string;
    field_name: string;
    old_value: string;
    new_value: string;
    reason?: string;
  }): Promise<ChangeRequest> {
    const safeNewValue =
      data.new_value.startsWith('+') || data.new_value.startsWith('=')
        ? `'${data.new_value}`
        : data.new_value;
    const safeOldValue =
      data.old_value && (data.old_value.startsWith('+') || data.old_value.startsWith('='))
        ? `'${data.old_value}`
        : data.old_value;

    const newReq: ChangeRequest = {
      id: `req-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      submitted_at: new Date().toISOString(),
      status: 'PENDING',
      ...data,
      old_value: safeOldValue,
      new_value: safeNewValue,
    };

    const result = await this.postToScript({action:'ADD_REQUEST',request:newReq});
    if (!result.success) throw new Error(result.error);
    localStorage.setItem(STORAGE_KEYS.REQUESTS, JSON.stringify([newReq,...this.getChangeRequests()]));

    return newReq;
  },

  /**
   * Submit multiple field change requests in one batch (used by Edit Profile modal)
   */
  async submitChangeRequestsBatch(
    items: Array<{
      student_usn: string;
      student_name: string;
      field_name: string;
      old_value: string;
      new_value: string;
      reason?: string;
    }>
  ): Promise<{ success: boolean; requests: ChangeRequest[]; error?: string }> {
    if (!items || items.length === 0) {
      return { success: true, requests: [] };
    }

    const baseTs = Date.now();
    const created: ChangeRequest[] = items.map((data, idx) => {
      const safeNewValue =
        data.new_value.startsWith('+') || data.new_value.startsWith('=')
          ? `'${data.new_value}`
          : data.new_value;
      const safeOldValue =
        data.old_value && (data.old_value.startsWith('+') || data.old_value.startsWith('='))
          ? `'${data.old_value}`
          : data.old_value || 'NA';

      return {
        id: `req-${baseTs}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        submitted_at: new Date(baseTs + idx).toISOString(),
        student_usn: data.student_usn.trim().toUpperCase(),
        student_name: data.student_name.trim(),
        field_name: data.field_name.trim(),
        old_value: safeOldValue,
        new_value: safeNewValue,
        reason: data.reason?.trim() || '',
        status: 'PENDING',
        admin_note: '',
      };
    });

    const list = this.getChangeRequests();

    const res = await this.postToScript({
      action: 'ADD_REQUESTS_BATCH',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      requests: created,
    });

    if (res.success) {
      localStorage.setItem(STORAGE_KEYS.REQUESTS, JSON.stringify([...created,...list]));
      return {success:true,requests:created};
    }

    return { success: false, requests: created, error: res.error || 'Could not submit change requests.' };
  },

  /**
   * Fetch live change requests belonging to a specific student USN
   */
  async fetchStudentChangeRequests(usn: string): Promise<ChangeRequest[]> {
    const cleanUsn = usn.trim().toUpperCase();
    if (!cleanUsn) return [];

    // Path 2: Apps Script GET_STUDENT_REQUESTS
    const scriptUrl = this.getScriptUrl();
    if (scriptUrl) {
      try {
        const qs = `action=GET_STUDENT_REQUESTS&usn=${encodeURIComponent(cleanUsn)}&spreadsheetId=${encodeURIComponent(ADMIN_SPREADSHEET_ID)}`;
        const r = await fetch(`${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}${qs}`, { cache: 'no-store' });
        if (r.ok) {
          const json = await r.json();
          if (json?.success && Array.isArray(json.requests)) {
            return json.requests;
          }
        }
      } catch {}
    }

    return this.getChangeRequests().filter(
      (r) => (r.student_usn || '').trim().toUpperCase() === cleanUsn
    );
  },

  /**
   * Approve a student change request: updates the Profile or Semester Marks Google Sheet and marks status APPROVED.
   */
  async approveChangeRequest(
    req: ChangeRequest,
    admin_note?: string
  ): Promise<{
    success: boolean;
    profileUpdated?: boolean;
    marksUpdated?: boolean;
    sheetUpdated?: boolean;
    semester?: number;
    sheetName?: string;
    error?: string;
  }> {
    const cleanNote = admin_note?.trim() || 'Approved by Administrator';
    const marksSemMatch = String(req.field_name || '')
      .trim()
      .match(/^marks\s*\|\s*sem\s*(\d+)\s*\|/i);
    const marksSemester = marksSemMatch ? parseInt(marksSemMatch[1], 10) : 0;
    const semesterSpreadsheetId =
      marksSemester > 0 ? SEMESTER_SHEETS_CONFIG[marksSemester]?.spreadsheetId || '' : '';

    const payload = {
      action: 'APPROVE_CHANGE_REQUEST',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      profileSpreadsheetId: PROFILE_SPREADSHEET_ID,
      semesterSpreadsheetId,
      id: req.id,
      student_usn: req.student_usn,
      field_name: req.field_name,
      new_value: req.new_value,
      status: 'APPROVED',
      admin_note: cleanNote,
    };

    let res = await this.postToScript(payload);
    let profileUpdated = Boolean(res.data?.profileUpdated);
    let marksUpdated = Boolean(res.data?.marksUpdated);
    let sheetUpdated = Boolean(res.data?.sheetUpdated || profileUpdated || marksUpdated);
    let updatedSheetName: string | undefined = res.data?.sheetName || undefined;

    if (res.success) {
      const list = this.getChangeRequests();
      const updated = list.map((item) =>
        item.id === req.id ? { ...item, status: 'APPROVED' as const, admin_note: cleanNote } : item
      );
      localStorage.setItem(STORAGE_KEYS.REQUESTS, JSON.stringify(updated));
      if (marksSemester > 0) {
        marksService.clearCache(marksSemester);
      } else {
        try {
          sessionStorage.removeItem('student_portal_profile_cache');
        } catch {}
      }
      return {
        success: true,
        profileUpdated,
        marksUpdated,
        sheetUpdated,
        semester: marksSemester > 0 ? marksSemester : undefined,
        sheetName: updatedSheetName,
      };
    }

    return { success: false, error: res.error || 'Could not approve change request.' };
  },

  /**
   * Reject a student change request without modifying the Profile Google Sheet.
   */
  async rejectChangeRequest(
    req: ChangeRequest,
    admin_note?: string
  ): Promise<{ success: boolean; error?: string }> {
    const cleanNote = admin_note?.trim() || 'Rejected by Administrator';
    let res = await this.postToScript({
      action: 'REJECT_CHANGE_REQUEST',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      id: req.id,
      status: 'REJECTED',
      admin_note: cleanNote,
    });

    if (res.success) {
      const list = this.getChangeRequests();
      const updated = list.map((item) =>
        item.id === req.id ? { ...item, status: 'REJECTED' as const, admin_note: cleanNote } : item
      );
      localStorage.setItem(STORAGE_KEYS.REQUESTS, JSON.stringify(updated));
      return { success: true };
    }

    return { success: false, error: res.error || 'Could not reject change request.' };
  },

  /**
   * Complete / Dismiss a Change Request (removes it from the pending list and deletes from Google Sheet)
   */
  async deleteChangeRequest(id: string): Promise<boolean> {
    if (!(await this.postToScript({action:'DELETE_REQUEST',id})).success) return false;
    this._deletedRequestIds.add(id);
    const list = this.getChangeRequests();
    const updated = list.filter((r) => r.id !== id);
    localStorage.setItem(STORAGE_KEYS.REQUESTS, JSON.stringify(updated));

    return true;
  },

  /**
   * Update Change Request Status (Approve / Reject)
   */
  async updateChangeRequestStatus(
    id: string,
    status: 'APPROVED' | 'REJECTED',
    admin_note?: string
  ): Promise<boolean> {
    const list = this.getChangeRequests();
    const req = list.find((r) => r.id === id);
    if (!req) return false;

    if (!(await this.postToScript({action:'UPDATE_REQUEST',id,status,admin_note})).success) return false;
    req.status = status;
    if (admin_note) req.admin_note = admin_note;
    localStorage.setItem(STORAGE_KEYS.REQUESTS, JSON.stringify(list));

    return true;
  },

  /**
   * Sync newly added exam date to Google Apps Script Web App
   */
  async addExamDateToSheet(exam: any): Promise<{ success: boolean; error?: string }> {
    const scriptUrl = this.getExamDatesScriptUrl();
    if (!scriptUrl) return { success: false, error: 'Google Apps Script Web App URL is not configured' };
    const payload = {
      action: 'ADD_EXAM_DATE',
      spreadsheetId: EXAM_DATES_SPREADSHEET_ID,
      exam,
    };
    return this.postToScript(payload);
  },

  /**
   * Update existing exam date in Google Apps Script Web App
   */
  async updateExamDateInSheet(originalExam: any, updatedExam: any): Promise<{ success: boolean; error?: string }> {
    const scriptUrl = this.getExamDatesScriptUrl();
    if (!scriptUrl) return { success: false, error: 'Google Apps Script Web App URL is not configured' };
    const payload = {
      action: 'UPDATE_EXAM_DATE',
      spreadsheetId: EXAM_DATES_SPREADSHEET_ID,
      originalSemester: originalExam?.semester,
      originalSubjectCode: originalExam?.subjectCode,
      originalExamType: originalExam?.examType,
      originalDate: originalExam?.date,
      exam: updatedExam,
    };
    return this.postToScript(payload);
  },

  /**
   * Delete exam date from Google Apps Script Web App
   */
  async deleteExamDateFromSheet(id: string, exam?: any): Promise<{ success: boolean; error?: string }> {
    const scriptUrl = this.getExamDatesScriptUrl();
    if (!scriptUrl) return { success: false, error: 'Google Apps Script Web App URL is not configured' };
    const payload = {
      action: 'DELETE_EXAM_DATE',
      spreadsheetId: EXAM_DATES_SPREADSHEET_ID,
      examId: id,
      subjectCode: exam?.subjectCode,
      semester: exam?.semester,
      date: exam?.date,
    };
    return this.postToScript(payload);
  },

  /**
   * Save Academic Calendar events for a specific semester tab (Sem-1 .. Sem-8)
   */
  async saveAcademicCalendarToSheet(
    semester: number,
    events: Array<{
      id: string;
      date: string;
      endDate?: string;
      title: string;
      category: string;
      description?: string;
    }>
  ): Promise<{ success: boolean; error?: string }> {
    const cleanEvents = events.map((e) => ({
      id: e.id,
      date: e.date,
      endDate: e.endDate || '',
      title: e.title,
      category: e.category || 'Academic',
      description: e.description || '',
    }));

    const payload = {
      action: 'SAVE_ACADEMIC_CALENDAR',
      spreadsheetId: ACADEMIC_CALENDAR_SPREADSHEET_ID,
      semester,
      events: cleanEvents,
    };

    return this.postToScript(payload);
  },

  /**
   * Save Faculty Directory records for a specific semester tab (Sem-1 .. Sem-8)
   */
  async saveFacultyDirectoryToSheet(
    semester: number,
    faculty: Array<{
      id: string;
      name: string;
      subject: string;
      contactNumber: string;
      seatingRoom: string;
      batch: string;
    }>
  ): Promise<{ success: boolean; error?: string }> {
    const cleanFaculty = faculty.map((f) => ({
      id: f.id,
      name: f.name.trim(),
      subject: f.subject.trim(),
      contactNumber: f.contactNumber.trim(),
      seatingRoom: f.seatingRoom.trim(),
      batch: f.batch.trim(),
    }));

    const payload = {
      action: 'SAVE_FACULTY_DIRECTORY',
      spreadsheetId: FACULTY_DIRECTORY_SPREADSHEET_ID,
      semester,
      faculty: cleanFaculty,
    };

    return this.postToScript(payload);
  },

  /**
   * Save Exam Seating entries for a specific semester tab (`Sem-1` .. `Sem-8`)
   */
  async saveExamSeatingToSheet(
    semester: number,
    entries: any[],
    mergeMode: 'merge_by_exam' | 'replace_all' = 'merge_by_exam'
  ): Promise<{ success: boolean; count?: number; error?: string }> {
    const payload = {
      action: 'SAVE_EXAM_SEATING',
      spreadsheetId: SEATING_SPREADSHEET_ID,
      semester,
      entries,
      mergeMode,
    };

    return this.postToScript(payload);
  },

  /**
   * Save Assignments & Deadlines for a specific semester tab (`Sem-1` .. `Sem-8`)
   */
  async saveAssignmentsToSheet(
    semester: number,
    assignments: Array<{
      id: string;
      name: string;
      deadline: string;
      subject: string;
      details?: string;
      documentRef?: string;
    }>
  ): Promise<{ success: boolean; error?: string }> {
    const cleanAssignments = assignments.map((a) => ({
      id: a.id,
      name: a.name.trim(),
      deadline: a.deadline.trim(),
      subject: a.subject.trim(),
      details: (a.details || '').trim(),
      documentRef: (a.documentRef || '').trim(),
    }));

    const payload = {
      action: 'SAVE_ASSIGNMENTS',
      spreadsheetId: ASSIGNMENTS_SPREADSHEET_ID,
      semester,
      assignments: cleanAssignments,
    };

    return this.postToScript(payload);
  },

  /**
   * Save Events & Competitions to the dedicated Google Sheet
   */
  async saveEventsToSheet(
    events: Array<{
      id: string;
      title: string;
      date: string;
      timing: string;
      description: string;
      link?: string;
      contact?: string;
    }>
  ): Promise<{ success: boolean; error?: string }> {
    const cleanEvents = events.map((e) => ({
      id: e.id,
      title: e.title,
      date: e.date,
      timing: e.timing || '',
      description: e.description || '',
      link: e.link || '',
      contact: e.contact || '',
    }));

    const payload = {
      action: 'SAVE_EVENTS',
      spreadsheetId: EVENTS_SPREADSHEET_ID,
      events: cleanEvents,
    };

    return this.postToScript(payload);
  },

  /**
   * Sync updated timetable schedule to Google Apps Script Web App
   */
  async saveTimetableToSheet(semester: number, schedule: any[]): Promise<{ success: boolean; error?: string }> {
    const scriptUrl = this.getTimetableScriptUrl();
    if (!scriptUrl) return { success: false, error: 'Google Apps Script Web App URL is not configured' };
    const payload = {
      action: 'SAVE_TIMETABLE',
      semester,
      spreadsheetId: TIMETABLE_SPREADSHEET_ID,
      schedule,
    };
    return this.postToScript(payload);
  },

  _lastSettingsFetch: 0,

  /**
   * Fetch live portal settings directly from Google Apps Script Web App
   */
  async fetchLiveSettings(forceRefresh = false): Promise<PortalSettings> {
    const cached = this.getPortalSettings();
    const now = Date.now();
    // If recently set by admin action, respect the local setting for the cooldown window
    if (this._lastSettingsFetch && this._lastSettingsFetch > now) {
      return cached;
    }
    // Cache for 2 seconds unless forced, ensuring real-time instant status updates
    if (!forceRefresh && this._lastSettingsFetch && now - this._lastSettingsFetch < 2000) {
      return cached;
    }

    const scriptUrl = this.getScriptUrl();
    const adminSheetId = ADMIN_SPREADSHEET_ID;

    // Fast-path 2: Apps Script Web App
    if (!scriptUrl) return cached;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);
      const settingsUrl = `${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}action=SETTINGS&spreadsheetId=${encodeURIComponent(adminSheetId)}`;
      const response = await fetch(settingsUrl, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (!response.ok) return cached;
      const json = await response.json();
      const rawSettings = json.settings || (json.data && json.data.settings);
      if (Array.isArray(rawSettings) && rawSettings.length > 0) {
        for (const row of rawSettings) {
          if (!row || !row[0]) continue;
          applySettingKeyValue(cached, row[0], row[1]);
        }
        localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(cached));
        this._lastSettingsFetch = now;
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('portal_settings_changed', { detail: cached }));
        }
      }
      return cached;
    } catch (err) {
      console.warn('Could not fetch live settings from Google Sheet:', err);
      return cached;
    }
  },

  /**
   * Retrieve Portal Settings (Lock status, maintenance message)
   */
  getPortalSettings(): PortalSettings {
    const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    const envAdmin = (import.meta.env.VITE_ADMIN_EMAIL as string) || '';
    const envAdminList = (import.meta.env.VITE_ADMIN_EMAILS as string) || '';
    const configuredAdmins: string[] = [
      ...(envAdmin ? [envAdmin.toLowerCase().trim()] : []),
      ...(envAdminList ? envAdminList.split(',').map((e) => e.trim().toLowerCase()) : []),
    ];

    if (!raw) {
      const defaultSettings: PortalSettings = {
        is_locked: false,
        lock_reason: 'System maintenance and grade synchronisation in progress.',
        allowed_admin_emails: configuredAdmins,
      };
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(defaultSettings));
      return defaultSettings;
    }
    try {
      return JSON.parse(raw);
    } catch {
      return {
        is_locked: false,
        lock_reason: 'System maintenance in progress.',
        allowed_admin_emails: configuredAdmins,
      };
    }
  },

  /**
   * Toggle or update Portal Lock
   */
  async setPortalLock(locked: boolean, reason?: string): Promise<PortalSettings> {
    const current = this.getPortalSettings();
    current.is_locked = locked;
    if (reason !== undefined) current.lock_reason = reason;
    if (locked) {
      current.locked_at = new Date().toISOString();
      current.locked_by = 'Administrator';
    } else {
      current.locked_at = undefined;
    }

    const result = await this.postToScript({action:'SET_LOCK',is_locked:locked,lock_reason:current.lock_reason || '',locked_at:current.locked_at});
    if (!result.success) throw new Error(result.error);
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(current));
    // Protect local setting from being immediately overwritten by stale Google Sheet data for 8 seconds
    this._lastSettingsFetch = Date.now() + 8000;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('portal_settings_changed', { detail: current }));
    }

    return current;
  },

  /**
   * Update active Current Semester (1-8) and Year in Admin Settings + Profile Google Sheet
   */
  async setCurrentSemester(
    semester: number,
    targetUsn: string = 'ALL'
  ): Promise<{
    success: boolean;
    semester: number;
    year: number;
    updatedCount?: number;
    profileSheetUpdated?: boolean;
    settings?: PortalSettings;
    error?: string;
  }> {
    const sem = Math.min(8, Math.max(1, Math.round(semester)));
    const year = Math.ceil(sem / 2);
    const cleanTarget = (targetUsn || 'ALL').trim().toUpperCase() || 'ALL';
    const isAll = cleanTarget === 'ALL';

    const current = this.getPortalSettings();
    if (isAll) {
      current.current_semester = sem;
    }

    const payload = {
      action: 'SET_CURRENT_SEMESTER',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      profileSpreadsheetId: PROFILE_SPREADSHEET_ID,
      semester: sem,
      targetUsn: cleanTarget,
    };

    const res = await this.postToScript(payload);
    if (!res.success) return {success:false,semester:sem,year,settings:this.getPortalSettings(),error:res.error};
    if (isAll) {
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(current));
      this._lastSettingsFetch = Date.now() + 8000;
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('portal_settings_changed', { detail: current }));
      }
    }

    if (res.success) {
      try {
        sessionStorage.removeItem('student_portal_profile_cache');
      } catch {}
      return {
        success: true,
        semester: sem,
        year,
        updatedCount: typeof res.data?.updatedCount === 'number' ? res.data.updatedCount : undefined,
        profileSheetUpdated: Boolean(res.data?.profileSheetUpdated),
        settings: current,
      };
    }

    return {
      success: false,
      semester: sem,
      year,
      settings: current,
      error: res.error || 'Could not update current semester in Google Sheets.',
    };
  },

  /**
   * Read the active Attendance Database scheme and configured sheet IDs/tabs
   */
  getAttendanceDatabaseConfig(): AttendanceDatabaseConfig {
    const s = this.getPortalSettings();
    const isLegacyTab = (t?: string) => !t || t === 'Sheet1';
    return {
      activeMode: normalizeAttendanceMode(s.attendance_sheet_mode),
      sources: {
        subject_lecture_total: {
          spreadsheetId: s.attendance_sheet_1_id || ATTENDANCE_SPREADSHEET_ID,
          sheetName: isLegacyTab(s.attendance_sheet_1_tab) ? 'TLN' : s.attendance_sheet_1_tab,
        },
        subject_total: {
          spreadsheetId: s.attendance_sheet_2_id || ATTENDANCE_SCHEME2_SPREADSHEET_ID || ATTENDANCE_SPREADSHEET_ID,
          sheetName: isLegacyTab(s.attendance_sheet_2_tab) ? 'TL' : s.attendance_sheet_2_tab,
        },
        total_only: {
          spreadsheetId: s.attendance_sheet_3_id || ATTENDANCE_SCHEME3_SPREADSHEET_ID || ATTENDANCE_SPREADSHEET_ID,
          sheetName: isLegacyTab(s.attendance_sheet_3_tab) ? 'T' : s.attendance_sheet_3_tab,
        },
      },
    };
  },

  /**
   * Switch active Attendance Database sheet mode (TLN / TL / T) & sync to Admin Settings Google Sheet
   */
  async setAttendanceDatabaseScheme(
    config: AttendanceDatabaseConfig
  ): Promise<{ success: boolean; settings: PortalSettings; error?: string }> {
    const current = this.getPortalSettings();
    const mode = normalizeAttendanceMode(config.activeMode);
    current.attendance_sheet_mode = mode;
    current.attendance_sheet_1_id = config.sources.subject_lecture_total.spreadsheetId.trim();
    current.attendance_sheet_1_tab = (config.sources.subject_lecture_total.sheetName || '').trim() || 'TLN';
    current.attendance_sheet_2_id = config.sources.subject_total.spreadsheetId.trim();
    current.attendance_sheet_2_tab = (config.sources.subject_total.sheetName || '').trim() || 'TL';
    current.attendance_sheet_3_id = config.sources.total_only.spreadsheetId.trim();
    current.attendance_sheet_3_tab = (config.sources.total_only.sheetName || '').trim() || 'T';

    const format = attendanceModeToShortFormat(mode);
    const payload = {
      action: 'SET_ATTENDANCE_SCHEME',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      format,
      mode,
    };

    const res = await this.postToScript(payload);
    if (!res.success) return {success:false,settings:this.getPortalSettings(),error:res.error};
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(current));
    this._lastSettingsFetch = Date.now() + 8000;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('portal_settings_changed', { detail: current }));
    }

    return { success: true, settings: current };
  },

  /**
   * Get Today's Schedule override status (auto | holiday | break)
   */
  getScheduleStatus(): {
    mode: ScheduleOverrideMode;
    holidayDate: string;
    resumeDate: string;
    reason: string;
  } {
    const s = this.getPortalSettings();
    const raw = (s.schedule_mode || 'auto').toLowerCase();
    return {
      mode: raw === 'holiday' || raw === 'break' ? raw : 'auto',
      holidayDate: s.schedule_holiday_date || '',
      resumeDate: s.schedule_resume_date || '',
      reason: s.schedule_reason || '',
    };
  },

  /**
   * Update Today's Schedule mode (Regular / Holiday Today / Semester Break),
   * sync to Admin Settings Google Sheet, and optionally record Holiday Today in Academic Calendar (Sem-N).
   */
  async setScheduleStatus(params: {
    mode: ScheduleOverrideMode;
    holidayDate?: string;
    resumeDate?: string;
    reason?: string;
    addToCalendar?: boolean;
    semester?: number;
  }): Promise<{
    success: boolean;
    calendarAdded?: boolean;
    settings: PortalSettings;
    error?: string;
  }> {
    const current = this.getPortalSettings();
    const mode: ScheduleOverrideMode =
      params.mode === 'holiday' || params.mode === 'break' ? params.mode : 'auto';
    const holidayDate = (params.holidayDate || '').trim();
    const resumeDate = (params.resumeDate || '').trim();
    const reason = (params.reason || '').trim();

    current.schedule_mode = mode;
    current.schedule_holiday_date = holidayDate;
    current.schedule_resume_date = resumeDate;
    current.schedule_reason = reason;

    const payload = {
      action: 'SET_SCHEDULE_STATUS',
      spreadsheetId: ADMIN_SPREADSHEET_ID,
      schedule_mode: mode,
      schedule_holiday_date: holidayDate,
      schedule_resume_date: resumeDate,
      schedule_reason: reason,
    };

    const res = await this.postToScript(payload);
    if (!res.success) return {success:false,settings:this.getPortalSettings(),error:res.error};
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(current));
    this._lastSettingsFetch = Date.now() + 8000;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('portal_settings_changed', { detail: current }));
    }

    let calendarAdded = false;
    if (mode === 'holiday' && params.addToCalendar && holidayDate) {
      try {
        const sem = params.semester || current.current_semester || 3;
        
        const calRes = await academicCalendarService.fetchSemesterCalendar(sem, true);
        const existing = calRes.success && calRes.data ? calRes.data : [];
        const holidayTitle = reason || 'Declared Holiday';
        const alreadyExists = existing.some(
          (ev) =>
            ev.date === holidayDate &&
            ev.category === 'Holiday' &&
            ev.title.trim().toLowerCase() === holidayTitle.toLowerCase()
        );
        const nextList = alreadyExists
          ? existing
          : [
              ...existing,
              {
                id: `cal-s${sem}-${Date.now()}`,
                semester: sem,
                date: holidayDate,
                endDate: '',
                title: holidayTitle,
                category: 'Holiday',
                description: 'Marked from Admin Schedule Override',
              },
            ];
        const saveCalRes = await this.saveAcademicCalendarToSheet(sem, nextList);
        if (saveCalRes.success) {
          academicCalendarService.clearCache(sem);
          calendarAdded = !alreadyExists;
        }
      } catch {
        // Non-fatal if calendar sync fails
      }
    }

    return { success: true, calendarAdded, settings: current };
  },

  _cachedPortalSections: null as PortalSectionsConfig | null,
  _lastPortalSectionsFetch: 0,

  /**
   * Read Portal Sections visibility config from memory or localStorage
   */
  getPortalSections(): PortalSectionsConfig {
    if (this._cachedPortalSections) return this._cachedPortalSections;
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.PORTAL_SECTIONS);
      if (raw) {
        const normalized = normalizePortalSections(JSON.parse(raw));
        this._cachedPortalSections = normalized;
        return normalized;
      }
    } catch {}
    const defaults = { ...DEFAULT_PORTAL_SECTIONS };
    this._cachedPortalSections = defaults;
    return defaults;
  },

  /**
   * Save Portal Sections visibility config locally and optionally emit change event
   */
  setPortalSections(
    sections: PortalSectionsConfig,
    emitEvent = true,
    cooldownMs = 0
  ): PortalSectionsConfig {
    const normalized = normalizePortalSections(sections);
    this._cachedPortalSections = normalized;
    this._lastPortalSectionsFetch = Date.now() + cooldownMs;
    try {
      localStorage.setItem(STORAGE_KEYS.PORTAL_SECTIONS, JSON.stringify(normalized));
    } catch (e) {
      console.warn('Error saving portal sections to localStorage:', e);
    }
    if (emitEvent && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('portal_sections_changed', { detail: normalized })
      );
    }
    return normalized;
  },

  /**
   * Fetch live Portal Sections visibility from 'PortalSections' tab via Apps Script & GViz CSV
   */
  async fetchPortalSections(force = false): Promise<PortalSectionsConfig> {
    const cached = this.getPortalSections();
    const now = Date.now();

    if (this._lastPortalSectionsFetch && this._lastPortalSectionsFetch > now) {
      return cached;
    }
    if (!force && this._lastPortalSectionsFetch && now - this._lastPortalSectionsFetch < 2000) {
      return cached;
    }

    const adminSheetId = ADMIN_SPREADSHEET_ID;
    const scriptUrl = this.getScriptUrl();

    if (scriptUrl) {
      const endpoints = [scriptUrl+'?action=GET_PORTAL_SECTIONS&spreadsheetId='+adminSheetId];
      for (const endpoint of endpoints) {
        try {
          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 3000);
          const response = await fetch(endpoint, { signal: ctrl.signal });
          clearTimeout(tid);

          if (response.ok) {
            const json = await response.json();
            if (json.success && Array.isArray(json.sections)) {
              const parsed = parsePortalSectionsRows(json.sections, false);
              if (parsed) {
                const changed = !arePortalSectionsEqual(cached, parsed);
                return this.setPortalSections(parsed, changed);
              }
            }
          }
        } catch {
          // Try next endpoint / GViz fallback
        }
      }
    }

    return cached;
  },

  /**
   * Persist updated Portal Sections visibility to 'PortalSections' tab in Admin Google Sheet
   */
  async savePortalSections(
    sections: PortalSectionsConfig
  ): Promise<{ success: boolean; data: PortalSectionsConfig; error?: string }> {
    const normalized = normalizePortalSections(sections);
    const adminEmail = this.getAdminUser()?.email || 'Administrator';

    const adminSheetId = ADMIN_SPREADSHEET_ID;

    const payload = {
      action: 'SET_PORTAL_SECTIONS',
      spreadsheetId: adminSheetId,
      sections: normalized,
      updatedBy: adminEmail,
    };

    const result = await this.postToScript(payload);
    const synced = result.success;
    if (synced) this.setPortalSections(normalized,true,8000);
    const lastError = result.error;

    return {
      success: synced,
      data: normalized,
      error: !synced ? lastError || 'Unable to save section settings to Google Sheets. Check Netlify environment variables.' : undefined,
    };
  },

  /**
   * Calculate aggregated Admin Dashboard stats
   */
  getAdminStats(passedLogs?: LoginLog[]): AdminStats {
    const logs = passedLogs || this.getLogs();
    const requests = this.getChangeRequests();
    const settings = this.getPortalSettings();

    const todayStr = new Date().toISOString().slice(0, 10);
    const todayLogs = logs.filter((l) => l.timestamp.startsWith(todayStr));
    const successfulLogins = logs.filter((l) => l.status === 'SUCCESS').length;
    const deniedLogins = logs.filter((l) => l.status === 'DENIED' || l.status === 'BLOCKED').length;
    const pendingRequests = requests.filter((r) => r.status === 'PENDING').length;

    return {
      total_logins: logs.length,
      today_logins: todayLogs.length,
      successful_logins: successfulLogins,
      denied_logins: deniedLogins,
      current_students_count: profileService.getAllLocal().length,
      pending_change_requests: pendingRequests,
      is_portal_locked: settings.is_locked,
      blocked_users_count: this.getBlockedUsers().length,
    };
  },

  /**
   * Fetch a student's idle-synced Drive activity log (.jsonl) via Apps Script
   */
  async fetchStudentActivityLogs(usn: string): Promise<{
    success: boolean;
    events: StudentActivityEvent[];
    lastUpdated?: string | null;
    error?: string;
  }> {
    const cleanUsn = usn.trim().toUpperCase();
    if (!cleanUsn) {
      return { success: false, events: [], error: 'Student USN is required.' };
    }

    const scriptUrl = this.getScriptUrl();
    if (!scriptUrl) {
      return { success: false, events: [], error: 'Backend endpoint not configured.' };
    }

    const tryFetch = async (url: string) => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 9000);
      try {
        const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
        if (!res.ok) return null;
        return await res.json();
      } catch {
        return null;
      } finally {
        clearTimeout(timeoutId);
      }
    };

    const query = `action=GET_ACTIVITY_LOGS&usn=${encodeURIComponent(cleanUsn)}&folderId=${encodeURIComponent(ACTIVITY_LOGS_DRIVE_FOLDER_ID)}&spreadsheetId=${encodeURIComponent(ADMIN_SPREADSHEET_ID)}`;
    let json = await tryFetch(`${scriptUrl}${scriptUrl.includes('?') ? '&' : '?'}${query}`);

    if (!json && typeof window !== 'undefined' && !window.location.hostname.includes('localhost')) {
      json = await tryFetch(`/.netlify/functions/admin-proxy?${query}`);
    }

    if (json && json.success) {
      return {
        success: true,
        events: Array.isArray(json.events) ? json.events : [],
        lastUpdated: json.lastUpdated || null,
      };
    }

    return {
      success: false,
      events: [],
      error: json?.error || 'Could not load student activity logs.',
    };
  },

  /**
   * Export logs as CSV format string
   */
  exportLogsCSV(passedLogs?: LoginLog[]): string {
    const logs = passedLogs || this.getLogs();
    const headers = ['ID', 'Timestamp', 'Student Name', 'USN', 'Email', 'Status', 'Device', 'Reason'];
    const rows = logs.map((l) => [
      `"${l.id}"`,
      `"${new Date(l.timestamp).toLocaleString()}"`,
      `"${l.student_name}"`,
      `"${l.usn}"`,
      `"${l.email}"`,
      `"${l.status}"`,
      `"${l.device || ''}"`,
      `"${l.reason || ''}"`,
    ]);
    return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  },
};
