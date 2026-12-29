import { portalFetch as fetch } from './portal';
import { ADMIN_SPREADSHEET_ID, FORMS_DRIVE_FOLDER_ID } from '../config/sheetsConfig';
import {
  FormResponsesData,
  FormsListResponse,
  FormStatus,
  PortalForm,
} from '../types/forms';

const CACHE_TTL_MS = 60 * 1000;
const PERSIST_TTL_MS = 10 * 60 * 1000;
const FORMS_LIST_LS_KEY = 'student_portal_forms_cache_list';
const FORMS_SINGLE_LS_PREFIX = 'student_portal_forms_cache_item_';

let studentFormsCache: { semester: number; data: PortalForm[]; ts: number } | null = null;
let adminFormsCache: { data: PortalForm[]; ts: number } | null = null;
let studentFormsInFlight: { key: string; promise: Promise<FormsListResponse> } | null = null;
const singleFormCache = new Map<string, { form: PortalForm; ts: number }>();

const ENDPOINT = '/api/admin-proxy';

function readPersisted<T>(key: string, maxAgeMs: number): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { data: T; ts: number };
    if (!parsed || typeof parsed.ts !== 'number' || Date.now() - parsed.ts > maxAgeMs) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

function writePersisted<T>(key: string, data: T): void {
  try {
    localStorage.setItem(key, JSON.stringify({ data, ts: Date.now() }));
  } catch {}
}

