import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarRange,
  Check,
  Edit2,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  XCircle,
} from 'lucide-react';
import { AcademicCalendarEvent, AcademicEventCategory } from '../../types/academicCalendar';
import { academicCalendarService } from '../../services/academicCalendarService';
import { adminSheetService } from '../../services/adminSheetService';
import { normalizeDateString } from '../../services/examDates';
import { AdminSavingOverlay } from './AdminSavingOverlay';

interface AdminAcademicCalendarModalProps {
  isOpen: boolean;
  initialSemester?: number;
  onClose: () => void;
}

const CATEGORIES: AcademicEventCategory[] = [
  'Academic',
  'Holiday',
  'Practical',
  'Deadline',
  'Event',
  'Exam',
];

export const AdminAcademicCalendarModal: React.FC<AdminAcademicCalendarModalProps> = ({
  isOpen,
  initialSemester = 3,
  onClose,
}) => {
  const [semester, setSemester] = useState<number>(initialSemester);
  const [events, setEvents] = useState<AcademicCalendarEvent[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError?: boolean } | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formDate, setFormDate] = useState('');
  const [formEndDate, setFormEndDate] = useState('');
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState<AcademicEventCategory>('Academic');
  const [formDesc, setFormDesc] = useState('');

  const loadSemester = async (sem: number, force = false) => {
    setIsLoading(true);
    try {
      const res = await academicCalendarService.fetchSemesterCalendar(sem, force);
      setEvents(res.success && res.data ? res.data : []);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setSemester(initialSemester || 3);
      setShowForm(false);
      setEditingId(null);
      setStatusMsg(null);
      void loadSemester(initialSemester || 3, true);
    }
  }, [isOpen, initialSemester]);

  const handleSelectSem = (sem: number) => {
    setSemester(sem);
    setShowForm(false);
    setEditingId(null);
    setStatusMsg(null);
    void loadSemester(sem, true);
  };

  const resetForm = () => {
    setShowForm(false);
    setEditingId(null);
    setFormDate('');
    setFormEndDate('');
    setFormTitle('');
    setFormCategory('Academic');
    setFormDesc('');
  };

  const handleStartAdd = () => {
    resetForm();
    setShowForm(true);
  };

  const handleStartEdit = (ev: AcademicCalendarEvent) => {
    setEditingId(ev.id);
    setFormDate(ev.date);
    setFormEndDate(ev.endDate || '');
    setFormTitle(ev.title);
    setFormCategory(ev.category);
    setFormDesc(ev.description || '');
    setShowForm(true);
  };

  const persistList = async (nextList: AcademicCalendarEvent[], message: string) => {
    setIsSaving(true);
    setStatusMsg(null);
    try {
      const res = await adminSheetService.saveAcademicCalendarToSheet(semester, nextList);
      if (res.success) {
        academicCalendarService.clearCache(semester);
        setEvents(nextList);
        setStatusMsg({ text: message });
        setTimeout(() => setStatusMsg(null), 4000);
      } else {
        setStatusMsg({
          text: res.error || 'Could not save to Google Sheet.',
          isError: true,
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formDate.trim() || !formTitle.trim()) return;

    const norm = normalizeDateString(formDate);
    const normEnd = formEndDate.trim() ? normalizeDateString(formEndDate) : null;
    const endIso =
      normEnd && normEnd.isoDate >= norm.isoDate ? normEnd.isoDate : undefined;

    const entry: AcademicCalendarEvent = {
      id: editingId || `cal-s${semester}-${Date.now()}`,
      semester,
      date: norm.isoDate,
      endDate: endIso,
      formattedDate: norm.formattedDate,
      dayOfWeek: norm.dayOfWeek,
      title: formTitle.trim(),
      category: formCategory,
      description: formDesc.trim() || undefined,
    };

    const next = editingId
      ? events.map((ev) => (ev.id === editingId ? entry : ev))
      : [...events, entry];
    next.sort((a, b) => a.date.localeCompare(b.date));

    resetForm();
    await persistList(
      next,
      `Saved to Sem-${semester} tab in Academic Calendar spreadsheet.`
    );
  };

  const handleDeleteEntry = async (id: string) => {
    const next = events.filter((ev) => ev.id !== id);
    await persistList(
      next,
      `Removed event and updated Sem-${semester} tab.`
    );
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/55 dark:bg-black/75 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <AdminSavingOverlay isVisible={isSaving} message="Updating Academic Calendar..." />
      <div
        className="w-full max-w-4xl h-[84dvh] sm:h-[640px] max-h-[90dvh] bg-white dark:bg-[#0E0E14] border border-slate-200 dark:border-[#262632] rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 flex flex-col gap-3 sm:gap-4 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-[#222228] flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/40 text-teal-600 dark:text-teal-400 flex items-center justify-center flex-shrink-0">
              <CalendarRange className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-black text-sm sm:text-base text-slate-900 dark:text-white flex items-center gap-2">
                <span className="truncate">Academic Calendar Manager</span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 border border-teal-500/20 flex-shrink-0">
                  Tab: Sem-{semester}
                </span>
              </h3>
              <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 truncate">
                Manage semester-wise important dates (1 sheet tab per semester). Exam dates sync automatically.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1A1A24] transition-colors cursor-pointer flex-shrink-0"
          >
            <XCircle className="w-5 h-5" />
          </button>
        </div>

        {/* Status Banner */}
        {statusMsg && (
          <div
            className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 flex-shrink-0 ${
              statusMsg.isError
                ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/40 text-rose-800 dark:text-rose-200'
                : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/40 text-emerald-800 dark:text-emerald-200'
            }`}
          >
            {statusMsg.isError ? (
              <AlertTriangle className="w-4 h-4 text-rose-500 flex-shrink-0" />
            ) : (
              <Check className="w-4 h-4 text-emerald-500 flex-shrink-0" />
            )}
            <span>{statusMsg.text}</span>
          </div>
        )}

        {/* Controls Bar: Semester Tabs (1-8) + Add + Refresh */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 flex-shrink-0">
          <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => (
              <button
                key={sem}
                type="button"
                onClick={() => handleSelectSem(sem)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  semester === sem
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-[#1B1B24] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-zinc-800 hover:bg-slate-200/70'
                }`}
              >
                Sem {sem}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            <button
              type="button"
              onClick={() => loadSemester(semester, true)}
              disabled={isLoading || isSaving}
              className="p-2 rounded-xl border border-slate-200 dark:border-[#262632] hover:bg-slate-100 dark:hover:bg-[#1E1E28] text-slate-600 dark:text-slate-300 cursor-pointer disabled:opacity-50"
              title="Refresh from Google Sheet"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-teal-500' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleStartAdd}
              className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Date</span>
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 pr-1">
          {showForm && (
            <form
              onSubmit={handleSaveEntry}
              className="p-4 rounded-2xl border border-teal-200 dark:border-teal-800/40 bg-teal-50/40 dark:bg-teal-950/15 space-y-3"
            >
              <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                {editingId ? `Edit Event (Sem-${semester})` : `Add Important Date (Sem-${semester})`}
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                    Start Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#14141C] text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                    End Date (optional)
                  </label>
                  <input
                    type="date"
                    value={formEndDate}
                    onChange={(e) => setFormEndDate(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#14141C] text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                    Category
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as AcademicEventCategory)}
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#14141C] text-xs text-slate-900 dark:text-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                    Event / Milestone Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="e.g. Commencement of Sem 4 Classes"
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#14141C] text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                    Description / Notes (optional)
                  </label>
                  <input
                    type="text"
                    value={formDesc}
                    onChange={(e) => setFormDesc(e.target.value)}
                    placeholder="Optional venue or instructions"
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#14141C] text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'Saving...' : 'Save to Sheet'}</span>
                </button>
              </div>
            </form>
          )}

          {events.length === 0 ? (
            <div className="text-center py-12 px-4 rounded-2xl border border-dashed border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-[#121218]">
              <CalendarRange className="w-8 h-8 text-teal-500 mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                No dates added to Sem-{semester} tab yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Click &quot;Add Date&quot; above to create the Sem-{semester} tab in Google Sheets automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className="p-3.5 rounded-2xl border border-slate-200/90 dark:border-[#22222C] bg-slate-50/70 dark:bg-[#121218] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-300">
                        {ev.formattedDate}
                        {ev.endDate && ev.endDate !== ev.date ? ` → ${ev.endDate}` : ''}
                      </span>
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-white dark:bg-[#1C1C26] border border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-slate-300">
                        {ev.category}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {ev.title}
                    </p>
                    {ev.description && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {ev.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => handleStartEdit(ev)}
                      disabled={isSaving}
                      className="p-2 rounded-xl text-slate-400 hover:text-teal-600 hover:bg-teal-50 dark:hover:bg-teal-950/30 transition-colors cursor-pointer"
                      title="Edit Date"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteEntry(ev.id)}
                      disabled={isSaving}
                      className="p-2 rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                      title="Delete Date"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="pt-3 border-t border-slate-200/80 dark:border-[#222228] flex items-center justify-between flex-shrink-0">
          <span className="text-xs text-slate-500 font-medium">
            {events.length} custom date{events.length === 1 ? '' : 's'} in Sem-{semester}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E1E26] transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
