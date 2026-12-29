import { useCallback, useEffect, useRef, useState } from 'react';
import { Minus, Plus, RotateCw } from 'lucide-react';
import type { PDFDocumentProxy, PDFDocumentLoadingTask, RenderTask } from 'pdfjs-dist';
import { GOOGLE_DRIVE_API_KEY } from '../../config/sheetsConfig';

interface Props {
  id: string;
  mimeType?: string;
  onReady: () => void;
  onFallback: () => void;
  onProgress?: (label: string) => void;
}

interface PageSlotProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  viewportSize: { width: number; height: number };
  zoom: number;
  rotation: number;
  defaultRatio: { width: number; height: number };
  scrollRoot: HTMLDivElement | null;
  onFirstRender?: () => void;
  onFallback: () => void;
}

function PdfPageSlot({
  doc,
  pageNumber,
  viewportSize,
  zoom,
  rotation,
  defaultRatio,
  scrollRoot,
  onFirstRender,
  onFallback,
}: PageSlotProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isVisible, setIsVisible] = useState(pageNumber <= 2);
  const [baseSize, setBaseSize] = useState(defaultRatio);

  // Lazy-render pages near the scroll viewport so large PDFs stay fast & low-memory
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !scrollRoot) return;
    const obs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsVisible(true);
          }
        }
      },
      { root: scrollRoot, rootMargin: '600px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [scrollRoot]);

  // Compute fit-inside-screen dimensions (contain: fits BOTH width AND height)
  const availW = Math.max(200, viewportSize.width - 24);
  const availH = Math.max(200, viewportSize.height - 24);
  const isRotatedQuarter = rotation % 180 !== 0;
  const effectiveW = isRotatedQuarter ? baseSize.height : baseSize.width;
  const effectiveH = isRotatedQuarter ? baseSize.width : baseSize.height;
  const fitScale = Math.min(availW / effectiveW, availH / effectiveH);
  const scale = fitScale * (zoom / 100);
  const cssWidth = Math.max(120, Math.floor(effectiveW * scale));
  const cssHeight = Math.max(120, Math.floor(effectiveH * scale));

  useEffect(() => {
    if (!isVisible || !viewportSize.width || !viewportSize.height) return;
    let closed = false;
    let render: RenderTask | undefined;

    async function draw() {
      const page = await doc.getPage(pageNumber);
      if (closed) return;
      const unrotated = page.getViewport({ scale: 1 });
      setBaseSize((prev) =>
        Math.abs(prev.width - unrotated.width) < 1 && Math.abs(prev.height - unrotated.height) < 1
          ? prev
          : { width: unrotated.width, height: unrotated.height }
      );

      const target = canvasRef.current;
      if (!target) return;

      const base = page.getViewport({ scale: 1, rotation });
      const curW = Math.max(200, viewportSize.width - 24);
      const curH = Math.max(200, viewportSize.height - 24);
      const curFitScale = Math.min(curW / base.width, curH / base.height);
      const curScale = curFitScale * (zoom / 100);
      const drawCssW = Math.max(120, Math.floor(base.width * curScale));
      const drawCssH = Math.max(120, Math.floor(base.height * curScale));

      const isCoarse = window.matchMedia('(max-width: 767px), (pointer: coarse)').matches;
      const maxPixels = isCoarse ? 2500000 : 5000000;
      const density = Math.min(
        window.devicePixelRatio || 1,
        2,
        Math.sqrt(maxPixels / Math.max(1, base.width * base.height * curScale * curScale))
      );

      const view = page.getViewport({ scale: curScale * density, rotation });
      target.width = Math.ceil(view.width);
      target.height = Math.ceil(view.height);
      target.style.width = `${drawCssW}px`;
      target.style.height = `${drawCssH}px`;

      render = page.render({ canvas: target, viewport: view });
      await render.promise;
      if (!closed && onFirstRender) onFirstRender();
    }

    draw().catch((err) => {
      if (!closed && err?.name !== 'RenderingCancelledException') {
        if (pageNumber === 1) onFallback();
      }
    });

    return () => {
      closed = true;
      render?.cancel();
    };
  }, [doc, pageNumber, isVisible, viewportSize.width, viewportSize.height, zoom, rotation, onFirstRender, onFallback]);

  return (
    <div
      ref={containerRef}
      data-page={pageNumber}
      style={{ width: `${cssWidth}px`, height: `${cssHeight}px` }}
      className="relative shrink-0 bg-white shadow-md rounded-sm overflow-hidden"
    >
      <canvas
        ref={canvasRef}
        className="block w-full h-full bg-white"
        aria-label={`PDF page ${pageNumber}`}
      />
      <span className="pointer-events-none absolute bottom-1.5 right-2 px-1.5 py-0.5 rounded bg-black/55 text-white text-[10px] font-mono leading-none">
        {pageNumber}
      </span>
    </div>
  );
}