export const formsService = {
  clearCache(): void {
    studentFormsCache = null;
    adminFormsCache = null;
    studentFormsInFlight = null;
    singleFormCache.clear();
    try {
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith('student_portal_forms_cache')) {
          localStorage.removeItem(k);
        }
      }
    } catch {}
  },

  wasRecentlyFetched(semester: number, windowMs: number = 10000): boolean {
    return Boolean(
      studentFormsCache &&
        studentFormsCache.semester === semester &&
        Date.now() - studentFormsCache.ts < windowMs
    );
  },

  getCachedSingleForm(formId: string): PortalForm | null {
    const cleanId = (formId || '').trim();
    if (!cleanId) return null;
    const entry = singleFormCache.get(cleanId);
    if (entry && Date.now() - entry.ts < PERSIST_TTL_MS) return entry.form;
    const persisted = readPersisted<PortalForm>(`${FORMS_SINGLE_LS_PREFIX}${cleanId}`, PERSIST_TTL_MS);
    if (persisted) {
      singleFormCache.set(cleanId, { form: persisted, ts: Date.now() });
      return persisted;
    }
    return null;
  },

  seedSingleForm(formId: string, form: PortalForm): void {
    const cleanId = (formId || '').trim();
    if (!cleanId || !form) return;
    singleFormCache.set(cleanId, { form, ts: Date.now() });
    writePersisted(`${FORMS_SINGLE_LS_PREFIX}${cleanId}`, form);
  },

  getCachedStudentForms(semester: number): PortalForm[] | null {
    if (
      studentFormsCache &&
      studentFormsCache.semester === semester &&
      Date.now() - studentFormsCache.ts < CACHE_TTL_MS
    ) {
      return studentFormsCache.data;
    }
    const persisted = readPersisted<{ semester: number; forms: PortalForm[] }>(
      FORMS_LIST_LS_KEY,
      PERSIST_TTL_MS
    );
    if (persisted && persisted.semester === semester && Array.isArray(persisted.forms)) {
      studentFormsCache = { semester, data: persisted.forms, ts: 0 }; // Stale so caller refreshes silently
      return persisted.forms;
    }
    return null;
  },

  hasCachedStudentForms(semester: number): boolean {
    return this.getCachedStudentForms(semester) !== null;
  },

  async fetchStudentForms(
    semester: number,
    forceRefresh: boolean = false,
    formId?: string
  ): Promise<FormsListResponse> {
    const cleanFormId = (formId || '').trim();
    const key = cleanFormId ? `one:${semester}:${cleanFormId}` : `all:${semester}`;

    if (!forceRefresh) {
      if (cleanFormId) {
        const memOne = singleFormCache.get(cleanFormId);
        if (memOne && Date.now() - memOne.ts < CACHE_TTL_MS) {
          return { success: true, data: [memOne.form] };
        }
      } else if (
        studentFormsCache &&
        studentFormsCache.semester === semester &&
        studentFormsCache.ts > 0 &&
        Date.now() - studentFormsCache.ts < CACHE_TTL_MS
      ) {
        return { success: true, data: studentFormsCache.data };
      }
      if (studentFormsInFlight && studentFormsInFlight.key === key) {
        return studentFormsInFlight.promise;
      }
    }

    const promise: Promise<FormsListResponse> = (async (): Promise<FormsListResponse> => {
      try {
        const formParam = cleanFormId ? `&formId=${encodeURIComponent(cleanFormId)}` : '';
        const url = `${ENDPOINT}?action=GET_FORMS&semester=${encodeURIComponent(String(semester))}${formParam}&spreadsheetId=${encodeURIComponent(ADMIN_SPREADSHEET_ID)}&_cb=${Date.now()}`;
        const res = await fetch(url, { cache: 'no-store' });
        const json = await res.json();
        if (json?.success && Array.isArray(json.forms)) {
          const list = json.forms as PortalForm[];
          if (cleanFormId) {
            if (list[0]) {
              this.seedSingleForm(cleanFormId, list[0]);
            }
          } else {
            studentFormsCache = { semester, data: list, ts: Date.now() };
            writePersisted(FORMS_LIST_LS_KEY, { semester, forms: list });
          }
          return { success: true, data: list };
        }
        return { success: false, data: [], error: json?.error || 'Could not load forms.' };
      } catch (err: any) {
        return { success: false, data: [], error: err?.message || 'Could not load forms.' };
      }
    })();

    studentFormsInFlight = { key, promise };
    promise.finally(() => {
      if (studentFormsInFlight?.promise === promise) {
        studentFormsInFlight = null;
      }
    });
    return promise;
  },

  async submitFormResponse(
    formId: string,
    answers: Record<string, string | string[]>,
    prefilled?: Partial<Record<string, string>>,
    resubmit: boolean = false
  ): Promise<{ success: boolean; submittedAt?: string; updated?: boolean; error?: string }> {
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        body: JSON.stringify({
          action: 'SUBMIT_FORM',
          spreadsheetId: ADMIN_SPREADSHEET_ID,
          formId,
          answers,
          prefilled: prefilled || {},
          resubmit,
        }),
      });
      const json = await res.json();
      if (json?.success) {
        this.clearCache();
        return { success: true, submittedAt: json.submittedAt, updated: Boolean(json.updated) };
      }
      return { success: false, error: json?.error || 'Submission failed. Please try again.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Submission failed. Please try again.' };
    }
  },

  async fetchAdminForms(forceRefresh: boolean = false): Promise<FormsListResponse> {
    if (!forceRefresh && adminFormsCache && Date.now() - adminFormsCache.ts < CACHE_TTL_MS) {
      return { success: true, data: adminFormsCache.data };
    }
    try {
      const url = `${ENDPOINT}?action=GET_FORMS_ADMIN&spreadsheetId=${encodeURIComponent(ADMIN_SPREADSHEET_ID)}&_cb=${Date.now()}`;
      const res = await fetch(url, { cache: 'no-store' });
      const json = await res.json();
      if (json?.success && Array.isArray(json.forms)) {
        const list = json.forms as PortalForm[];
        adminFormsCache = { data: list, ts: Date.now() };
        return { success: true, data: list };
      }
      return { success: false, data: [], error: json?.error || 'Could not load forms.' };
    } catch (err: any) {
      return { success: false, data: [], error: err?.message || 'Could not load forms.' };
    }
  },

  async saveForm(
    form: Omit<PortalForm, 'id' | 'createdAt' | 'updatedAt' | 'responseCount' | 'alreadySubmitted' | 'lastSubmittedAt'> & {
      id?: string;
    }
  ): Promise<{ success: boolean; form?: PortalForm; error?: string }> {
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        body: JSON.stringify({
          action: 'SAVE_FORM',
          spreadsheetId: ADMIN_SPREADSHEET_ID,
          folderId: FORMS_DRIVE_FOLDER_ID,
          form,
        }),
      });
      const json = await res.json();
      if (json?.success && json.form) {
        this.clearCache();
        return { success: true, form: json.form as PortalForm };
      }
      return { success: false, error: json?.error || 'Could not save form.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Could not save form.' };
    }
  },

  async setFormStatus(
    formId: string,
    status: FormStatus
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        body: JSON.stringify({
          action: 'SET_FORM_STATUS',
          spreadsheetId: ADMIN_SPREADSHEET_ID,
          formId,
          status,
        }),
      });
      const json = await res.json();
      if (json?.success) {
        this.clearCache();
        return { success: true };
      }
      return { success: false, error: json?.error || 'Could not update form status.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Could not update form status.' };
    }
  },

  async duplicateForm(
    formId: string,
    createdBy: string
  ): Promise<{ success: boolean; form?: PortalForm; error?: string }> {
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        body: JSON.stringify({
          action: 'DUPLICATE_FORM',
          spreadsheetId: ADMIN_SPREADSHEET_ID,
          folderId: FORMS_DRIVE_FOLDER_ID,
          formId,
          createdBy,
        }),
      });
      const json = await res.json();
      if (json?.success && json.form) {
        this.clearCache();
        return { success: true, form: json.form as PortalForm };
      }
      return { success: false, error: json?.error || 'Could not duplicate form.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Could not duplicate form.' };
    }
  },

  async deleteForm(
    formId: string,
    trashSheet: boolean = true
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        body: JSON.stringify({
          action: 'DELETE_FORM',
          spreadsheetId: ADMIN_SPREADSHEET_ID,
          formId,
          trashSheet,
        }),
      });
      const json = await res.json();
      if (json?.success) {
        this.clearCache();
        return { success: true };
      }
      return { success: false, error: json?.error || 'Could not delete form.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Could not delete form.' };
    }
  },

  async fetchFormResponses(
    formId: string
  ): Promise<{ success: boolean; data?: FormResponsesData; error?: string }> {
    try {
      const url = `${ENDPOINT}?action=GET_FORM_RESPONSES&formId=${encodeURIComponent(formId)}&spreadsheetId=${encodeURIComponent(ADMIN_SPREADSHEET_ID)}&_cb=${Date.now()}`;
      const res = await fetch(url, { cache: 'no-store' });
      const json = await res.json();
      if (json?.success && json.data) {
        return { success: true, data: json.data as FormResponsesData };
      }
      return { success: false, error: json?.error || 'Could not load responses.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Could not load responses.' };
    }
  },
};
