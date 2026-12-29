import { portalFetch as fetch } from './portal';
import {
  getStudyMaterialDriveFolderId,
  getStudyMaterialDriveFolderUrl,
  GOOGLE_DRIVE_API_KEY,
} from '../config/sheetsConfig';
import {
  formatFileSize,
  parseSemesterFileName,
  SemesterDriveFile,
  semesterDataService,
} from './semesterData';

export interface StudyMaterialFolder {
  id: string;
  name: string;
  parentId: string;
  path: string;
  depth: number;
  directFileCount: number;
  directSubfolderCount: number;
  totalFileCount: number;
  webUrl: string;
}

export interface StudyMaterialFile extends SemesterDriveFile {
  folderId: string;
  folderPath: string;
  mimeType?: string;
}

export interface StudyMaterialTreeResponse {
  success: boolean;
  semester: number;
  rootFolderId: string;
  rootFolderName: string;
  folders: StudyMaterialFolder[];
  files: StudyMaterialFile[];
  error?: string;
}

const CACHE_TTL_MS = 15 * 60 * 1000;
const STORAGE_PREFIX = 'student_portal_study_material_v2_sem_';
const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

const readStorageCache = (semester: number): { timestamp: number; tree: StudyMaterialTreeResponse } | null => {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${semester}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.timestamp === 'number' &&
      parsed.tree?.success &&
      Date.now() - parsed.timestamp < CACHE_TTL_MS
    ) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
};

const writeStorageCache = (semester: number, tree: StudyMaterialTreeResponse) => {
  try {
    if (typeof localStorage === 'undefined' || !tree.success) return;
    localStorage.setItem(
      `${STORAGE_PREFIX}${semester}`,
      JSON.stringify({ timestamp: Date.now(), tree })
    );
  } catch {
    // ignore quota errors
  }
};

const buildStudyMaterialFile = (
  raw: { id: string; name: string; mimeType?: string; size?: number | string; lastUpdated?: string },
  semester: number,
  folderId: string,
  folderName: string,
  folderPath: string
): StudyMaterialFile => {
  const parsed = parseSemesterFileName(raw.name || '', semester, raw.mimeType);
  const sizeBytes = Number(raw.size) || 0;
  return {
    id: String(raw.id || ''),
    name: String(raw.name || ''),
    semester: parsed.semester,
    subject:
      parsed.subject !== 'GENERAL'
        ? parsed.subject
        : (folderPath ? folderPath.split(' / ')[0] : folderName || 'MATERIAL').toUpperCase(),
    topic: parsed.topic,
    extension: parsed.extension,
    fileType: parsed.fileType,
    sizeBytes,
    formattedSize: formatFileSize(sizeBytes),
    lastUpdated: raw.lastUpdated || new Date().toISOString(),
    viewUrl: `https://drive.google.com/file/d/${raw.id}/view`,
    previewUrl: `https://drive.google.com/file/d/${raw.id}/preview`,
    downloadUrl: `https://drive.google.com/uc?export=download&id=${raw.id}&confirm=t`,
    folderName: folderName || undefined,
    folderId,
    folderPath,
    mimeType: raw.mimeType || undefined,
  };
};

async function fetchDriveFolderChildren(
  folderId: string,
  apiKey: string
): Promise<Array<{ id: string; name: string; mimeType: string; size?: string; modifiedTime?: string }>> {
  const collected: Array<{ id: string; name: string; mimeType: string; size?: string; modifiedTime?: string }> = [];
  let pageToken = '';

  do {
    const q = `'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false`;
    const url =
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}` +
      `&pageSize=1000&fields=${encodeURIComponent('nextPageToken,files(id,name,mimeType,size,modifiedTime)')}` +
      `&includeItemsFromAllDrives=true&supportsAllDrives=true` +
      (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '') +
      `&key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`Drive API HTTP ${res.status}`);
    }
    const json = await res.json();
    if (Array.isArray(json.files)) {
      collected.push(...json.files);
    }
    pageToken = json.nextPageToken || '';
  } while (pageToken);

  return collected;
}

