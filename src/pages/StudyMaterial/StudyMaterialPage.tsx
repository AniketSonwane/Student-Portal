import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CornerLeftUp,
  Download,
  Eye,
  File,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Home,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Minus,
  FileArchive,
  Presentation,
  RefreshCw,
  Search,
  Square,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { SemesterSelector } from '../../components/marks/SemesterSelector';
import { ALL_SEMESTERS } from '../../config/sheetsConfig';
import { ThemeToggle } from '../../components/common/ThemeToggle';
import { NotificationBell } from '../../components/common/NotificationBell';
import { Button } from '../../components/ui/Button';

import { FilePreviewModal } from '../../components/semesterData/FilePreviewModal';
import { formatFileSize, SemesterFileType } from '../../services/semesterData';
import {
  StudyMaterialFile,
  StudyMaterialFolder,
  studyMaterialService,
  StudyMaterialTreeResponse,
} from '../../services/studyMaterialService';
import { ROUTES } from '../../utils/constants';
import { activityService } from '../../services/activityService';

function SelectionBox({ label, checked, disabled, onToggle }: {
  label: string;
  checked: boolean | 'mixed';
  disabled?: boolean;
  onToggle: () => void;
}) {
  const Mark = checked === 'mixed' ? Minus : Check;
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={label}
      disabled={disabled} title={disabled ? 'Empty folder' : label}
      onClick={event => { event.stopPropagation(); onToggle(); }}
      className="group/box grid size-9 shrink-0 place-items-center rounded-xl focus-visible:outline-2 focus-visible:outline-[#8048A8] disabled:opacity-30 touch-manipulation">
      <span className={`grid size-[18px] place-items-center rounded-[6px] border-[1.5px] transition-colors duration-150 ${checked
        ? 'bg-[#8048A8] border-[#8048A8] dark:bg-[#B789E3] dark:border-[#B789E3] text-white dark:text-[#151621]'
        : 'bg-white dark:bg-[#202231] border-slate-300 dark:border-slate-500 group-hover/box:border-[#8048A8] dark:group-hover/box:border-[#D1A7FF]'}`}>
        {checked && <Mark size={13} strokeWidth={3.2}/>}
      </span>
    </button>
  );
}

const getFileIcon = (type: SemesterFileType) => {
  switch (type) {
    case 'pdf':
      return <FileText className="w-4 h-4 text-rose-500" />;
    case 'ppt':
      return <Presentation className="w-4 h-4 text-amber-500" />;
    case 'excel':
      return <FileSpreadsheet className="w-4 h-4 text-emerald-500" />;
    case 'image':
      return <ImageIcon className="w-4 h-4 text-blue-500" />;
    case 'doc':
      return <FileText className="w-4 h-4 text-indigo-500" />;
    default:
      return <File className="w-4 h-4 text-purple-500" />;
  }
};

const getTypeBadgeStyle = (type: SemesterFileType) => {
  switch (type) {
    case 'pdf':
      return 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20';
    case 'ppt':
      return 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20';
    case 'excel':
      return 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20';
    case 'image':
      return 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20';
    case 'doc':
      return 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20';
    default:
      return 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20';
  }
};

