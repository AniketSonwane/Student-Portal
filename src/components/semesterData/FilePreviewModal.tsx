import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  X,
  ExternalLink,
  Download,
  Maximize2,
  Minimize2,
  FileText,
  FileSpreadsheet,
  Presentation,
  Image as ImageIcon,
  File,
  AlertCircle,
  Minus,
  Plus,
  RotateCw,
} from 'lucide-react';
import { SemesterDriveFile, SemesterFileType } from '../../services/semesterData';
import { GOOGLE_DRIVE_API_KEY } from '../../config/sheetsConfig';
import { activityService } from '../../services/activityService';
import { MobilePdf } from './MobilePdf';
import { usePageScrollLock } from '../../utils/scrollLock';

const ExcelPreview = React.lazy(() =>
  import('./ExcelPreview').then((m) => ({ default: m.ExcelPreview }))
);

type ViewerMode = 'native' | 'drive' | 'office' | 'gview';

const PLAIN_TEXT_EXTS = new Set(['txt', 'md', 'log', 'json']);

function isGoogleAppsMime(mimeType?: string): boolean {
  return Boolean(mimeType?.startsWith('application/vnd.google-apps.'));
}

function isPlainTextFile(file: SemesterDriveFile): boolean {
  if (isGoogleAppsMime(file.mimeType)) return false;
  const ext = (file.extension || '').toLowerCase();
  const mime = (file.mimeType || '').toLowerCase();
  if (ext === 'csv' || mime === 'text/csv') return false;
  return PLAIN_TEXT_EXTS.has(ext) || mime === 'text/plain' || mime === 'text/markdown';
}

function buildDriveMediaUrl(fileId: string): string {
  return `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    fileId
  )}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(GOOGLE_DRIVE_API_KEY)}`;
}

function buildEffectiveDownloadUrl(file: SemesterDriveFile): string {
  if (GOOGLE_DRIVE_API_KEY && isGoogleAppsMime(file.mimeType)) {
    const targetMime =
      file.mimeType === 'application/vnd.google-apps.spreadsheet'
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'application/pdf';
    return `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      file.id
    )}/export?mimeType=${encodeURIComponent(targetMime)}&key=${encodeURIComponent(
      GOOGLE_DRIVE_API_KEY
    )}`;
  }
  return file.downloadUrl;
}

function defaultViewerMode(file: SemesterDriveFile | null): ViewerMode {
  if (!file) return 'drive';
  if (!GOOGLE_DRIVE_API_KEY) return 'drive';
  if (file.fileType === 'pdf' || file.fileType === 'image' || file.fileType === 'excel') {
    return 'native';
  }
  if (isGoogleAppsMime(file.mimeType)) {
    // Google Docs & Slides export cleanly to PDF into native viewer
    return 'native';
  }
  if (isPlainTextFile(file)) {
    return 'native';
  }
  // PPT/PPTX & DOC/DOCX open cleanly in Drive preview (with Office/Docs toggles in footer)
  return 'drive';
}

interface TextPreviewProps {
  id: string;
  onReady: () => void;
  onFallback: () => void;
  onProgress?: (label: string) => void;
}

const TextPreview: React.FC<TextPreviewProps> = ({ id, onReady, onFallback, onProgress }) => {
  const [content, setContent] = useState<string>('');
  const [truncated, setTruncated] = useState(false);

  useEffect(() => {
    let closed = false;
    const ctrl = new AbortController();
    onProgress?.('Loading text file…');
    fetch(buildDriveMediaUrl(id), { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        if (closed) return;
        const limit = 200_000;
        if (text.length > limit) {
          setContent(text.slice(0, limit));
          setTruncated(true);
        } else {
          setContent(text);
          setTruncated(false);
        }
        onReady();
      })
      .catch((err) => {
        if (!closed && err?.name !== 'AbortError') onFallback();
      });
    return () => {
      closed = true;
      ctrl.abort();
    };
  }, [id, onReady, onFallback, onProgress]);

  return (
    <div className="absolute inset-0 overflow-auto overscroll-contain bg-white dark:bg-[#0F1017] p-4 sm:p-6">
      <pre className="text-xs sm:text-[13px] font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words leading-relaxed max-w-4xl mx-auto">
        {content}
      </pre>
      {truncated && (
        <p className="mt-4 text-center text-[11px] text-amber-600 dark:text-amber-400">
          Preview truncated at 200 KB — download for the full file.
        </p>
      )}
    </div>
  );
};