async function fetchTreeViaDriveApi(
  rootFolderId: string,
  semester: number,
  apiKey: string
): Promise<StudyMaterialTreeResponse | null> {
  if (!apiKey || !rootFolderId) return null;

  try {
    const rootRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(rootFolderId)}?fields=id,name&supportsAllDrives=true&key=${encodeURIComponent(apiKey)}`,
      { cache: 'no-store' }
    );
    if (!rootRes.ok) return null;
    const rootMeta = await rootRes.json();
    const rootName = String(rootMeta?.name || `SEM-${semester}`);

    const folderMap = new Map<string, StudyMaterialFolder>();
    const folders: StudyMaterialFolder[] = [];
    const files: StudyMaterialFile[] = [];

    let queue: Array<{ id: string; parentId: string; pathSegments: string[]; depth: number }> = [
      { id: rootFolderId, parentId: '', pathSegments: [], depth: 0 },
    ];
    const visited = new Set([rootFolderId]);

    while (queue.length > 0) {
      const batch = queue.splice(0, 12);
      const batchResults = await Promise.all(
        batch.map(async (node) => ({
          node,
          items: await fetchDriveFolderChildren(node.id, apiKey),
        }))
      );

      for (const { node, items } of batchResults) {
        const currentPath = node.pathSegments.join(' / ');
        const currentName =
          node.depth === 0 ? rootName : node.pathSegments[node.pathSegments.length - 1] || rootName;

        let directFiles = 0;
        let directSubs = 0;

        const sortedItems = [...items].sort((a, b) =>
          String(a.name || '').localeCompare(String(b.name || ''))
        );

        for (const item of sortedItems) {
          if (!item?.id) continue;
          if (item.mimeType === DRIVE_FOLDER_MIME) {
            if (!visited.has(item.id)) {
              visited.add(item.id);
              directSubs++;
              const childSegments = [...node.pathSegments, item.name];
              const childFolder: StudyMaterialFolder = {
                id: item.id,
                name: item.name,
                parentId: node.id,
                path: childSegments.join(' / '),
                depth: node.depth + 1,
                directFileCount: 0,
                directSubfolderCount: 0,
                totalFileCount: 0,
                webUrl: `https://drive.google.com/drive/folders/${item.id}`,
              };
              folderMap.set(item.id, childFolder);
              folders.push(childFolder);
              queue.push({
                id: item.id,
                parentId: node.id,
                pathSegments: childSegments,
                depth: node.depth + 1,
              });
            }
          } else {
            directFiles++;
            files.push(
              buildStudyMaterialFile(
                {
                  id: item.id,
                  name: item.name,
                  mimeType: item.mimeType,
                  size: item.size,
                  lastUpdated: item.modifiedTime,
                },
                semester,
                node.id,
                currentName,
                currentPath
              )
            );
          }
        }

        if (node.depth > 0) {
          const selfFolder = folderMap.get(node.id);
          if (selfFolder) {
            selfFolder.directFileCount = directFiles;
            selfFolder.directSubfolderCount = directSubs;
            selfFolder.totalFileCount = directFiles;
          }
        }
      }
    }

    // Bottom-up roll-up of totalFileCount across nested subfolders
    for (let i = folders.length - 1; i >= 0; i--) {
      const folder = folders[i];
      const parent = folderMap.get(folder.parentId);
      if (parent) parent.totalFileCount += folder.totalFileCount;
    }

    folders.sort((a, b) =>
      a.depth !== b.depth ? a.depth - b.depth : a.path.localeCompare(b.path)
    );

    return {
      success: true,
      semester,
      rootFolderId,
      rootFolderName: rootName,
      folders,
      files,
    };
  } catch (err) {
    console.warn('Direct Drive v3 API tree fetch failed, falling back to Apps Script:', err);
    return null;
  }
}

