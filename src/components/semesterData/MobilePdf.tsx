import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react';
import type { PDFDocumentProxy, PDFDocumentLoadingTask, RenderTask } from 'pdfjs-dist';
import { GOOGLE_DRIVE_API_KEY } from '../../config/sheetsConfig';

interface Props {
  id: string;
  onReady: () => void;
  onFallback: () => void;
}

export function MobilePdf({ id, onReady, onFallback }: Props) {
  const [doc, setDoc] = useState<PDFDocumentProxy>();
  const [number, setNumber] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [width, setWidth] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = viewport.current!;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    let closed = false;
    let task: PDFDocumentLoadingTask | undefined;
    async function open() {
      if (!GOOGLE_DRIVE_API_KEY) return onFallback();
      const [pdf, worker] = await Promise.all([
        import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')
      ]);
      if (closed) return;
      pdf.GlobalWorkerOptions.workerSrc = worker.default;
      const url = new URL('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id));
      url.searchParams.set('alt', 'media');
      url.searchParams.set('supportsAllDrives', 'true');
      url.searchParams.set('key', GOOGLE_DRIVE_API_KEY);
      task = pdf.getDocument({ url: url.href });
      const document = await task.promise;
      if (!closed) setDoc(document);
    }
    open().catch(() => { if (!closed) onFallback(); });
    return () => {
      closed = true;
      observer.disconnect();
      void task?.destroy();
    };
  }, [id, onFallback]);

  useEffect(() => {
    if (!doc || !width) return;
    let closed = false;
    let render: RenderTask | undefined;
    async function draw(document: PDFDocumentProxy) {
      const page = await document.getPage(number);
      if (closed) return;
      const target = canvas.current!;
      const base = page.getViewport({ scale: 1 });
      const cssWidth = Math.floor(width * zoom / 100);
      const scale = cssWidth / base.width;
      // Limit the backing bitmap on high-density phones.
      const density = Math.min(window.devicePixelRatio || 1, 3,
        Math.sqrt(6000000 / (base.width * base.height * scale * scale)));
      const view = page.getViewport({ scale: scale * density });
      target.width = Math.ceil(view.width);
      target.height = Math.ceil(view.height);
      target.style.width = cssWidth + 'px';
      target.style.height = Math.ceil(base.height * scale) + 'px';
      render = page.render({ canvas: target, viewport: view });
      await render.promise;
      if (!closed) onReady();
    }
    draw(doc).catch(() => { if (!closed) onFallback(); });
    return () => {
      closed = true;
      render?.cancel();
    };
  }, [doc, number, width, zoom, onReady, onFallback]);

  useEffect(() => { viewport.current?.scrollTo(0, 0); }, [number]);

  const control = 'grid size-9 place-items-center rounded-lg active:bg-purple-500/15 disabled:opacity-30';
  return (
    <div className="absolute inset-0 flex flex-col">
      <div ref={viewport} className="min-h-0 flex-1 overflow-auto overscroll-contain">
        <canvas ref={canvas} className="block max-w-none bg-white shadow-sm" aria-label={'PDF page ' + number}/>
      </div>
      <div className="flex shrink-0 items-center justify-between border-t border-slate-200 bg-white px-2 py-1 text-xs font-semibold tabular-nums dark:border-slate-700 dark:bg-[#151621]">
        <div className="flex items-center">
          <button className={control} aria-label="Previous page" disabled={number <= 1} onClick={() => setNumber(n => n - 1)}><ChevronLeft size={18}/></button>
          <span aria-live="polite">{number} / {doc?.numPages}</span>
          <button className={control} aria-label="Next page" disabled={!doc || number >= doc.numPages} onClick={() => setNumber(n => n + 1)}><ChevronRight size={18}/></button>
        </div>
        <div className="flex items-center">
          <button className={control} aria-label="Zoom out" disabled={zoom === 100} onClick={() => setZoom(n => n - 25)}><Minus size={16}/></button>
          <button className="h-9 w-12 text-[#8048A8] dark:text-[#D1A7FF]" aria-label="Fit width" onClick={() => setZoom(100)}>{zoom}%</button>
          <button className={control} aria-label="Zoom in" disabled={zoom === 300} onClick={() => setZoom(n => n + 25)}><Plus size={16}/></button>
        </div>
      </div>
    </div>
  );
}

