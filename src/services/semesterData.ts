import { portalFetch as fetch } from './portal';
import {
  ADMIN_SPREADSHEET_ID,
  getSemesterDriveFolderId,
  getSemesterDriveFolderUrl,
  GOOGLE_DRIVE_API_KEY,
  SEMESTER_DATA_ROOT_FOLDER_ID,
} from '../config/sheetsConfig';

export type SemesterFileType = 'pdf' | 'image' | 'ppt' | 'excel' | 'doc' | 'other';

export interface SemesterDriveFile {
  id: string;
  name: string;               // Original filename, e.g. "SEM3-DSA-LinkedList.pdf"
  semester: number;           // e.g. 3
  subject: string;            // e.g. "DSA"
  topic: string;              // e.g. "LinkedList"
  extension: string;          // e.g. "pdf"
  fileType: SemesterFileType; // 'pdf' | 'image' | 'ppt' | 'excel' | 'doc' | 'other'
  sizeBytes: number;
  formattedSize: string;      // e.g. "2.4 MB"
  lastUpdated: string;        // ISO string
  viewUrl: string;            // Google Drive web view URL
  previewUrl: string;         // Google Drive embedded preview iframe URL
  downloadUrl: string;        // Direct download URL
  folderName?: string;
  mimeType?: string;
}

/**
 * Determine file type using both extension and Google Drive MIME type
 * (handles extensionless Drive uploads and Google Docs/Sheets/Slides).
 */
export function resolveFileType(extension: string, mimeType?: string): SemesterFileType {
  const ext = String(extension || '').toLowerCase().trim();
  const mime = String(mimeType || '').toLowerCase().trim();

  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (
    mime.startsWith('image/') ||
    ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'avif'].includes(ext)
  ) {
    return 'image';
  }
  if (
    mime === 'application/vnd.google-apps.presentation' ||
    mime.includes('presentation') ||
    mime.includes('powerpoint') ||
    ['ppt', 'pptx', 'pps', 'ppsx', 'odp'].includes(ext)
  ) {
    return 'ppt';
  }
  if (
    mime === 'application/vnd.google-apps.spreadsheet' ||
    mime.includes('spreadsheet') ||
    mime.includes('ms-excel') ||
    mime === 'text/csv' ||
    ['xls', 'xlsx', 'xlsm', 'csv', 'ods'].includes(ext)
  ) {
    return 'excel';
  }
  if (
    mime === 'application/vnd.google-apps.document' ||
    mime.includes('wordprocessing') ||
    mime.includes('msword') ||
    mime === 'application/rtf' ||
    mime.startsWith('text/') ||
    ['doc', 'docx', 'txt', 'md', 'rtf', 'odt', 'log', 'json'].includes(ext)
  ) {
    return 'doc';
  }
  return 'other';
}

/**
 * Format raw bytes into human-readable size
 */
export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Parses files named according to the convention:
 * SEM-SUB-Topic.extension
 * (e.g. "SEM3-DSA-LinkedList.pdf", "SEM 3 - DBMS - Relational Modeling.pptx", "3-MATH-Fourier_Series.pdf")
 */
export function parseSemesterFileName(
  fileName: string,
  fallbackSemester: number = 3,
  mimeType?: string
): {
  semester: number;
  subject: string;
  topic: string;
  extension: string;
  fileType: SemesterFileType;
} {
  const lastDot = fileName.lastIndexOf('.');
  const rawExt = lastDot !== -1 ? fileName.slice(lastDot + 1).toLowerCase() : '';
  // Guard against extensionless names containing slashes/spaces
  const ext = /^[a-z0-9]{1,8}$/.test(rawExt) ? rawExt : '';
  const baseName = ext && lastDot !== -1 ? fileName.slice(0, lastDot) : fileName;

  // Determine fileType from both extension and MIME type
  const fileType = resolveFileType(ext, mimeType);

  // Split baseName by dash/hyphen
  const parts = baseName.split(/[-–—]/).map((p) => p.trim()).filter(Boolean);

  let semester = fallbackSemester;
  let subject = 'GENERAL';
  let topic = baseName;

  if (parts.length >= 3) {
    // parts[0] is SEM (e.g. "SEM3", "SEM 3", "3", "Semester 3")
    const semDigits = parts[0].replace(/\D/g, '');
    if (semDigits) {
      semester = parseInt(semDigits, 10);
    }
    subject = parts[1].toUpperCase();
    topic = parts.slice(2).join(' - ');
  } else if (parts.length === 2) {
    const semDigits = parts[0].replace(/\D/g, '');
    if (semDigits && /^sem/i.test(parts[0])) {
      semester = parseInt(semDigits, 10);
      topic = parts[1];
    } else {
      subject = parts[0].toUpperCase();
      topic = parts[1];
    }
  }

  // Clean topic: replace underscores with spaces
  topic = topic.replace(/_/g, ' ').trim();

  return {
    semester,
    subject,
    topic,
    extension: ext,
    fileType,
  };
}