export const StudyMaterialPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const defaultSemester = useMemo(() => {
    const sem = user?.current_semester || 3;
    return sem >= 1 && sem <= 8 ? sem : 3;
  }, [user?.current_semester]);

  const selectedSemester = useMemo(() => {
    const raw = Number(searchParams.get('sem'));
    return raw >= 1 && raw <= 8 ? raw : defaultSemester;
  }, [searchParams, defaultSemester]);

  const [tree, setTree] = useState<StudyMaterialTreeResponse | null>(() =>
    studyMaterialService.getCached(selectedSemester)
  );
  const [isLoading, setIsLoading] = useState<boolean>(() =>
    !studyMaterialService.hasCached(selectedSemester)
  );
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [forwardSteps, setForwardSteps] = useState<number>(0);
  const [previewFile, setPreviewFile] = useState<StudyMaterialFile | null>(null);
  const [isSelectionMode, setIsSelectionMode] = useState<boolean>(false);
  const [selectedFilesMap, setSelectedFilesMap] = useState<Map<string, StudyMaterialFile>>(
    () => new Map()
  );
  const [list, setList] = useState(() => {
    try { return localStorage.getItem('study-view') === 'list'; }
    catch { return false; }
  });
  const layout = list ? 'grid grid-cols-1 gap-2' : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5';
  const request = React.useRef(0);
  const [downloadProgress, setDownloadProgress] = useState<{
    name: string;
    loaded: number;
    size: number;
    external: boolean;
    zip: boolean;
    completed: number;
    total: number;
  } | null>(null);

  useEffect(() => {
    activityService.trackPageOpen('Study Material');
  }, []);

  const loadTree = async (semester: number, forceRefresh = false) => {
    const id = ++request.current;
    if (!forceRefresh) {
      const cached = studyMaterialService.getCached(semester);
      if (cached) {
        setTree(cached);
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }
    }

    if (forceRefresh) setIsRefreshing(true);
    else setIsLoading(true);

    try {
      const res = await studyMaterialService.fetchStudyMaterialTree(semester, forceRefresh);
      if (request.current === id) setTree(res);
    } finally {
      if (request.current === id) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  };

  useEffect(() => {
    setSearchQuery('');
    loadTree(selectedSemester, false);
  }, [selectedSemester]);

  useEffect(() => {
    if (searchQuery.trim()) {
      activityService.trackSearch('Study Material', searchQuery);
    }
  }, [searchQuery]);

  const folders = tree?.folders || [];
  const files = tree?.files || [];
  const rootFolderId = tree?.rootFolderId || '';

  const folderMap = useMemo(() => {
    const map = new Map<string, StudyMaterialFolder>();
    folders.forEach((f) => map.set(f.id, f));
    return map;
  }, [folders]);

  const urlFolderId = searchParams.get('folder') || '';
  const activeFolderId = useMemo(() => {
    if (urlFolderId && (urlFolderId === rootFolderId || folderMap.has(urlFolderId))) {
      return urlFolderId;
    }
    return rootFolderId;
  }, [urlFolderId, rootFolderId, folderMap]);

  const openFolder = (targetFolderId: string) => {
    setSearchQuery('');
    const nextId = targetFolderId && targetFolderId !== rootFolderId ? targetFolderId : '';
    if (nextId === (activeFolderId === rootFolderId ? '' : activeFolderId)) return;

    const params: Record<string, string> = { sem: String(selectedSemester) };
    if (nextId) params.folder = nextId;
    setSearchParams(params, { state: { studyMaterialChild: true } });
    setForwardSteps(0);
  };

  const handleSemesterChange = (sem: number) => {
    if (sem !== selectedSemester) {
      activityService.trackItemOpen('Study Material', `Switched to Semester ${sem}`);
      setForwardSteps(0);
      setIsSelectionMode(false);
      setSelectedFilesMap(new Map());
      setSearchParams({ sem: String(sem) }, { replace: true });
    }
  };

  // Build clickable breadcrumbs from Root -> ... -> currentFolder
  const breadcrumbs = useMemo(() => {
    const trail: StudyMaterialFolder[] = [];
    let cursorId = activeFolderId;
    let safety = 0;
    while (cursorId && cursorId !== rootFolderId && safety < folderMap.size) {
      const f = folderMap.get(cursorId);
      if (!f) break;
      trail.unshift(f);
      cursorId = f.parentId;
      safety++;
    }
    return trail;
  }, [activeFolderId, rootFolderId, folderMap]);

  const isSearching = searchQuery.trim().length > 0;
  const trimmedQuery = searchQuery.trim().normalize('NFKC').toLowerCase();

  const [pathOpen, setPathOpen] = useState(false);
  const pathRef = React.useRef<HTMLElement>(null);
  const pathButton = React.useRef<HTMLButtonElement>(null);
  const currentLabel = isSearching ? 'Search results' : breadcrumbs[breadcrumbs.length - 1]?.name || 'Sem ' + selectedSemester;

  useEffect(() => setPathOpen(false), [activeFolderId, selectedSemester, isSearching]);
  useEffect(() => {
    if (!pathOpen) return;
    const outside = (event: Event) => {
      if (!pathRef.current?.contains(event.target as Node)) setPathOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPathOpen(false);
        pathButton.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [pathOpen]);

  const trailRef = React.useRef<HTMLElement>(null);
  React.useLayoutEffect(() => {
    const trail = trailRef.current;
    if (!trail) return;
    const revealCurrent = () => { trail.scrollLeft = trail.scrollWidth; };
    revealCurrent();
    const observer = new ResizeObserver(revealCurrent);
    observer.observe(trail);
    return () => observer.disconnect();
  }, [activeFolderId, selectedSemester, isSearching, isLoading, tree]);

  // Visible folders (either matching global search OR direct children of activeFolderId)
  const visibleFolders = useMemo(() => {
    if (isSearching) {
      return folders.filter(item => item.name.normalize('NFKC').toLowerCase().includes(trimmedQuery));
    }
    return folders.filter((f) => f.parentId === activeFolderId);
  }, [folders, activeFolderId, isSearching, trimmedQuery]);

  // Visible files (either matching global search OR direct files in activeFolderId)
  const visibleFiles = useMemo(() => {
    if (isSearching) {
      return files.filter(item => item.name.normalize('NFKC').toLowerCase().includes(trimmedQuery));
    }
    return files.filter((f) => f.folderId === activeFolderId);
  }, [files, activeFolderId, isSearching, trimmedQuery]);

  const handleNavigateUp = () => {
    if (activeFolderId === rootFolderId) return;
    const cur = folderMap.get(activeFolderId);
    openFolder(cur?.parentId || rootFolderId);
  };

  const isChildHistoryEntry =
    typeof window !== 'undefined' && Boolean(window.history.state?.usr?.studyMaterialChild);
  const canGoBack = isSearching || isChildHistoryEntry || activeFolderId !== rootFolderId;
  const canGoForward = forwardSteps > 0;

  const handleGoBack = () => {
    if (isSearching) {
      setSearchQuery('');
      return;
    }
    if (isChildHistoryEntry) {
      setForwardSteps((c) => c + 1);
      navigate(-1);
      return;
    }
    if (activeFolderId !== rootFolderId) {
      handleNavigateUp();
    }
  };

  const handleGoForward = () => {
    if (forwardSteps > 0) {
      setForwardSteps((c) => Math.max(0, c - 1));
      navigate(1);
    }
  };

  // Index by ID so repeated folder names and overlapping search results stay independent.
  const folderContents = useMemo(() => {
    const groups = new Map<string, StudyMaterialFile[]>();
    for (const folder of visibleFolders) groups.set(folder.id, []);
    if (!groups.size) return groups;
    const seen = new Set<string>();
    for (const file of files) {
      if (seen.has(file.id)) continue;
      seen.add(file.id);
      let folder = folderMap.get(file.folderId);
      let remaining = folderMap.size;
      while (folder && remaining-- > 0) {
        groups.get(folder.id)?.push(file);
        folder = folderMap.get(folder.parentId);
      }
    }
    return groups;
  }, [visibleFolders, files, folderMap]);

  const toggleFileSelection = (file: StudyMaterialFile) => {
    setSelectedFilesMap((prev) => {
      const next = new Map(prev);
      if (next.has(file.id)) {
        next.delete(file.id);
      } else {
        next.set(file.id, file);
      }
      return next;
    });
  };

  const allVisibleSelected =
    visibleFiles.length > 0 && visibleFiles.every((f) => selectedFilesMap.has(f.id));

  const toggleGroup = (items: StudyMaterialFile[]) => {
    setSelectedFilesMap(prev => {
      const next = new Map(prev);
      const remove = items.every(file => prev.has(file.id));
      for (const file of items) {
        if (remove) next.delete(file.id);
        else next.set(file.id, file);
      }
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedFilesMap(new Map());
    setIsSelectionMode(false);
  };

  const selectedFilesList = useMemo(
    () => Array.from(selectedFilesMap.values()),
    [selectedFilesMap]
  );

  const selectedTotalBytes = useMemo(
    () => selectedFilesList.reduce((acc, f) => acc + (f.sizeBytes || 0), 0),
    [selectedFilesList]
  );

  const transfer = React.useRef<AbortController | null>(null);
  const [downloadError, setDownloadError] = useState('');
  useEffect(() => () => { transfer.current?.abort(); }, []);

  const download = async (items: StudyMaterialFile[], folder?: StudyMaterialFolder) => {
    if (!items.length || transfer.current || downloadProgress) return;
    const controller = new AbortController();
    transfer.current = controller;
    setDownloadError('');
    const total = items.length;
    const zip = !!folder || total > 1;
    let name = items[0].name;
    const report = (completed: number, loaded: number, size: number) => {
      name = items[completed].name;
      setDownloadProgress({ name, completed, total, loaded, size, external: false, zip });
    };
    report(0, 0, 0);
    try {
      let external = false;
      if (zip) {
        await studyMaterialService.downloadZip(items, folderMap, folder, selectedSemester, controller.signal, report);
      } else {
        external = !await studyMaterialService.downloadFile(items[0], (n, size) => report(0, n, size), controller.signal);
      }
      activityService.trackDownload('Study Material', zip ? 'ZIP (' + total + ' files)' : name);
      setDownloadProgress({ completed: total, total, external, zip, loaded: 0, size: 0, name: '' });
      window.setTimeout(() => setDownloadProgress(null), 1600);
    } catch (error) {
      setDownloadProgress(null);
      if (!controller.signal.aborted) {
        setDownloadError(error instanceof Error && error.message === 'ZIP too large'
          ? 'ZIP exceeds 4 GB. Select fewer files.'
          : 'Could not prepare “' + name + '”. Check Drive access or try a smaller selection.');
      }
    } finally {
      transfer.current = null;
    }
  };

  const renderFileCard = (file: StudyMaterialFile) => {
    const isSelected = selectedFilesMap.has(file.id);
    const preview = () => {
      activityService.trackItemOpen('Study Material', 'Previewed: ' + file.name);
      setPreviewFile(file);
    };
    if (list) return (
      <div key={file.id} className={`flex items-center gap-2 rounded-xl border px-2 sm:px-4 py-2 bg-white dark:bg-[#151621] ${isSelected ? 'border-[#8048A8]' : 'border-slate-200 dark:border-[#2A2B3D]'}`}>
        <SelectionBox label={'Select ' + file.name} checked={isSelected} onToggle={() => toggleFileSelection(file)}/>
        <div className="hidden sm:block">{getFileIcon(file.fileType)}</div>
        <div className="min-w-0 flex-1">
          <button title={file.name} onClick={isSelectionMode ? () => toggleFileSelection(file) : preview}
            className="block max-w-full truncate text-left text-sm font-semibold">{file.name}</button>
          <div className="flex gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="shrink-0">{file.formattedSize}</span>
            {isSearching && <button className="truncate hover:underline" onClick={() => openFolder(file.folderId)}>{file.folderPath}</button>}
          </div>
        </div>
        <button title="Preview" onClick={preview} className="p-2 rounded-lg bg-[#8048A8] text-white"><Eye size={16}/></button>
        <button title="Download file" disabled={!!downloadProgress} onClick={() => download([file])} className="p-2 disabled:opacity-50"><Download size={16}/></button>
      </div>
    );

    return (
      <div
        key={file.id}
        onClick={isSelectionMode ? () => toggleFileSelection(file) : undefined}
        className={`min-w-0 rounded-2xl border p-4 sm:p-4.5 flex flex-col justify-between transition-all duration-200 group ${
          isSelectionMode ? 'cursor-pointer select-none' : ''
        } ${
          isSelected
            ? 'border-[#8048A8] dark:border-[#9D5BD2] bg-purple-50/50 dark:bg-[#1C1629] ring-2 ring-[#8048A8]/25 shadow-[0_8px_24px_rgba(128,72,168,0.16)]'
            : 'border-slate-200/90 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] shadow-[0_4px_20px_rgba(0,0,0,0.08),0_1px_3px_rgba(0,0,0,0.05)] dark:shadow-[0_8px_30px_rgba(0,0,0,0.6)] dark:ring-1 dark:ring-white/[0.07] hover:border-[#8048A8]/60 dark:hover:border-[#9D5BD2]/60 hover:shadow-[0_12px_28px_rgba(0,0,0,0.12),0_4px_8px_rgba(0,0,0,0.06)] dark:hover:shadow-[0_14px_35px_rgba(0,0,0,0.85)] hover:-translate-y-1'
        }`}
      >
        <div>
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <SelectionBox label={'Select ' + file.name} checked={isSelected} onToggle={() => toggleFileSelection(file)}/>

              <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-[#1E202E] border border-slate-200/80 dark:border-[#2C2E40] flex items-center justify-center flex-shrink-0 group-hover:scale-105 transition-transform">
                {getFileIcon(file.fileType)}
              </div>
              <span
                className={`text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full border ${getTypeBadgeStyle(
                  file.fileType
                )}`}
              >
                {file.extension ? file.extension.toUpperCase() : 'FILE'}
              </span>
            </div>

            <span className="text-[11px] px-2.5 py-0.5 rounded-full font-bold bg-[#8048A8]/10 text-[#8048A8] dark:text-[#D1A7FF] border border-[#8048A8]/20 truncate max-w-[120px]">
              {file.subject}
            </span>
          </div>

          <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug mb-1 group-hover:text-[#8048A8] dark:group-hover:text-[#D1A7FF] transition-colors line-clamp-2">
            {file.topic}
          </h3>

          <p
            className="text-[11px] text-slate-400 dark:text-slate-500 font-mono truncate mb-2"
            title={file.name}
          >
            {file.name}
          </p>

          {isSearching && file.folderPath && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openFolder(file.folderId);
              }}
              className="mb-2 inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20 hover:bg-amber-500/20 transition-colors cursor-pointer max-w-full truncate"
              title={`Open folder: ${file.folderPath}`}
            >
              <Folder className="w-3 h-3 flex-shrink-0" />
              <span className="truncate">{file.folderPath}</span>
            </button>
          )}
        </div>

        <div
          className="pt-3 border-t border-slate-100 dark:border-[#222434] flex items-center justify-between gap-2"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="text-[11px] text-slate-400 dark:text-slate-500 font-medium">
            {file.formattedSize}
          </span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={preview}
              className="px-2.5 py-1.5 rounded-lg bg-[#8048A8] hover:bg-[#6e3796] text-white text-[11px] font-bold flex items-center gap-1 shadow-xs transition-colors cursor-pointer"
            >
              <Eye className="w-3 h-3" />
              <span>Preview</span>
            </button>

            <button
              type="button"
              disabled={!!downloadProgress}
              onClick={() => download([file])}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-[#2C2E40] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E202E] transition-colors flex items-center justify-center cursor-pointer"
              title="Download file"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-transparent text-slate-900 dark:text-slate-100 flex flex-col justify-between transition-colors duration-200">
      {/* Top Header Bar matching SemesterDataPage */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#000000]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#222228] px-3 sm:px-6 transition-colors duration-200">
        <div className="max-w-6xl mx-auto h-14 sm:h-[60px] flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-1.5 sm:gap-3 flex-shrink-0 min-w-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate(ROUTES.DASHBOARD)}
              leftIcon={<ArrowLeft className="w-4 h-4" />}
              className="hidden sm:inline-flex px-2 sm:px-3 text-xs flex-shrink-0 min-h-[36px]"
            >
              <span>Dashboard</span>
            </Button>
            <div className="hidden sm:block h-4 w-px bg-slate-200 dark:bg-zinc-800 flex-shrink-0" />

            <div className="flex items-center gap-2 min-w-0">
              {canGoBack ? (
                <button
                  type="button"
                  onClick={handleGoBack}
                  className="sm:hidden w-8 h-8 rounded-lg bg-[#8048A8]/12 dark:bg-[#8048A8]/20 border border-[#8048A8]/30 flex items-center justify-center text-[#8048A8] dark:text-[#D1A7FF] active:scale-95 transition-all flex-shrink-0 cursor-pointer"
                  title={isSearching ? 'Clear search' : 'Back to previous folder'}
                  aria-label="Back to previous folder"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              ) : (
                <div className="sm:hidden w-7 h-7 rounded-lg bg-slate-900 dark:bg-[#16161B] border border-slate-700/50 dark:border-[#8048A8]/40 flex items-center justify-center text-[#F8D299] shadow-sm flex-shrink-0">
                  <FolderOpen className="w-3.5 h-3.5 text-[#F8D299]" />
                </div>
              )}
              <div className="hidden sm:flex w-8 h-8 rounded-lg bg-slate-900 dark:bg-[#16161B] border border-slate-700/50 dark:border-[#8048A8]/40 items-center justify-center text-[#F8D299] shadow-sm flex-shrink-0">
                <FolderOpen className="w-4 h-4 text-[#F8D299]" />
              </div>
              <div>
                <h1 className="hidden lg:block text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-tight truncate">
                  Study Material
                </h1>
              </div>
            </div>
          </div>

          {/* Center: Search Bar */}
          <div className="relative flex-1 min-w-0 max-w-xs sm:max-w-md mx-1 sm:mx-3">
            <div className="relative flex items-center min-w-0">
              <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400 dark:text-zinc-400 absolute left-3 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search file and folder names"
                className="w-full min-w-0 pl-8 sm:pl-9 pr-8 py-1.5 sm:py-2 text-xs sm:text-sm rounded-full bg-slate-50 dark:bg-[#151621] border border-slate-200 dark:border-[#282A3A] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#8048A8]/40 focus:border-[#8048A8] transition-all shadow-sm"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 p-0.5 rounded-full hover:bg-slate-200 dark:hover:bg-zinc-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Right Header Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => loadTree(selectedSemester, true)}
              disabled={isRefreshing}
              className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl border border-slate-200 dark:border-[#282A3A] hover:bg-slate-100 dark:hover:bg-[#1E202E] text-slate-700 dark:text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
              title="Refresh study material"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#8048A8]' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <NotificationBell />
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-6xl mx-auto w-full px-3 sm:px-6 py-4 sm:py-6 pb-24 sm:pb-8 flex-1 space-y-4 sm:space-y-6">
        {/* SELECT SEMESTER Bar */}
        <SemesterSelector
          currentSemester={selectedSemester}
          availableSemesters={ALL_SEMESTERS}
          onSelectSemester={handleSemesterChange}
          label="SELECT SEMESTER"
          badgeText={`${folders.length} Folder${folders.length === 1 ? '' : 's'} • ${files.length} File${files.length === 1 ? '' : 's'}`}
        />

        {/* Breadcrumb & Folder Navigation Arrows Bar */}
        {!isLoading && rootFolderId && (
          <div className="relative flex h-10 w-full min-w-0 items-center gap-1 px-1 sm:px-2 rounded-xl border border-slate-200/90 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] shadow-xs">
            <nav ref={pathRef} aria-label="Current folder" className="flex min-w-0 flex-1 items-center sm:hidden">
              {breadcrumbs.length || isSearching ? (
                <>
                  <button type="button" aria-label={isSearching ? 'Back to folder' : 'Up to parent folder'}
                    onClick={isSearching ? handleGoBack : handleNavigateUp}
                    className="grid size-9 shrink-0 place-items-center text-slate-600 dark:text-slate-300">
                    <ChevronLeft size={18}/>
                  </button>
                  <button type="button" ref={pathButton} aria-expanded={pathOpen} aria-controls="mobile-folder-path"
                    onClick={() => setPathOpen(open => !open)}
                    className="flex h-9 min-w-0 flex-1 items-center gap-1.5 text-[13px] font-semibold text-[#8048A8] dark:text-[#D1A7FF]">
                    <span className="truncate" aria-current="page">{currentLabel}</span>
                    <ChevronDown size={15} className={`shrink-0 transition-transform ${pathOpen ? 'rotate-180' : ''}`}/>
                  </button>
                </>
              ) : (
                <span aria-current="page" className="flex items-center gap-2 px-2 text-[13px] font-semibold text-[#8048A8] dark:text-[#D1A7FF]">
                  <Home size={16}/>{currentLabel}
                </span>
              )}
              {pathOpen && (
                <div id="mobile-folder-path" className="absolute inset-x-0 top-full z-30 mt-1.5 max-h-[45dvh] overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-[#2A2B3D] dark:bg-[#151621]">
                  {[{id: rootFolderId, name: 'Sem ' + selectedSemester}, ...breadcrumbs].map(folder => (
                    <button key={folder.id} type="button"
                      onClick={() => { setPathOpen(false); openFolder(folder.id); }}
                      className={`flex min-h-10 w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium ${folder.id === activeFolderId && !isSearching
                        ? 'bg-purple-500/10 text-[#8048A8] dark:text-[#D1A7FF]' : 'active:bg-slate-100 dark:active:bg-white/5'}`}>
                      {folder.id === rootFolderId ? <Home size={15}/> : <Folder size={15} className="shrink-0 text-amber-500"/>}
                      <span className="min-w-0 flex-1 break-words">{folder.name}</span>
                      {folder.id === activeFolderId && !isSearching && <Check size={15} className="shrink-0"/>}
                    </button>
                  ))}
                </div>
              )}
            </nav>
            {/* Desktop history and breadcrumb trail */}
            <div className="hidden sm:inline-flex items-center shrink-0 border-r border-slate-200 dark:border-[#2C2E40] pr-1">
              <button
                type="button"
                onClick={handleGoBack}
                disabled={!canGoBack}
                className="w-8 h-8 sm:w-7 sm:h-7 rounded-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#25273A] hover:text-[#8048A8] dark:hover:text-[#D1A7FF] disabled:opacity-35 disabled:pointer-events-none transition-all cursor-pointer touch-manipulation"
                title="Go back"
                aria-label="Go back"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleGoForward}
                disabled={!canGoForward}
                className="w-8 h-8 sm:w-7 sm:h-7 rounded-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#25273A] hover:text-[#8048A8] dark:hover:text-[#D1A7FF] disabled:opacity-35 disabled:pointer-events-none transition-all cursor-pointer touch-manipulation"
                title="Go forward"
                aria-label="Go forward"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleNavigateUp}
                disabled={activeFolderId === rootFolderId || isSearching}
                className="w-8 h-8 sm:w-7 sm:h-7 rounded-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#25273A] hover:text-[#8048A8] dark:hover:text-[#D1A7FF] disabled:opacity-35 disabled:pointer-events-none transition-all cursor-pointer touch-manipulation"
                title="Up to parent folder"
                aria-label="Up to parent folder"
              >
                <CornerLeftUp className="w-3.5 h-3.5" />
              </button>
            </div>

            <nav
              ref={trailRef}
              aria-label="Folder breadcrumbs"
              className="hidden sm:flex flex-1 min-w-0 items-center overflow-x-auto overscroll-x-contain no-scrollbar whitespace-nowrap text-xs"
            >
              <button
                type="button"
                onClick={() => openFolder(rootFolderId)}
                aria-current={activeFolderId === rootFolderId && !isSearching ? "page" : undefined}
                className={`inline-flex shrink-0 items-center gap-1 px-1.5 h-8 rounded-md font-semibold transition-colors cursor-pointer ${
                  activeFolderId === rootFolderId && !isSearching
                    ? 'bg-[#8048A8]/12 text-[#8048A8] dark:text-[#D1A7FF]'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E202E]'
                }`}
              >
                <Home className="w-3.5 h-3.5" />
                <span>Sem {selectedSemester}</span>
              </button>

              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1 && !isSearching;
                return (
                  <React.Fragment key={crumb.id}>
                    <ChevronRight className="w-3 h-3 text-slate-400 flex-shrink-0" />
                    <button
                      type="button"
                      onClick={() => openFolder(crumb.id)}
                      title={crumb.name}
                      aria-current={isLast ? "page" : undefined}
                      className={`shrink-0 px-1.5 h-8 rounded-md font-medium transition-colors cursor-pointer truncate max-w-[85%] sm:max-w-[min(85%,16rem)] ${
                        isLast
                          ? 'bg-[#8048A8]/12 text-[#8048A8] dark:text-[#D1A7FF] font-bold'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E202E]'
                      }`}
                    >
                      {crumb.name}
                    </button>
                  </React.Fragment>
                );
              })}

              {isSearching && (
                <>
                  <ChevronRight className="w-3 h-3 text-slate-400 flex-shrink-0" />
                  <span aria-current="page" className="shrink-0 px-2 py-0.5 rounded-lg bg-purple-500/10 text-[#8048A8] dark:text-[#D1A7FF] font-bold">
                    Search results
                  </span>
                </>
              )}
            </nav>
            <div role="group" aria-label="View" className="flex shrink-0 border-l border-slate-200 dark:border-slate-700 pl-1">
              {[false, true].map(row => (
                <button key={String(row)} title={row ? 'List view' : 'Grid view'} aria-pressed={list === row}
                  onClick={() => {
                    setList(row);
                    try { localStorage.setItem('study-view', row ? 'list' : 'grid'); } catch { /* Private mode */ }
                  }}
                  className="grid place-items-center size-8 rounded-lg text-slate-500 dark:text-slate-300 aria-pressed:bg-purple-500/10 aria-pressed:text-[#8048A8] dark:aria-pressed:text-[#D1A7FF]">
                  {row ? <List size={17}/> : <LayoutGrid size={16}/>}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Loading State */}
        {isLoading ? (
          <div role="status" aria-label="Loading study material" className="space-y-5 motion-safe:animate-pulse">
            <div className="h-10 rounded-xl bg-slate-200 dark:bg-zinc-800"/>
            <div className={layout}>
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="flex items-center gap-3 rounded-xl bg-white dark:bg-[#151621] p-4">
                  <div className="size-10 rounded-lg bg-slate-100 dark:bg-zinc-800"/>
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-3/4 rounded bg-slate-200 dark:bg-zinc-700"/>
                    <div className="h-2 w-1/3 rounded bg-slate-100 dark:bg-zinc-800"/>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : tree && !tree.success && folders.length === 0 && files.length === 0 ? (
          <div className="p-8 sm:p-12 rounded-2xl border border-dashed border-rose-300 dark:border-rose-900/50 bg-white dark:bg-[#151621] text-center max-w-xl mx-auto space-y-2">
            <HardDrive className="w-8 h-8 text-rose-500 mx-auto" />
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
              Could not load Semester {selectedSemester} Study Material
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {tree.error || 'Unable to load study material right now. Please try refreshing.'}
            </p>
          </div>
        ) : visibleFolders.length === 0 && visibleFiles.length === 0 ? (
          <div className="p-8 sm:p-12 rounded-2xl border border-dashed border-slate-300 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] text-center max-w-xl mx-auto">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-[#1E202E] border border-slate-200 dark:border-[#2C2E40] flex items-center justify-center mx-auto mb-3">
              {isSearching ? (
                <Search className="w-6 h-6 text-[#8048A8] dark:text-[#D1A7FF]" />
              ) : (
                <FolderOpen className="w-6 h-6 text-[#8048A8] dark:text-[#D1A7FF]" />
              )}
            </div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white mb-1">
              {isSearching ? 'No matching folders or files' : 'This folder is empty'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {isSearching
                ? `Nothing in Semester ${selectedSemester} matched "${searchQuery}".`
                : `No subfolders or files inside this Semester ${selectedSemester} directory yet.`}
            </p>
            {isSearching && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="mt-4 px-4 py-2 rounded-xl bg-[#8048A8] hover:bg-[#6c3990] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Clear Search</span>
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {/* Subfolders Section */}
            {visibleFolders.length > 0 && (
              <section className={selectedFilesList.length && !visibleFiles.length ? 'space-y-3 pb-20' : 'space-y-3'}>
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Folder className="w-3.5 h-3.5 text-amber-500" />
                    <span>
                      {isSearching ? 'Matching Folders' : 'Folders'} ({visibleFolders.length})
                    </span>
                  </h2>
                </div>

                <div className={layout}>
                  {visibleFolders.map(folder => {
                    const contents = folderContents.get(folder.id) ?? [];
                    const count = contents.reduce((n, file) => n + Number(selectedFilesMap.has(file.id)), 0);
                    const full = contents.length > 0 && count === contents.length;
                    const state = full ? true : count ? 'mixed' : false;
                    return (
                      <div key={folder.id}
                        className={`flex min-w-0 items-center gap-1 rounded-2xl border px-2 shadow-sm transition-colors hover:border-[#8048A8]/60 ${list ? 'py-2' : 'py-3.5'} ${count ? 'border-[#8048A8] bg-purple-50 dark:bg-[#1C1629]' : 'border-slate-200 dark:border-[#2A2B3D] bg-white dark:bg-[#151621]'}`}>
                        <SelectionBox label={'Select folder ' + folder.name} checked={state}
                          disabled={!contents.length} onToggle={() => toggleGroup(contents)}/>
                        <button
                          title={folder.name}
                          type="button"
                          onClick={() => {
                            activityService.trackItemOpen(
                              'Study Material',
                              `Opened folder: ${folder.path || folder.name}`
                            );
                            openFolder(folder.id);
                          }}
                          className="group flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <div className="grid size-8 shrink-0 place-items-center rounded-xl bg-amber-50 dark:bg-amber-950/35">
                              <Folder className="w-5 h-5 text-amber-500" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate group-hover:text-[#8048A8] dark:group-hover:text-[#D1A7FF] transition-colors">
                                {folder.name}
                              </h3>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {count > 0 && !full && count + ' selected · '}
                                {isSearching && folder.path !== folder.name
                                  ? `${folder.path} • `
                                  : ''}
                                {folder.directSubfolderCount > 0
                                  ? `${folder.directSubfolderCount} folder${
                                      folder.directSubfolderCount === 1 ? '' : 's'
                                    } • `
                                  : ''}
                                {contents.length} file{contents.length === 1 ? '' : 's'}
                              </p>
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#8048A8] dark:group-hover:text-[#D1A7FF] group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                        </button>
                        <button type="button" disabled={!contents.length || !!downloadProgress}
                          title={contents.length ? 'Download folder as ZIP' : 'Empty folder'}
                          aria-label={'Download folder ' + folder.name} onClick={() => download(contents, folder)}
                          className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-purple-500/10 hover:text-[#8048A8] disabled:opacity-30">
                          <Download size={16}/>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Files Section */}
            {visibleFiles.length > 0 && (
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Showing{' '}
                    <strong className="text-slate-900 dark:text-white">{visibleFiles.length}</strong>{' '}
                    file{visibleFiles.length === 1 ? '' : 's'}
                    {isSearching && (
                      <span className="ml-1 text-slate-400">
                        matching &ldquo;
                        <span className="text-slate-700 dark:text-slate-200 font-medium">
                          {searchQuery}
                        </span>
                        &rdquo;
                      </span>
                    )}
                  </p>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setIsSelectionMode((v) => !v)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                        isSelectionMode
                          ? 'bg-[#8048A8] border-[#8048A8] text-white'
                          : 'bg-white dark:bg-[#151621] border-slate-200 dark:border-[#2C2E40] text-slate-700 dark:text-slate-200 hover:border-[#8048A8]'
                      }`}
                    >
                      {isSelectionMode ? (
                        <CheckSquare className="w-3.5 h-3.5" />
                      ) : (
                        <Square className="w-3.5 h-3.5" />
                      )}
                      <span>{isSelectionMode ? 'Done Selecting' : 'Select'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleGroup(visibleFiles)}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-[#2C2E40] bg-white dark:bg-[#151621] text-slate-700 dark:text-slate-200 hover:border-[#8048A8] hover:text-[#8048A8] dark:hover:text-[#D1A7FF] transition-colors cursor-pointer"
                    >
                      {allVisibleSelected ? 'Deselect All' : `Select All (${visibleFiles.length})`}
                    </button>

                    {isSearching && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="text-xs text-[#8048A8] dark:text-[#D1A7FF] hover:underline font-medium cursor-pointer ml-1"
                      >
                        Clear search
                      </button>
                    )}
                  </div>
                </div>

                <div
                  className={`${layout} ${
                    selectedFilesList.length > 0 ? 'pb-20 sm:pb-16' : ''
                  }`}
                >
                  {visibleFiles.map(renderFileCard)}
                </div>
              </section>
            )}
          </div>
        )}
      </main>

      {/* Floating Multi-Select Batch Download Bar */}
      {selectedFilesList.length > 0 && !downloadProgress && (
        <div className="fixed bottom-[76px] md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-2xl px-3.5 py-2.5 rounded-2xl bg-slate-900/95 dark:bg-[#161522]/95 text-white backdrop-blur-xl border border-slate-700/80 dark:border-[#8048A8]/50 shadow-2xl flex items-center justify-between gap-2.5 animate-fade-in">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#8048A8] text-white font-extrabold text-xs flex items-center justify-center flex-shrink-0">
              {selectedFilesList.length}
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate">
                {selectedFilesList.length} file{selectedFilesList.length === 1 ? '' : 's'}<span className="hidden sm:inline"> selected</span>
              </p>
              <p className="text-[10px] sm:text-[11px] text-slate-300 truncate">
                {selectedTotalBytes > 0
                  ? `Total size: ${formatFileSize(selectedTotalBytes)}`
                  : 'Ready to download'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => download(selectedFilesList)}
              disabled={Boolean(downloadProgress)}
              className="px-3 sm:px-4 py-2 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] disabled:opacity-70 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer touch-manipulation"
            >
              {selectedFilesList.length > 1
                ? <><FileArchive size={15}/> Download ZIP</>
                : <><Download size={15}/> Download</>}
            </button>

            <button
              type="button"
              onClick={clearSelection}
              disabled={Boolean(downloadProgress)}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white disabled:opacity-50 transition-colors cursor-pointer"
              title="Clear selection"
              aria-label="Clear selection"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Live Google Drive Preview Modal */}
      {downloadError && (
        <div role="alert" className="fixed z-[75] top-20 left-1/2 -translate-x-1/2 flex items-center gap-3 w-[min(90vw,26rem)] rounded-xl bg-slate-900 p-4 text-white text-sm shadow-lg">
          <span className="min-w-0 break-words">{downloadError}</span>
          <button aria-label="Dismiss" onClick={() => setDownloadError('')}><X size={18}/></button>
        </div>
      )}
      {downloadProgress && (
        <div role="status" className="fixed bottom-24 md:bottom-8 left-1/2 -translate-x-1/2 z-[70] w-[min(90vw,24rem)] rounded-xl shadow-xl bg-slate-900 text-white p-4 text-xs">
          {downloadProgress.completed === downloadProgress.total ? (
            downloadProgress.external ? 'Check browser downloads for Drive transfers' : downloadProgress.zip ? 'ZIP sent to browser downloads' : 'Sent to browser downloads'
          ) : (
            <>
              <div className="flex justify-between gap-3">
                <span className="truncate">{downloadProgress.zip && 'Creating ZIP · '}{downloadProgress.name}</span>
                <span className="shrink-0">{downloadProgress.completed + 1} / {downloadProgress.total}</span>
              </div>
              <progress aria-label="Download progress" className="w-full h-1.5 my-2 accent-purple-400"
                max={downloadProgress.size || undefined} value={downloadProgress.size ? downloadProgress.loaded : undefined}/>
              <button className="float-right underline" onClick={() => transfer.current?.abort()}>Cancel</button>
              {downloadProgress.loaded ? formatFileSize(downloadProgress.loaded) : 'Preparing download'}
              {downloadProgress.size > 0 && ' / ' + formatFileSize(downloadProgress.size) + ' · ' + Math.min(100, Math.floor(100 * downloadProgress.loaded / downloadProgress.size)) + '%'}
            </>
          )}
        </div>
      )}
      <FilePreviewModal file={previewFile} downloading={!!downloadProgress} onDownload={() => previewFile && download([previewFile])} onClose={() => setPreviewFile(null)} />
    </div>
  );
};

export default StudyMaterialPage;