export const studyMaterialService = {
  _cache: new Map<number, { timestamp: number; tree: StudyMaterialTreeResponse }>(),
  _inFlight: new Map<number, Promise<StudyMaterialTreeResponse>>(),

  hasCached(semester: number = 3): boolean {
    const cached = this._cache.get(semester);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) return true;
    const stored = readStorageCache(semester);
    if (stored) {
      this._cache.set(semester, stored);
      return true;
    }
    return false;
  },

  getCached(semester: number = 3): StudyMaterialTreeResponse | null {
    const cached = this._cache.get(semester);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.tree;
    }
    const stored = readStorageCache(semester);
    if (stored) {
      this._cache.set(semester, stored);
      return stored.tree;
    }
    return null;
  },

  clearCache(semester?: number) {
    if (semester !== undefined) {
      this._cache.delete(semester);
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem(`${STORAGE_PREFIX}${semester}`);
        }
      } catch {}
    } else {
      this._cache.clear();
      try {
        if (typeof localStorage !== 'undefined') {
          [1, 2, 3, 4, 5, 6, 7, 8].forEach((s) =>
            localStorage.removeItem(`${STORAGE_PREFIX}${s}`)
          );
        }
      } catch {}
    }
  },

  getDriveFolderUrl(semester: number = 3): string {
    return getStudyMaterialDriveFolderUrl(semester);
  },

  getDriveFolderId(semester: number = 3): string {
    return getStudyMaterialDriveFolderId(semester);
  },

  async fetchStudyMaterialTree(
    semester: number = 3,
    forceRefresh: boolean = false
  ): Promise<StudyMaterialTreeResponse> {
    if (!forceRefresh) {
      const cached = this.getCached(semester);
      if (cached) return cached;

      const existing = this._inFlight.get(semester);
      if (existing) return existing;
    }

    const promise = this._fetchTree(semester).finally(() => {
      this._inFlight.delete(semester);
    });
    this._inFlight.set(semester, promise);
    return promise;
  },

  async _fetchTree(semester: number): Promise<StudyMaterialTreeResponse> {
    const folderId = this.getDriveFolderId(semester);

    if (!folderId) {
      return {
        success: true,
        semester,
        rootFolderId: '',
        rootFolderName: `Semester ${semester}`,
        folders: [],
        files: [],
      };
    }

    // Path 1 (Fastest ~0.5-1.5s): Direct Google Drive API v3 when key is set
    if (GOOGLE_DRIVE_API_KEY) {
      const apiTree = await fetchTreeViaDriveApi(folderId, semester, GOOGLE_DRIVE_API_KEY);
      if (apiTree && apiTree.success) {
        this._cache.set(semester, { timestamp: Date.now(), tree: apiTree });
        writeStorageCache(semester, apiTree);
        return apiTree;
      }
    }

    // Path 2 (Fallback for private folders): Google Apps Script Web App
    const scriptUrls = semesterDataService.getScriptUrls();
    for (const scriptUrl of scriptUrls) {
      try {
        const url = `${scriptUrl}?action=GET_STUDY_MATERIAL&semester=${semester}&folderId=${encodeURIComponent(
          folderId
        )}&_cb=${Date.now()}`;
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 45000);
        const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
        clearTimeout(tid);

        if (res.ok) {
          const json = await res.json();
          if (json && json.success) {
            const rootId = String(json.rootFolderId || folderId);
            const folders: StudyMaterialFolder[] = Array.isArray(json.folders)
              ? json.folders.map((f: any) => ({
                  id: String(f.id || ''),
                  name: String(f.name || 'Untitled Folder'),
                  parentId: String(f.parentId || rootId),
                  path: String(f.path || f.name || ''),
                  depth: Number(f.depth) || 1,
                  directFileCount: Number(f.directFileCount) || 0,
                  directSubfolderCount: Number(f.directSubfolderCount) || 0,
                  totalFileCount: Number(f.totalFileCount) || 0,
                  webUrl: String(f.webUrl || `https://drive.google.com/drive/folders/${f.id}`),
                }))
              : [];

            const files: StudyMaterialFile[] = Array.isArray(json.files)
              ? json.files.map((raw: any) =>
                  buildStudyMaterialFile(
                    {
                      id: String(raw.id || ''),
                      name: String(raw.name || ''),
                      mimeType: raw.mimeType ? String(raw.mimeType) : undefined,
                      size: raw.size,
                      lastUpdated: raw.lastUpdated,
                    },
                    Number(raw.semester) || semester,
                    String(raw.folderId || rootId),
                    String(raw.folderName || '').trim(),
                    String(raw.folderPath || '').trim()
                  )
                )
              : [];

            const tree: StudyMaterialTreeResponse = {
              success: true,
              semester,
              rootFolderId: rootId,
              rootFolderName: String(json.rootFolderName || `Semester ${semester}`),
              folders,
              files,
            };
            this._cache.set(semester, { timestamp: Date.now(), tree });
            writeStorageCache(semester, tree);
            return tree;
          }
          if (json && json.error) {
            return {
              success: false,
              semester,
              rootFolderId: folderId,
              rootFolderName: `Semester ${semester}`,
              folders: [],
              files: [],
              error: String(json.error),
            };
          }
        }
      } catch {
        // Try next script URL
      }
    }

    return {
      success: false,
      semester,
      rootFolderId: folderId,
      rootFolderName: `Semester ${semester}`,
      folders: [],
      files: [],
      error: 'Unable to load Study Material from Google Drive right now.',
    };
  },

  async downloadFile(file: StudyMaterialFile, onBytes: ByteProgress, signal: AbortSignal) {
    try {
      const { response, name } = await requestFile(file, signal);
      const parts: BlobPart[] = [];
      await readFileChunks(response, onBytes, chunk => parts.push(chunk as BlobPart));
      saveBlob(new Blob(parts, { type: response.headers.get('Content-Type') || '' }), name);
      return true;
    } catch (error) {
      if (signal.aborted) throw error;
      const link = document.createElement('a');
      link.href = file.downloadUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
      return false;
    }
  },

  async downloadZip(
    files: StudyMaterialFile[],
    folders: Map<string, StudyMaterialFolder>,
    root: StudyMaterialFolder | undefined,
    semester: number,
    signal: AbortSignal,
    report: (index: number, loaded: number, size: number) => void
  ) {
    const { Zip, ZipDeflate, ZipPassThrough } = await import('fflate');
    const parts: BlobPart[] = [];
    const paths = new Map<string, string>();
    const used = new Set<string>();
    let complete = false;
    let bytes = 0;
    const archive = new Zip((error, chunk, final) => {
      if (error) throw error;
      bytes += chunk.length;
      if (bytes >= 0xffffffff) throw new Error('ZIP too large');
      parts.push(chunk as BlobPart);
      complete = final;
    });

    // Reserve names for directories and files together, including case-only collisions.
    function reserve(prefix: string, raw: string) {
      const name = cleanName(raw);
      const dot = name.lastIndexOf('.');
      const stem = dot > 0 ? name.slice(0, dot) : name;
      const ext = dot > 0 ? name.slice(dot) : '';
      let path = prefix + name;
      for (let n = 2; used.has(path.toLowerCase()); n++) path = prefix + stem + ' (' + n + ')' + ext;
      used.add(path.toLowerCase());
      return path;
    }

    try {
      for (const [index, file] of files.entries()) {
        signal.throwIfAborted();
        report(index, 0, 0);
        const chain: StudyMaterialFolder[] = [];
        let current = folders.get(file.folderId);
        while (current && chain.length < folders.size) {
          chain.push(current);
          if (current.id === root?.id) break;
          current = folders.get(current.parentId);
        }
        let prefix = '';
        for (const folder of chain.reverse()) {
          if (!paths.has(folder.id)) paths.set(folder.id, reserve(prefix, folder.name) + '/');
          prefix = paths.get(folder.id)!;
        }
        const { response, name } = await requestFile(file, signal);
        const path = reserve(prefix, name);
        const entry = /\.(pdf|jpe?g|png|webp|mp[34]|zip|docx|xlsx|pptx)$/i.test(name)
          ? new ZipPassThrough(path)
          : new ZipDeflate(path, { level: 1 });
        archive.add(entry);
        await readFileChunks(response, (loaded, size) => report(index, loaded, size),
          chunk => entry.push(chunk));
        entry.push(new Uint8Array(), true);
      }
      archive.end();
      signal.throwIfAborted();
      if (!complete) throw new Error('Incomplete archive');
      const name = root ? cleanName(root.name) : 'Semester ' + semester + ' Study Material';
      saveBlob(new Blob(parts, { type: 'application/zip' }), name + '.zip');
    } finally {
      archive.terminate();
    }
  },
};