export const semesterDataService = {
  _cache: new Map<number, { timestamp: number; files: SemesterDriveFile[] }>(),
  _inFlight: new Map<number, Promise<{ success: boolean; files: SemesterDriveFile[]; error?: string; isLive: boolean }>>(),
  _discoveredFolders: new Map<number, string>(),
  _discoveryPromise: null as Promise<void> | null,

  hasCachedSemesterFiles(semester: number = 3): boolean {
    const cached = this._cache.get(semester);
    return Boolean(cached && Date.now() - cached.timestamp < 120000);
  },

  getCachedSemesterFiles(semester: number = 3): SemesterDriveFile[] | null {
    const cached = this._cache.get(semester);
    if (!cached || Date.now() - cached.timestamp >= 120000) return null;
    return cached.files;
  },

  getDriveFolderUrl(semester: number = 3): string {
    const id = this._discoveredFolders.get(semester) || getSemesterDriveFolderId(semester);
    return id ? `https://drive.google.com/drive/folders/${id}` : getSemesterDriveFolderUrl(semester);
  },

  getDriveFolderId(semester: number = 3): string {
    return getSemesterDriveFolderId(semester) || this._discoveredFolders.get(semester) || '';
  },

  /**
   * Discovers child semester folders (`SBJIT-SP-SD-SEM1` .. `SBJIT-SP-SD-SEM8`) inside
   * the configured root folder (`SEMESTER_DATA_ROOT_FOLDER_ID`) using Google Drive API v3.
   */
  async resolveDriveFolderId(semester: number, forceRescan = false): Promise<string> {
    const configured = getSemesterDriveFolderId(semester);
    if (configured) return configured;

    const cached = !forceRescan ? this._discoveredFolders.get(semester) : undefined;
    if (cached) return cached;

    if (GOOGLE_DRIVE_API_KEY && SEMESTER_DATA_ROOT_FOLDER_ID) {
      if (!this._discoveryPromise || forceRescan) {
        this._discoveryPromise = (async () => {
          try {
            const q = `'${SEMESTER_DATA_ROOT_FOLDER_ID.replace(/'/g, "\\'")}' in parents and trashed = false and mimeType = 'application/vnd.google-apps.folder'`;
            const url =
              `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}` +
              `&pageSize=50&fields=${encodeURIComponent('files(id,name)')}` +
              `&includeItemsFromAllDrives=true&supportsAllDrives=true&key=${encodeURIComponent(GOOGLE_DRIVE_API_KEY)}`;
            const ctrl = new AbortController();
            const tid = setTimeout(() => ctrl.abort(), 5000);
            const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
            clearTimeout(tid);
            if (res.ok) {
              const json = await res.json();
              for (const f of json.files || []) {
                const m = String(f.name || '').match(/(?:sem|semester)[\s\-_]*([1-8])\b/i);
                if (m && f.id) {
                  this._discoveredFolders.set(parseInt(m[1], 10), String(f.id));
                }
              }
            }
          } catch {
            // Keep silent fallback if Drive API rate-limits
          }
        })();
      }
      await this._discoveryPromise;
    }

    return this._discoveredFolders.get(semester) || '';
  },

  /**
   * Ask Apps Script Web App to create any missing `SBJIT-SP-SD-SEM1..8` folders
   * inside `SEMESTER_DATA_ROOT_FOLDER_ID` and return all connected IDs.
   */
  async ensureAllSemesterFolders(): Promise<{
    success: boolean;
    folders?: Record<number, string>;
    created?: string[];
    error?: string;
  }> {
    const scriptUrls = this.getScriptUrls();
    for (const scriptUrl of scriptUrls) {
      try {
        const res = await fetch(scriptUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            action: 'ENSURE_SEMESTER_FOLDERS',
            spreadsheetId: ADMIN_SPREADSHEET_ID,
            rootFolderId: SEMESTER_DATA_ROOT_FOLDER_ID,
          }),
        });
        if (res.ok) {
          const json = await res.json();
          if (json?.success && json.folders) {
            Object.entries(json.folders).forEach(([semStr, id]) => {
              const s = parseInt(semStr, 10);
              if (s >= 1 && s <= 8 && typeof id === 'string' && id) {
                this._discoveredFolders.set(s, id);
              }
            });
            return {
              success: true,
              folders: json.folders,
              created: Array.isArray(json.created) ? json.created : [],
            };
          }
        }
      } catch {
        // Try next deployment URL
      }
    }
    return {
      success: false,
      error: 'Could not reach Apps Script. Ensure the latest Code.gs is deployed.',
    };
  },

  /**
   * Discovers candidate Google Apps Script deployment URLs
   */
  getScriptUrls(): string[] {
    return ['/api/admin-proxy'];
  },

  /**
   * Fetch all files from Google Drive folder directly for a given semester
   */
  async fetchSemesterFiles(
    semester: number = 3,
    forceRefresh: boolean = false
  ): Promise<{ success: boolean; files: SemesterDriveFile[]; error?: string; isLive: boolean }> {
    // Check in-memory cache if fresh (< 2 minutes)
    const cached = this._cache.get(semester);
    if (!forceRefresh && cached && Date.now() - cached.timestamp < 120000) {
      return { success: true, files: cached.files, isLive: true };
    }

    if (!forceRefresh) {
      const existing = this._inFlight.get(semester);
      if (existing) {
        return existing;
      }
    }

    const fetchPromise = this._fetchSemesterFilesNetwork(semester).finally(() => {
      this._inFlight.delete(semester);
    });
    this._inFlight.set(semester, fetchPromise);
    return fetchPromise;
  },

  async _fetchSemesterFilesNetwork(
    semester: number
  ): Promise<{ success: boolean; files: SemesterDriveFile[]; error?: string; isLive: boolean }> {

    const folderId = await this.resolveDriveFolderId(semester);
    if (!folderId) {
      return { success: true, files: [], isLive: true };
    }

    // Path 1 (Fastest ~0.5s): Direct Drive v3 REST API for link-shared folders
    if (GOOGLE_DRIVE_API_KEY && folderId) {
      try {
        const q = `'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`;
        const url =
          `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}` +
          `&pageSize=1000&fields=${encodeURIComponent('files(id,name,mimeType,size,modifiedTime)')}` +
          `&includeItemsFromAllDrives=true&supportsAllDrives=true&key=${encodeURIComponent(GOOGLE_DRIVE_API_KEY)}`;
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 7000);
        const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
        clearTimeout(tid);
        if (res.ok) {
          const json = await res.json();
          if (Array.isArray(json.files)) {
            const parsedFiles: SemesterDriveFile[] = json.files.map((raw: any) => {
              const parsed = parseSemesterFileName(raw.name || '', semester, raw.mimeType);
              const sizeBytes = Number(raw.size) || 0;
              return {
                id: raw.id,
                name: raw.name || '',
                semester: parsed.semester,
                subject: parsed.subject,
                topic: parsed.topic,
                extension: parsed.extension,
                fileType: parsed.fileType,
                sizeBytes,
                formattedSize: formatFileSize(sizeBytes),
                lastUpdated: raw.modifiedTime || new Date().toISOString(),
                viewUrl: `https://drive.google.com/file/d/${raw.id}/view`,
                previewUrl: `https://drive.google.com/file/d/${raw.id}/preview`,
                downloadUrl: `https://drive.google.com/uc?export=download&id=${raw.id}&confirm=t`,
                mimeType: raw.mimeType || undefined,
              };
            });
            this._cache.set(semester, { timestamp: Date.now(), files: parsedFiles });
            return { success: true, files: parsedFiles, isLive: true };
          }
        }
      } catch {
        // Fall through to Apps Script
      }
    }

    const scriptUrls = this.getScriptUrls();

    for (const scriptUrl of scriptUrls) {
      try {
        const url = `${scriptUrl}?action=GET_SEMESTER_FILES&semester=${semester}&folderId=${encodeURIComponent(
          folderId
        )}`;

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 7000);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timeoutId);

        if (res.ok) {
          const json = await res.json();
          if (json && json.success && Array.isArray(json.files)) {
            const parsedFiles: SemesterDriveFile[] = json.files.map((raw: any) => {
              const parsed = parseSemesterFileName(raw.name || '', semester, raw.mimeType);
              return {
                id: raw.id,
                name: raw.name || '',
                semester: raw.semester || parsed.semester,
                subject: parsed.subject,
                topic: parsed.topic,
                extension: parsed.extension,
                fileType: parsed.fileType,
                sizeBytes: raw.size || 0,
                formattedSize: formatFileSize(raw.size || 0),
                lastUpdated: raw.lastUpdated || new Date().toISOString(),
                viewUrl: raw.viewUrl || `https://drive.google.com/file/d/${raw.id}/view`,
                previewUrl: raw.previewUrl || `https://drive.google.com/file/d/${raw.id}/preview`,
                downloadUrl: raw.downloadUrl || `https://drive.google.com/uc?export=download&id=${raw.id}&confirm=t`,
                folderName: raw.folderName,
                mimeType: raw.mimeType || undefined,
              };
            });

            this._cache.set(semester, { timestamp: Date.now(), files: parsedFiles });
            return { success: true, files: parsedFiles, isLive: true };
          }
        }
      } catch (err) {
        console.warn(`Attempted fetching semester files from ${scriptUrl}:`, err);
      }
    }

    // No demo fallback: when empty or not yet uploaded, return empty array
    this._cache.set(semester, { timestamp: Date.now(), files: [] });

    return {
      success: true,
      files: [],
      isLive: false,
    };
  },

  /**
   * Upload file(s) into Semester Google Drive folder
   */
  async uploadSemesterFiles(params: {
    semester: number;
    subject?: string;
    files: Array<{ name: string; type: string; base64: string }>;
  }): Promise<{ success: boolean; files?: SemesterDriveFile[]; error?: string }> {
    const scriptUrls = this.getScriptUrls();
    const folderId = await this.resolveDriveFolderId(params.semester);

    for (const scriptUrl of scriptUrls) {
      try {
        const payload = {
          action: 'UPLOAD_SEMESTER_FILES',
          spreadsheetId: ADMIN_SPREADSHEET_ID,
          semester: params.semester,
          folderId: folderId,
          rootFolderId: SEMESTER_DATA_ROOT_FOLDER_ID,
          subject: params.subject || '',
          files: params.files,
        };

        const res = await fetch(scriptUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });

        if (res.ok) {
          const json = await res.json();
          if (json && json.success) {
            this._cache.delete(params.semester);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('portal_semester_files_changed', { detail: { semester: params.semester } })
              );
            }
            return { success: true, files: json.files };
          }
          if (json && json.error) {
            return { success: false, error: String(json.error) };
          }
        }
      } catch (err) {
        console.warn(`Failed upload to ${scriptUrl}:`, err);
      }
    }

    return {
      success: false,
      error: 'Unable to connect to Google Apps Script. Please verify your script deployment.',
    };
  },

  /**
   * Delete / trash a file from Google Drive
   */
  async deleteSemesterFile(
    fileId: string,
    semester: number
  ): Promise<{ success: boolean; error?: string }> {
    const scriptUrls = this.getScriptUrls();

    for (const scriptUrl of scriptUrls) {
      try {
        const payload = {
          action: 'DELETE_SEMESTER_FILE',
          spreadsheetId: ADMIN_SPREADSHEET_ID,
          fileId: fileId,
          semester: semester,
        };

        const res = await fetch(scriptUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });

        if (res.ok) {
          const json = await res.json();
          if (json && json.success) {
            this._cache.delete(semester);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('portal_semester_files_changed', { detail: { semester } })
              );
            }
            return { success: true };
          }
        }
      } catch (err) {
        console.warn(`Failed delete to ${scriptUrl}:`, err);
      }
    }

    return { success: false, error: 'Could not delete file from Google Drive.' };
  },

  /**
   * Clear cache
   */
  clearCache() {
    this._cache.clear();
  },
};
