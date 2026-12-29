import { portalFetch as fetch } from './portal';
import { ADMIN_SPREADSHEET_ID, FORMS_DRIVE_FOLDER_ID } from '../config/sheetsConfig';
import {
  FormResponsesData,
  FormsListResponse,
  FormStatus,
  PortalForm,
} from '../types/forms';

const CACHE_TTL_MS = 60 * 1000;
let studentFormsCache: { semester: number; data: PortalForm[]; ts: number } | null = null;
let adminFormsCache: { data: PortalForm[]; ts: number } | null = null;
let studentFormsInFlight: { semester: number; promise: Promise<FormsListResponse> } | null = null;

const ENDPOINT = '/api/admin-proxy';

export const formsService = {
  clearCache(): void {
    studentFormsCache = null;
    adminFormsCache = null;
    studentFormsInFlight = null;
  },

  wasRecentlyFetched(semester: number, windowMs: number = 10000): boolean {
    return Boolean(
      studentFormsCache &&
        studentFormsCache.semester === semester &&
        Date.now() - studentFormsCache.ts < windowMs
    );
  },

  getCachedStudentForms(semester: number): PortalForm[] | null {
    if (
      studentFormsCache &&
      studentFormsCache.semester === semester &&
      Date.now() - studentFormsCache.ts < CACHE_TTL_MS
    ) {
      return studentFormsCache.data;
    }
    return null;
  },

  hasCachedStudentForms(semester: number): boolean {
    return this.getCachedStudentForms(semester) !== null;
  },

  async fetchStudentForms(
    semester: number,
    forceRefresh: boolean = false
  ): Promise<FormsListResponse> {
    if (!forceRefresh) {
      const cached = this.getCachedStudentForms(semester);
      if (cached) return { success: true, data: cached };
      if (studentFormsInFlight && studentFormsInFlight.semester === semester) {
        return studentFormsInFlight.promise;
      }
    }

    const promise: Promise<FormsListResponse> = (async (): Promise<FormsListResponse> => {
      try {
        const url = `${ENDPOINT}?action=GET_FORMS&semester=${encodeURIComponent(String(semester))}&spreadsheetId=${encodeURIComponent(ADMIN_SPREADSHEET_ID)}&_cb=${Date.now()}`;
        const res = await fetch(url, { cache: 'no-store' });
        const json = await res.json();
        if (json?.success && Array.isArray(json.forms)) {
          const list = json.forms as PortalForm[];
          studentFormsCache = { semester, data: list, ts: Date.now() };
          return { success: true, data: list };
        }
        return { success: false, data: [], error: json?.error || 'Could not load forms.' };
      } catch (err: any) {
        return { success: false, data: [], error: err?.message || 'Could not load forms.' };
      }
    })();

    studentFormsInFlight = { semester, promise };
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
    prefilled?: Partial<Record<string, string>>
  ): Promise<{ success: boolean; submittedAt?: string; error?: string }> {
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        body: JSON.stringify({
          action: 'SUBMIT_FORM',
          spreadsheetId: ADMIN_SPREADSHEET_ID,
          formId,
          answers,
          prefilled: prefilled || {},
        }),
      });
      const json = await res.json();
      if (json?.success) {
        this.clearCache();
        return { success: true, submittedAt: json.submittedAt };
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
