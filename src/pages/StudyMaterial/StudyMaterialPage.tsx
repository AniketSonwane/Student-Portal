import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  CheckSquare,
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
  Loader2,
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
import { LoadingState } from '../../components/common/LoadingState';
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
  const [downloadProgress, setDownloadProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);

  useEffect(() => {
    activityService.trackPageOpen('Study Material');
  }, []);

  const loadTree = async (semester: number, forceRefresh = false) => {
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
      setTree(res);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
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
    while (cursorId && cursorId !== rootFolderId && safety < 10) {
      const f = folderMap.get(cursorId);
      if (!f) break;
      trail.unshift(f);
      cursorId = f.parentId;
      safety++;
    }
    return trail;
  }, [activeFolderId, rootFolderId, folderMap]);

  const isSearching = searchQuery.trim().length > 0;
  const trimmedQuery = searchQuery.trim().toLowerCase();

  // Visible folders (either matching global search OR direct children of activeFolderId)
  const visibleFolders = useMemo(() => {
    if (isSearching) {
      return folders.filter(
        (f) =>
          f.name.toLowerCase().includes(trimmedQuery) ||
          f.path.toLowerCase().includes(trimmedQuery)
      );
    }
    return folders.filter((f) => f.parentId === activeFolderId);
  }, [folders, activeFolderId, isSearching, trimmedQuery]);

  // Visible files (either matching global search OR direct files in activeFolderId)
  const visibleFiles = useMemo(() => {
    if (isSearching) {
      return files.filter(
        (f) =>
          f.name.toLowerCase().includes(trimmedQuery) ||
          f.topic.toLowerCase().includes(trimmedQuery) ||
          f.subject.toLowerCase().includes(trimmedQuery) ||
          f.extension.toLowerCase().includes(trimmedQuery) ||
          f.folderPath.toLowerCase().includes(trimmedQuery)
      );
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

  const toggleSelectAllVisible = () => {
    setSelectedFilesMap((prev) => {
      const next = new Map(prev);
      if (allVisibleSelected) {
        visibleFiles.forEach((f) => next.delete(f.id));
      } else {
        visibleFiles.forEach((f) => next.set(f.id, f));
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

  const handleDownloadSelected = async () => {
    if (selectedFilesList.length === 0 || downloadProgress) return;
    activityService.trackDownload(
      'Study Material',
      `Batch downloaded ${selectedFilesList.length} files`
    );
    setDownloadProgress({ completed: 0, total: selectedFilesList.length });
    try {
      await studyMaterialService.downloadMultipleFiles(
        selectedFilesList,
        (completed, total) => {
          setDownloadProgress({ completed, total });
        }
      );
    } finally {
      setTimeout(() => {
        setDownloadProgress(null);
      }, 600);
    }
  };

  const renderFileCard = (file: StudyMaterialFile) => {
    const isSelected = selectedFilesMap.has(file.id);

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
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFileSelection(file);
                }}
                aria-label={isSelected ? `Deselect ${file.name}` : `Select ${file.name}`}
                title={isSelected ? 'Deselect file' : 'Select file for batch download'}
                className={`w-6 h-6 rounded-md border flex items-center justify-center flex-shrink-0 transition-all cursor-pointer touch-manipulation ${
                  isSelected
                    ? 'bg-[#8048A8] border-[#8048A8] text-white shadow-xs'
                    : 'bg-slate-50 dark:bg-[#1E202E] border-slate-300 dark:border-[#34374C] text-transparent hover:border-[#8048A8] dark:hover:border-[#D1A7FF]'
                }`}
              >
                <Check className="w-3.5 h-3.5 stroke-[3]" />
              </button>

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
              onClick={() => {
                activityService.trackItemOpen('Study Material', `Previewed: ${file.name}`);
                setPreviewFile(file);
              }}
              className="px-2.5 py-1.5 rounded-lg bg-[#8048A8] hover:bg-[#6e3796] text-white text-[11px] font-bold flex items-center gap-1 shadow-xs transition-colors cursor-pointer"
            >
              <Eye className="w-3 h-3" />
              <span>Preview</span>
            </button>

            <button
              type="button"
              onClick={() => {
                activityService.trackDownload('Study Material', `Downloaded: ${file.name}`);
                studyMaterialService.downloadFile(file);
              }}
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
                placeholder="Search folders, subjects, or files..."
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
          <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 sm:px-3.5 py-2.5 rounded-2xl border border-slate-200/90 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] shadow-xs">
            <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
              {/* Explorer-style Back / Forward / Up Navigation Arrows */}
              <div className="inline-flex items-center gap-1 p-0.5 rounded-xl bg-slate-100/90 dark:bg-[#1A1B28] border border-slate-200/80 dark:border-[#2C2E40] flex-shrink-0">
                <button
                  type="button"
                  onClick={handleGoBack}
                  disabled={!canGoBack}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-[#25273A] hover:text-[#8048A8] dark:hover:text-[#D1A7FF] disabled:opacity-35 disabled:pointer-events-none transition-all cursor-pointer touch-manipulation"
                  title="Go back"
                  aria-label="Go back"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleGoForward}
                  disabled={!canGoForward}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-[#25273A] hover:text-[#8048A8] dark:hover:text-[#D1A7FF] disabled:opacity-35 disabled:pointer-events-none transition-all cursor-pointer touch-manipulation"
                  title="Go forward"
                  aria-label="Go forward"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleNavigateUp}
                  disabled={activeFolderId === rootFolderId || isSearching}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-[#25273A] hover:text-[#8048A8] dark:hover:text-[#D1A7FF] disabled:opacity-35 disabled:pointer-events-none transition-all cursor-pointer touch-manipulation"
                  title="Up to parent folder"
                  aria-label="Up to parent folder"
                >
                  <CornerLeftUp className="w-3.5 h-3.5" />
                </button>
              </div>

              <nav
                aria-label="Folder breadcrumbs"
                className="flex items-center flex-wrap gap-1 text-xs min-w-0"
              >
                <button
                  type="button"
                  onClick={() => openFolder(rootFolderId)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer ${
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
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                      <button
                        type="button"
                        onClick={() => openFolder(crumb.id)}
                        className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer truncate max-w-[160px] sm:max-w-xs ${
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
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                    <span className="px-2 py-0.5 rounded-lg bg-purple-500/10 text-[#8048A8] dark:text-[#D1A7FF] font-bold">
                      Search results
                    </span>
                  </>
                )}
              </nav>
            </div>
          </div>
        )}

        {/* Loading State */}
        {isLoading ? (
          <div className="py-20 flex justify-center">
            <LoadingState message={`Loading Semester ${selectedSemester} study material folders...`} />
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
              <section className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Folder className="w-3.5 h-3.5 text-amber-500" />
                    <span>
                      {isSearching ? 'Matching Folders' : 'Folders'} ({visibleFolders.length})
                    </span>
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-3.5">
                  {visibleFolders.map((folder) => (
                    <button
                      key={folder.id}
                      type="button"
                      onClick={() => {
                        activityService.trackItemOpen(
                          'Study Material',
                          `Opened folder: ${folder.path || folder.name}`
                        );
                        openFolder(folder.id);
                      }}
                      className="text-left min-w-0 rounded-2xl border border-slate-200/90 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] p-4 shadow-[0_4px_20px_rgba(0,0,0,0.06)] dark:shadow-[0_8px_28px_rgba(0,0,0,0.55)] hover:border-[#8048A8]/70 dark:hover:border-[#9D5BD2]/70 hover:-translate-y-0.5 transition-all cursor-pointer flex items-center justify-between gap-3 group"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/40 flex items-center justify-center flex-shrink-0 group-hover:scale-105 transition-transform">
                          <Folder className="w-5 h-5 text-amber-500" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate group-hover:text-[#8048A8] dark:group-hover:text-[#D1A7FF] transition-colors">
                            {folder.name}
                          </h3>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {isSearching && folder.path !== folder.name
                              ? `${folder.path} • `
                              : ''}
                            {folder.directSubfolderCount > 0
                              ? `${folder.directSubfolderCount} folder${
                                  folder.directSubfolderCount === 1 ? '' : 's'
                                } • `
                              : ''}
                            {folder.totalFileCount} file{folder.totalFileCount === 1 ? '' : 's'}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#8048A8] dark:group-hover:text-[#D1A7FF] group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                    </button>
                  ))}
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
                      onClick={toggleSelectAllVisible}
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
                  className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4 ${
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
      {selectedFilesList.length > 0 && (
        <div className="fixed bottom-[76px] md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-2xl px-3.5 py-2.5 rounded-2xl bg-slate-900/95 dark:bg-[#161522]/95 text-white backdrop-blur-xl border border-slate-700/80 dark:border-[#8048A8]/50 shadow-2xl flex items-center justify-between gap-2.5 animate-fade-in">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#8048A8] text-white font-extrabold text-xs flex items-center justify-center flex-shrink-0">
              {selectedFilesList.length}
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate">
                {selectedFilesList.length} file{selectedFilesList.length === 1 ? '' : 's'} selected
              </p>
              <p className="text-[10px] sm:text-[11px] text-slate-300 truncate">
                {downloadProgress
                  ? `Downloading ${downloadProgress.completed} of ${downloadProgress.total}...`
                  : selectedTotalBytes > 0
                  ? `Total size: ${formatFileSize(selectedTotalBytes)}`
                  : 'Ready to download'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={handleDownloadSelected}
              disabled={Boolean(downloadProgress)}
              className="px-3 sm:px-4 py-2 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] disabled:opacity-70 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer touch-manipulation"
            >
              {downloadProgress ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>
                {downloadProgress
                  ? `${downloadProgress.completed}/${downloadProgress.total}`
                  : 'Download Selected'}
              </span>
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
      <FilePreviewModal file={previewFile} onClose={() => setPreviewFile(null)} />
    </div>
  );
};

export default StudyMaterialPage;