export function MobilePdf({ id, mimeType, onReady, onFallback, onProgress }: Props) {
  const [doc, setDoc] = useState<PDFDocumentProxy>();
  const [defaultRatio, setDefaultRatio] = useState({ width: 595, height: 842 });
  const [activePage, setActivePage] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [rotation, setRotation] = useState(0);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const readySentRef = useRef(false);

  const setViewportRef = useCallback((el: HTMLDivElement | null) => {
    setScrollEl(el);
  }, []);

  // Measure BOTH width and height so pages fit completely inside the screen
  useEffect(() => {
    if (!scrollEl) return;
    const update = () => {
      setSize({ width: scrollEl.clientWidth, height: scrollEl.clientHeight });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(scrollEl);
    return () => observer.disconnect();
  }, [scrollEl]);

  // Download PDF bytes & open document
  useEffect(() => {
    readySentRef.current = false;
    setActivePage(1);
    let closed = false;
    let task: PDFDocumentLoadingTask | undefined;
    const controller = new AbortController();

    async function fetchPdfBytes(): Promise<Uint8Array> {
      const isGoogleApp = Boolean(mimeType?.startsWith('application/vnd.google-apps.'));
      const buildUrl = (exportAsPdf: boolean) => {
        const u = new URL(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}${exportAsPdf ? '/export' : ''}`
        );
        if (exportAsPdf) {
          u.searchParams.set('mimeType', 'application/pdf');
        } else {
          u.searchParams.set('alt', 'media');
          u.searchParams.set('supportsAllDrives', 'true');
        }
        u.searchParams.set('key', GOOGLE_DRIVE_API_KEY);
        return u.href;
      };

      onProgress?.('Downloading document…');
      let res = await fetch(buildUrl(isGoogleApp), { signal: controller.signal });
      if (!res.ok && res.status === 403 && !isGoogleApp) {
        res = await fetch(buildUrl(true), { signal: controller.signal });
      }
      if (!res.ok) throw new Error(`Drive HTTP ${res.status}`);

      const total = Number(res.headers.get('Content-Length')) || 0;
      const reader = res.body?.getReader();
      if (!reader) {
        const buf = await res.arrayBuffer();
        return new Uint8Array(buf);
      }

      const chunks: Uint8Array[] = [];
      let loaded = 0;
      let lastReport = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loaded += value.length;
          const now = performance.now();
          if (now - lastReport > 100) {
            lastReport = now;
            if (total > 0) {
              const pct = Math.min(99, Math.round((loaded / total) * 100));
              onProgress?.(`Downloading PDF… ${pct}%`);
            } else {
              onProgress?.(`Downloading PDF… ${(loaded / 1024).toFixed(0)} KB`);
            }
          }
        }
      }

      const merged = new Uint8Array(loaded);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }
      return merged;
    }

    async function open() {
      if (!GOOGLE_DRIVE_API_KEY) return onFallback();
      onProgress?.('Loading PDF engine…');
      const [pdf, worker, bytes] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
        fetchPdfBytes(),
      ]);
      if (closed) return;
      pdf.GlobalWorkerOptions.workerSrc = worker.default;
      onProgress?.('Rendering pages…');
      task = pdf.getDocument({ data: bytes });
      const document = await task.promise;
      if (closed) return;
      try {
        const first = await document.getPage(1);
        const vp = first.getViewport({ scale: 1 });
        if (!closed) setDefaultRatio({ width: vp.width, height: vp.height });
      } catch {}
      if (!closed) setDoc(document);
    }

    open().catch((err) => {
      if (!closed && err?.name !== 'AbortError') onFallback();
    });

    return () => {
      closed = true;
      controller.abort();
      void task?.destroy();
    };
  }, [id, mimeType, onFallback, onProgress]);

  // Update active page indicator passively while scrolling
  useEffect(() => {
    if (!scrollEl || !doc) return;
    let rafId = 0;
    const handleScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const midY = scrollEl.scrollTop + scrollEl.clientHeight / 2;
        const nodes = scrollEl.querySelectorAll<HTMLDivElement>('[data-page]');
        let best = 1;
        let bestDist = Infinity;
        nodes.forEach((node) => {
          const center = node.offsetTop + node.offsetHeight / 2;
          const dist = Math.abs(center - midY);
          if (dist < bestDist) {
            bestDist = dist;
            best = Number(node.dataset.page) || 1;
          }
        });
        setActivePage(best);
      });
    };
    scrollEl.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      scrollEl.removeEventListener('scroll', handleScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [scrollEl, doc]);

  const handleFirstRender = useCallback(() => {
    if (!readySentRef.current) {
      readySentRef.current = true;
      onReady();
    }
  }, [onReady]);

  const control =
    'grid size-8 sm:size-9 place-items-center rounded-lg hover:bg-slate-100 dark:hover:bg-[#222436] active:bg-purple-500/15 disabled:opacity-30 transition-colors cursor-pointer';

  const pageNumbers = doc ? Array.from({ length: doc.numPages }, (_, i) => i + 1) : [];

  return (
    <div className="absolute inset-0 flex flex-col">
      <div
        ref={setViewportRef}
        className="relative min-h-0 flex-1 overflow-auto overscroll-contain bg-slate-200/80 dark:bg-[#090A0F]"
      >
        {/* w-fit + min-w-full centers pages when fit-to-screen and allows full panning when zoomed in */}
        <div className="w-fit min-w-full min-h-full flex flex-col items-center justify-center gap-3 p-3">
          {doc &&
            size.width > 0 &&
            size.height > 0 &&
            pageNumbers.map((num) => (
              <PdfPageSlot
                key={`${id}:${num}`}
                doc={doc}
                pageNumber={num}
                viewportSize={size}
                zoom={zoom}
                rotation={rotation}
                defaultRatio={defaultRatio}
                scrollRoot={scrollEl}
                onFirstRender={num === 1 ? handleFirstRender : undefined}
                onFallback={onFallback}
              />
            ))}
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold tabular-nums dark:border-[#222434] dark:bg-[#151621]">
        <span className="text-slate-600 dark:text-slate-300 whitespace-nowrap" aria-live="polite">
          {doc ? `Page ${activePage} / ${doc.numPages}` : 'Loading…'}
        </span>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            className={control}
            aria-label="Rotate 90 degrees"
            title="Rotate"
            onClick={() => setRotation((r) => (r + 90) % 360)}
          >
            <RotateCw size={15} />
          </button>
          <button
            type="button"
            className={control}
            aria-label="Zoom out"
            disabled={zoom <= 50}
            onClick={() => setZoom((n) => Math.max(50, n - 25))}
          >
            <Minus size={16} />
          </button>
          <button
            type="button"
            className="h-8 sm:h-9 px-2 text-[#8048A8] dark:text-[#D1A7FF] hover:bg-slate-100 dark:hover:bg-[#222436] rounded-lg cursor-pointer whitespace-nowrap"
            aria-label="Fit screen"
            title="Reset zoom to fit screen"
            onClick={() => setZoom(100)}
          >
            {zoom === 100 ? 'Fit' : `${zoom}%`}
          </button>
          <button
            type="button"
            className={control}
            aria-label="Zoom in"
            disabled={zoom >= 300}
            onClick={() => setZoom((n) => Math.min(300, n + 25))}
          >
            <Plus size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