interface FilePreviewModalProps {
  file: SemesterDriveFile | null;
  onDownload?: () => void;
  downloading?: boolean;
  onClose: () => void;
}

export const FilePreviewModal: React.FC<FilePreviewModalProps> = ({
  file,
  onClose,
  onDownload,
  downloading,
}) => {
  const mobile = useMemo(
    () => window.matchMedia('(max-width: 767px), (pointer: coarse)').matches,
    [file?.id]
  );

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [viewerMode, setViewerMode] = useState<ViewerMode>('drive');
  const [isLoading, setIsLoading] = useState(true);
  const [progressLabel, setProgressLabel] = useState('Loading preview…');
  const [hasError, setHasError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Image viewer state
  const [imgStage, setImgStage] = useState<'media' | 'thumbnail'>('media');
  const [imgZoom, setImgZoom] = useState(100);
  const [imgRotation, setImgRotation] = useState(0);

  const markReady = useCallback(() => {
    setIsLoading(false);
    setHasError(false);
  }, []);

  const handleProgress = useCallback((label: string) => {
    setProgressLabel(label);
  }, []);

  const fallbackToDrive = useCallback(() => {
    setViewerMode('drive');
    setIsLoading(true);
    setHasError(false);
    setProgressLabel('Switching to Drive viewer…');
  }, []);

  usePageScrollLock(Boolean(file));

  // Reset state cleanly whenever the opened file changes
  useEffect(() => {
    setIsFullscreen(mobile);
    setViewerMode(defaultViewerMode(file));
    setImgStage(GOOGLE_DRIVE_API_KEY ? 'media' : 'thumbnail');
    setImgZoom(100);
    setImgRotation(0);
    setProgressLabel('Loading preview…');
    if (file) {
      setIsLoading(true);
      setHasError(false);
    }
  }, [file?.id, mobile]);

  // Safety timeout while loading
  useEffect(() => {
    if (!file || !isLoading) return;
    const timeout = window.setTimeout(() => {
      setHasError(true);
      setIsLoading(false);
    }, 25000);
    return () => window.clearTimeout(timeout);
  }, [file, isLoading, viewerMode, attempt]);

  // Escape key closes modal
  useEffect(() => {
    if (!file) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [file, onClose]);

  if (!file) return null;

  const isGoogleApp = isGoogleAppsMime(file.mimeType);
  const isText = isPlainTextFile(file);
  const canUseNative =
    Boolean(GOOGLE_DRIVE_API_KEY) &&
    (file.fileType === 'pdf' ||
      file.fileType === 'image' ||
      file.fileType === 'excel' ||
      isGoogleApp ||
      isText);
  const isOfficeBinary =
    !isGoogleApp && (file.fileType === 'ppt' || file.fileType === 'doc') && !isText;

  const getBadgeConfig = (type: SemesterFileType) => {
    switch (type) {
      case 'pdf':
        return {
          icon: FileText,
          label: 'PDF Document',
          badgeClass: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20',
        };
      case 'ppt':
        return {
          icon: Presentation,
          label: 'Presentation (PPT)',
          badgeClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
        };
      case 'excel':
        return {
          icon: FileSpreadsheet,
          label: 'Spreadsheet (Excel)',
          badgeClass: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
        };
      case 'image':
        return {
          icon: ImageIcon,
          label: 'Image',
          badgeClass: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20',
        };
      case 'doc':
        return {
          icon: FileText,
          label: isText ? 'Text File' : 'Document',
          badgeClass: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20',
        };
      default:
        return {
          icon: File,
          label: 'File',
          badgeClass: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20',
        };
    }
  };

  const badge = getBadgeConfig(file.fileType);
  const IconComponent = badge.icon;
  const effectiveDownloadUrl = buildEffectiveDownloadUrl(file);
  const drivePreviewUrl =
    file.previewUrl || `https://drive.google.com/file/d/${encodeURIComponent(file.id)}/preview`;

  const switchMode = (next: ViewerMode) => {
    setHasError(false);
    setIsLoading(true);
    setProgressLabel(
      next === 'office'
        ? 'Loading Office viewer…'
        : next === 'gview'
          ? 'Loading Docs viewer…'
          : next === 'drive'
            ? 'Loading Drive viewer…'
            : 'Loading preview…'
    );
    if (next === 'native' && file.fileType === 'image') {
      setImgStage(GOOGLE_DRIVE_API_KEY ? 'media' : 'thumbnail');
    }
    setViewerMode(next);
    setAttempt((n) => n + 1);
  };

  const getIframeUrl = (): string => {
    if (viewerMode === 'office' && GOOGLE_DRIVE_API_KEY) {
      return `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(
        buildDriveMediaUrl(file.id)
      )}`;
    }
    if (viewerMode === 'gview' && GOOGLE_DRIVE_API_KEY) {
      return `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(
        buildDriveMediaUrl(file.id)
      )}`;
    }
    return drivePreviewUrl;
  };

  const imageSrc =
    imgStage === 'media' && GOOGLE_DRIVE_API_KEY
      ? buildDriveMediaUrl(file.id)
      : `https://drive.google.com/thumbnail?id=${encodeURIComponent(file.id)}&sz=w2000`;

  const switcherBtn = (mode: ViewerMode, label: string) => (
    <button
      type="button"
      onClick={() => switchMode(mode)}
      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
        viewerMode === mode
          ? 'bg-[#8048A8] text-white'
          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#242636]'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-2 sm:p-4 md:p-6 bg-black/75 backdrop-blur-md animate-fade-in">
      <div className="absolute inset-0" onClick={onClose} />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={file.name}
        className={`relative z-10 w-full bg-white dark:bg-[#151621] border border-slate-200 dark:border-[#282A3A] rounded-2xl shadow-2xl flex flex-col overflow-hidden transition-all duration-200 ${
          isFullscreen ? '!fixed inset-0 h-dvh !rounded-none' : 'h-[94dvh] max-w-5xl'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div className="flex items-center justify-between gap-2 px-3.5 py-3 sm:px-5 sm:py-3.5 border-b border-slate-200 dark:border-[#222434] bg-slate-50/80 dark:bg-[#10111A]/90 backdrop-blur-md flex-shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="hidden sm:flex w-9 h-9 rounded-xl bg-slate-900 dark:bg-[#1C1D2A] border border-slate-800 dark:border-[#2E3044] items-center justify-center text-white flex-shrink-0">
              <IconComponent className="w-4 h-4 text-[#F8D299]" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate max-w-full">
                  {file.topic}
                </h3>
                {file.subject && (
                  <span className="hidden sm:inline truncate max-w-full text-[10px] px-2 py-0.5 rounded-full font-bold bg-[#8048A8]/10 text-[#8048A8] dark:text-[#D1A7FF] border border-[#8048A8]/20">
                    {file.subject}
                  </span>
                )}
                <span
                  className={`hidden sm:inline text-[10px] px-2 py-0.5 rounded-full font-semibold border ${badge.badgeClass}`}
                >
                  {badge.label}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                {file.name}
                {file.formattedSize && file.formattedSize !== '—' ? ` • ${file.formattedSize}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
            <a
              href={effectiveDownloadUrl}
              download={file.name}
              target="_blank"
              rel="noopener noreferrer"
              aria-disabled={downloading}
              onClick={(event) => {
                if (onDownload) {
                  event.preventDefault();
                  if (!downloading) onDownload();
                  return;
                }
                activityService.trackDownload('Semester Data', `${file.name} (${file.subject})`);
              }}
              className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl bg-[#8048A8] hover:bg-[#6c3990] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm"
              title="Download File"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{downloading ? 'Downloading…' : 'Download'}</span>
            </a>

            <button
              type="button"
              onClick={() => setIsFullscreen(!isFullscreen)}
              className="p-1.5 rounded-xl border border-slate-200 dark:border-[#242430] hover:bg-slate-100 dark:hover:bg-[#1A1A22] text-slate-600 dark:text-slate-400 transition-colors flex items-center justify-center cursor-pointer"
              title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl border border-slate-200 dark:border-[#242430] hover:bg-rose-500/10 hover:border-rose-500/30 text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
              title="Close Preview (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Viewer Body */}
        <div className="relative min-h-0 flex-1 w-full bg-slate-100 dark:bg-[#0B0C10] overflow-hidden flex items-center justify-center">
          {isLoading && !hasError && (
            <div
              role="status"
              aria-label={progressLabel}
              className="absolute inset-0 z-10 bg-slate-100 dark:bg-[#0B0C10] p-5 flex flex-col items-center justify-center gap-3"
            >
              <div className="mx-auto w-full max-w-xl rounded-2xl bg-white dark:bg-[#141520] border border-slate-200/70 dark:border-[#242636] shadow-sm p-6 space-y-3">
                <p className="text-xs font-semibold text-[#8048A8] dark:text-[#D1A7FF] text-center">
                  {progressLabel}
                </p>
                <div className="space-y-2.5 motion-safe:animate-pulse">
                  <div className="h-4 w-1/2 rounded bg-slate-200 dark:bg-zinc-700" />
                  <div className="h-3 rounded bg-slate-100 dark:bg-zinc-800" />
                  <div className="h-3 w-5/6 rounded bg-slate-100 dark:bg-zinc-800" />
                  <div className="h-3 w-2/3 rounded bg-slate-100 dark:bg-zinc-800" />
                </div>
              </div>
            </div>
          )}

          {hasError ? (
            <div className="p-8 text-center max-w-md">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-500 flex items-center justify-center mx-auto mb-3">
                <AlertCircle className="w-6 h-6" />
              </div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
                Preview Unavailable in Embedded Mode
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-4 leading-relaxed">
                This file could not be previewed with the current viewer. Try switching viewers below or open/download it directly.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {viewerMode !== 'drive' && (
                  <button
                    type="button"
                    onClick={() => switchMode('drive')}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-[#2A2A36] text-slate-700 dark:text-slate-300 text-xs font-semibold cursor-pointer"
                  >
                    Try Drive Viewer
                  </button>
                )}
                <a
                  href={file.viewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-xl bg-[#8048A8] text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Original File</span>
                </a>
                <a
                  href={effectiveDownloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-[#2A2A36] text-slate-700 dark:text-slate-300 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </a>
              </div>
            </div>
          ) : viewerMode === 'native' &&
            (file.fileType === 'pdf' ||
              (isGoogleApp && file.mimeType !== 'application/vnd.google-apps.spreadsheet')) ? (
            <MobilePdf
              key={`${file.id}:${attempt}:pdf`}
              id={file.id}
              mimeType={file.mimeType}
              onReady={markReady}
              onFallback={fallbackToDrive}
              onProgress={handleProgress}
            />
          ) : viewerMode === 'native' && file.fileType === 'excel' ? (
            <React.Suspense fallback={null}>
              <ExcelPreview
                key={`${file.id}:${attempt}:xlsx`}
                id={file.id}
                name={file.name}
                mimeType={file.mimeType}
                onReady={markReady}
                onFallback={fallbackToDrive}
                onProgress={handleProgress}
              />
            </React.Suspense>
          ) : viewerMode === 'native' && isText ? (
            <TextPreview
              key={`${file.id}:${attempt}:txt`}
              id={file.id}
              onReady={markReady}
              onFallback={fallbackToDrive}
              onProgress={handleProgress}
            />
          ) : viewerMode === 'native' && file.fileType === 'image' ? (
            <div className="absolute inset-0 flex flex-col">
              <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-4 flex items-center justify-center bg-slate-200/70 dark:bg-[#090A0F]">
                <img
                  key={`${file.id}:${imgStage}:${attempt}`}
                  src={imageSrc}
                  alt={file.topic}
                  onLoad={markReady}
                  onError={() => {
                    if (imgStage === 'media') {
                      setImgStage('thumbnail');
                    } else {
                      fallbackToDrive();
                    }
                  }}
                  style={{
                    transform: `scale(${imgZoom / 100}) rotate(${imgRotation}deg)`,
                    transformOrigin: 'center center',
                  }}
                  className="max-h-full max-w-full object-contain rounded-lg shadow-md transition-transform duration-150"
                />
              </div>
              <div className="flex shrink-0 items-center justify-center gap-1 border-t border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold tabular-nums dark:border-[#222434] dark:bg-[#151621]">
                <button
                  type="button"
                  onClick={() => setImgRotation((r) => (r + 90) % 360)}
                  aria-label="Rotate 90 degrees"
                  className="grid size-8 place-items-center rounded-lg hover:bg-slate-100 dark:hover:bg-[#222436] cursor-pointer"
                >
                  <RotateCw size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => setImgZoom((z) => Math.max(25, z - 25))}
                  disabled={imgZoom <= 25}
                  aria-label="Zoom out"
                  className="grid size-8 place-items-center rounded-lg hover:bg-slate-100 dark:hover:bg-[#222436] disabled:opacity-30 cursor-pointer"
                >
                  <Minus size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImgZoom(100);
                    setImgRotation(0);
                  }}
                  className="h-8 px-2 text-[#8048A8] dark:text-[#D1A7FF] hover:bg-slate-100 dark:hover:bg-[#222436] rounded-lg cursor-pointer"
                >
                  {imgZoom}%
                </button>
                <button
                  type="button"
                  onClick={() => setImgZoom((z) => Math.min(400, z + 25))}
                  disabled={imgZoom >= 400}
                  aria-label="Zoom in"
                  className="grid size-8 place-items-center rounded-lg hover:bg-slate-100 dark:hover:bg-[#222436] disabled:opacity-30 cursor-pointer"
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>
          ) : (
            <iframe
              key={`${viewerMode}:${attempt}:${file.id}`}
              src={getIframeUrl()}
              title={file.name}
              className="absolute inset-0 block h-full w-full border-0 bg-white dark:bg-[#0B0C10]"
              allow="autoplay; fullscreen"
              onLoad={markReady}
              onError={() => {
                setIsLoading(false);
                setHasError(true);
              }}
            />
          )}
        </div>

        {/* Bottom Help & Viewer Switcher Bar */}
        <div className="px-3 sm:px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-[#222434] bg-slate-50 dark:bg-[#10111A] text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2 flex-shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isLoading}
              className="font-semibold hover:text-slate-900 dark:hover:text-white disabled:opacity-50 cursor-pointer"
              onClick={() => switchMode(viewerMode)}
            >
              Reload
            </button>

            {(canUseNative || isOfficeBinary) && (
              <div className="flex items-center gap-1 pl-2 border-l border-slate-200 dark:border-[#2A2D40]">
                {canUseNative &&
                  switcherBtn('native', file.fileType === 'excel' ? 'Table' : 'Native')}
                {switcherBtn('drive', 'Drive')}
                {isOfficeBinary && GOOGLE_DRIVE_API_KEY && (
                  <>
                    {switcherBtn('office', 'Office')}
                    {switcherBtn('gview', 'Docs')}
                  </>
                )}
              </div>
            )}
          </div>

          <a
            href={file.viewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#8048A8] dark:text-[#D1A7FF] hover:underline flex items-center gap-1"
          >
            <span>Open in Drive</span>
            <ExternalLink className="w-2.5 h-2.5" />
          </a>
        </div>
      </div>
    </div>
  );
};