type ByteProgress = (loaded: number, size: number) => void;

function cleanName(name: string) {
  return name.normalize('NFC').replace(/[\\/<>:"|?*\x00-\x1f]/g, '_').trim().replace(/[. ]+$/, '') || 'Untitled';
}

function saveBlob(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

async function requestFile(file: StudyMaterialFile, signal: AbortSignal) {
  if (!GOOGLE_DRIVE_API_KEY) throw new Error('Drive API unavailable');
  const isGoogleDocsEditor = Boolean(file.mimeType?.startsWith('application/vnd.google-apps.'));
  const mediaUrl = isGoogleDocsEditor
  ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}/export?mimeType=application/pdf&key=${encodeURIComponent(GOOGLE_DRIVE_API_KEY)}`
  : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(GOOGLE_DRIVE_API_KEY)}`;

  let res = await fetch(mediaUrl, { signal });
  let downloadName = isGoogleDocsEditor && !file.name.toLowerCase().endsWith('.pdf')
    ? `${file.name}.pdf`
    : file.name;

  // Retry with PDF export if cached entry lacked mimeType and file turned out to be a Google Doc/Sheet/Slide
  if (!res.ok && res.status === 403 && !isGoogleDocsEditor) {
    const exportRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}/export?mimeType=application/pdf&key=${encodeURIComponent(GOOGLE_DRIVE_API_KEY)}`, { signal }
    );
    if (exportRes.ok) {
      res = exportRes;
      if (!downloadName.toLowerCase().endsWith('.pdf')) {
        downloadName = `${downloadName}.pdf`;
      }
    }
  }

  if (!res.ok) throw new Error('Drive download failed');
  return { response: res, name: downloadName };
}

async function readFileChunks(response: Response, report: ByteProgress, append: (chunk: Uint8Array) => void) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Missing file data');
  const size = Number(response.headers.get('Content-Length')) || 0;
  let loaded = 0;
  let last = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    append(value);
    loaded += value.length;
    if (performance.now() - last > 100) {
      report(loaded, size);
      last = performance.now();
    }
  }
  report(loaded, size);
}
