import React, { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { GOOGLE_DRIVE_API_KEY } from '../../config/sheetsConfig';

const MAX_ROWS = 500;
const MAX_COLS = 30;

interface Props {
  id: string;
  name: string;
  mimeType?: string;
  onReady: () => void;
  onFallback: () => void;
  onProgress?: (label: string) => void;
}

interface ParsedSheet {
  name: string;
  rows: string[][];
  totalRows: number;
  totalCols: number;
}

export const ExcelPreview: React.FC<Props> = ({
  id,
  name,
  mimeType,
  onReady,
  onFallback,
  onProgress,
}) => {
  const [sheets, setSheets] = useState<ParsedSheet[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let closed = false;
    const controller = new AbortController();

    async function load() {
      if (!GOOGLE_DRIVE_API_KEY) {
        onFallback();
        return;
      }

      const isGoogleSheet = mimeType === 'application/vnd.google-apps.spreadsheet';
      const isCsv =
        mimeType === 'text/csv' || name.toLowerCase().endsWith('.csv');

      const buildUrl = (exportAsXlsx: boolean) => {
        const u = new URL(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}${
            exportAsXlsx ? '/export' : ''
          }`
        );
        if (exportAsXlsx) {
          u.searchParams.set(
            'mimeType',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          );
        } else {
          u.searchParams.set('alt', 'media');
          u.searchParams.set('supportsAllDrives', 'true');
        }
        u.searchParams.set('key', GOOGLE_DRIVE_API_KEY);
        return u.href;
      };

      onProgress?.('Downloading spreadsheet…');
      const [XLSX, res] = await Promise.all([
        import('xlsx'),
        (async () => {
          let r = await fetch(buildUrl(isGoogleSheet), { signal: controller.signal });
          if (!r.ok && r.status === 403 && !isGoogleSheet) {
            r = await fetch(buildUrl(true), { signal: controller.signal });
          }
          if (!r.ok) throw new Error(`Drive HTTP ${r.status}`);
          return r;
        })(),
      ]);

      if (closed) return;
      onProgress?.('Parsing workbook…');

      const workbook = isCsv && !isGoogleSheet
        ? XLSX.read(await res.text(), { type: 'string' })
        : XLSX.read(await res.arrayBuffer(), { type: 'array' });

      if (closed) return;

      const parsed: ParsedSheet[] = workbook.SheetNames.map((sheetName) => {
        const ws = workbook.Sheets[sheetName];
        const rawRows = XLSX.utils.sheet_to_json<any[]>(ws, {
          header: 1,
          defval: '',
          blankrows: false,
        });
        const totalRows = rawRows.length;
        let totalCols = 0;
        for (const r of rawRows) {
          if (Array.isArray(r) && r.length > totalCols) totalCols = r.length;
        }
        const colsToShow = Math.max(1, Math.min(totalCols, MAX_COLS));
        const normalizedRows = rawRows.slice(0, MAX_ROWS).map((r) => {
          const rowArr = Array.isArray(r) ? r : [];
          return Array.from({ length: colsToShow }, (_, ci) => String(rowArr[ci] ?? ''));
        });
        return {
          name: sheetName,
          rows: normalizedRows,
          totalRows,
          totalCols,
        };
      });

      if (parsed.length === 0) {
        onFallback();
        return;
      }

      setSheets(parsed);
      setActiveIdx(0);
      setQuery('');
      onReady();
    }

    load().catch((err) => {
      if (!closed && err?.name !== 'AbortError') {
        onFallback();
      }
    });

    return () => {
      closed = true;
      controller.abort();
    };
  }, [id, name, mimeType, onFallback, onProgress, onReady]);

  const active = sheets[activeIdx];
  const headerRow = active?.rows[0] || [];
  const dataRows = useMemo(() => {
    if (!active || active.rows.length <= 1) return [];
    const body = active.rows.slice(1);
    const q = query.trim().toLowerCase();
    if (!q) return body;
    return body.filter((row) => row.some((cell) => cell.toLowerCase().includes(q)));
  }, [active, query]);

  if (!active) return null;

  const isTruncated = active.totalRows > MAX_ROWS || active.totalCols > MAX_COLS;

  return (
    <div className="absolute inset-0 flex flex-col bg-white dark:bg-[#0E0F16]">
      {/* Toolbar: Sheet tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 dark:border-[#222434] bg-slate-50 dark:bg-[#141520] shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
          {sheets.map((s, idx) => (
            <button
              key={s.name}
              type="button"
              onClick={() => setActiveIdx(idx)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                idx === activeIdx
                  ? 'bg-[#8048A8] text-white shadow-xs'
                  : 'bg-white dark:bg-[#1D1F2D] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#2B2E42] hover:border-[#8048A8]'
              }`}
            >
              {s.name}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-52 shrink-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search sheet…"
            className="w-full pl-8 pr-7 py-1 text-xs rounded-lg border border-slate-200 dark:border-[#2B2E42] bg-white dark:bg-[#0F1018] text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#8048A8]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 min-h-0 overflow-auto overscroll-contain">
        <table className="min-w-full border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-[#1A1C29] text-slate-800 dark:text-slate-100">
            <tr>
              <th className="px-2.5 py-2 border-b border-r border-slate-200 dark:border-[#2A2D40] text-[10px] font-mono text-slate-400 w-10 text-center">
                #
              </th>
              {headerRow.map((h, ci) => (
                <th
                  key={ci}
                  className="px-3 py-2 border-b border-r border-slate-200 dark:border-[#2A2D40] font-bold text-left whitespace-nowrap"
                >
                  {h || `Col ${ci + 1}`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dataRows.length === 0 ? (
              <tr>
                <td
                  colSpan={headerRow.length + 1}
                  className="py-10 text-center text-slate-500 dark:text-slate-400"
                >
                  {query ? 'No matching rows.' : 'Sheet has header row only.'}
                </td>
              </tr>
            ) : (
              dataRows.map((row, ri) => (
                <tr
                  key={ri}
                  className="odd:bg-white even:bg-slate-50/70 dark:odd:bg-[#0E0F16] dark:even:bg-[#131420] hover:bg-purple-50/50 dark:hover:bg-purple-950/20"
                >
                  <td className="px-2 py-1.5 border-b border-r border-slate-200/70 dark:border-[#1E2030] text-[10px] font-mono text-slate-400 text-center">
                    {ri + 2}
                  </td>
                  {row.map((cell, ci) => (
                    <td
                      key={ci}
                      className="px-3 py-1.5 border-b border-r border-slate-200/70 dark:border-[#1E2030] text-slate-700 dark:text-slate-200 whitespace-nowrap max-w-[260px] truncate"
                      title={cell}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Status Footer */}
      <div className="px-3 py-1.5 border-t border-slate-200 dark:border-[#222434] bg-slate-50 dark:bg-[#141520] text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2 shrink-0">
        <span>
          {dataRows.length} row{dataRows.length === 1 ? '' : 's'} shown
          {active.totalCols > 0 ? ` • ${active.totalCols} col${active.totalCols === 1 ? '' : 's'}` : ''}
        </span>
        {isTruncated && (
          <span className="text-amber-600 dark:text-amber-400 font-medium truncate">
            Showing first {MAX_ROWS} rows × {MAX_COLS} cols — download for full file
          </span>
        )}
      </div>
    </div>
  );
};
