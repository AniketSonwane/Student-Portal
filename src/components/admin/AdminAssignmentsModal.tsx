import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  Calendar,
  Check,
  ClipboardList,
  Edit2,
  FileText,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  XCircle,
} from 'lucide-react';
import { AssignmentItem } from '../../types/assignments';
import { assignmentsService } from '../../services/assignmentsService';
import { adminSheetService } from '../../services/adminSheetService';
import { notificationService } from '../../services/notificationService';
import { semesterDataService, SemesterDriveFile } from '../../services/semesterData';
import { ROUTES } from '../../utils/constants';
import { AdminSavingOverlay } from './AdminSavingOverlay';

interface AdminAssignmentsModalProps {
  isOpen: boolean;
  initialSemester?: number;
  onClose: () => void;
}

export const AdminAssignmentsModal: React.FC<AdminAssignmentsModalProps> = ({
  isOpen,
  initialSemester = 3,
  onClose,
}) => {
  const [semester, setSemester] = useState<number>(initialSemester);
  const [assignments, setAssignments] = useState<AssignmentItem[]>([]);
  const [semesterFiles, setSemesterFiles] = useState<SemesterDriveFile[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError?: boolean } | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formDeadline, setFormDeadline] = useState('');
  const [formSubject, setFormSubject] = useState('');
  const [formDetails, setFormDetails] = useState('');
  const [formDocumentRef, setFormDocumentRef] = useState('');
  const [notifyStudents, setNotifyStudents] = useState(true);

  const loadSemester = async (sem: number, force = false) => {
    setIsLoading(true);
    try {
      const [asgnRes, filesRes] = await Promise.all([
        assignmentsService.fetchSemesterAssignments(sem, force),
        semesterDataService.fetchSemesterFiles(sem, false).catch(() => ({ files: [] as SemesterDriveFile[] })),
      ]);
      setAssignments(asgnRes.success && asgnRes.data ? asgnRes.data : []);
      setSemesterFiles(filesRes.files || []);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      const initSem = initialSemester || 3;
      setSemester(initSem);
      setShowForm(false);
      setEditingId(null);
      setStatusMsg(null);
      void loadSemester(initSem, true);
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
    setFormName('');
    setFormDeadline('');
    setFormSubject('');
    setFormDetails('');
    setFormDocumentRef('');
    setNotifyStudents(true);
  };

  const handleStartAdd = () => {
    resetForm();
    setNotifyStudents(true);
    setShowForm(true);
  };

  const handleStartEdit = (item: AssignmentItem) => {
    setEditingId(item.id);
    setFormName(item.name);
    setFormDeadline(item.deadline);
    setFormSubject(item.subject);
    setFormDetails(item.details || '');
    setFormDocumentRef(item.documentRef || '');
    setNotifyStudents(false);
    setShowForm(true);
  };

  const persistList = async (nextList: AssignmentItem[], message: string) => {
    setIsSaving(true);
    setStatusMsg(null);
    try {
      const res = await adminSheetService.saveAssignmentsToSheet(semester, nextList);
      if (res.success) {
        assignmentsService.clearCache(semester);
        setAssignments(nextList);
        setStatusMsg({ text: message });
        setTimeout(() => setStatusMsg(null), 4500);
        return true;
      } else {
        setStatusMsg({
          text: res.error || 'Could not save assignments to Google Sheet.',
          isError: true,
        });
        return false;
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formSubject.trim() || !formDeadline.trim()) return;

    const entry: AssignmentItem = {
      id: editingId || `asgn-s${semester}-${Date.now()}`,
      semester,
      name: formName.trim(),
      deadline: formDeadline.trim(),
      subject: formSubject.trim(),
      details: formDetails.trim(),
      documentRef: formDocumentRef.trim(),
    };

    const next = editingId
      ? assignments.map((a) => (a.id === editingId ? entry : a))
      : [...assignments, entry];

    const shouldNotify = notifyStudents;
    resetForm();
    const ok = await persistList(next, `Saved to Sem-${semester} tab in Assignments Google Sheet.`);
    if (ok && shouldNotify) {
      await notificationService.createNotification({
        type: 'CUSTOM',
        title: `Assignment Deadline — ${entry.subject}: ${entry.name}`,
        message: `Due on ${entry.deadline}${entry.details ? ` • ${entry.details}` : ''}`,
        section: 'Assignments & Deadlines',
        targetSemester: String(semester),
        route: ROUTES.ASSIGNMENTS,
        createdBy: 'Administrator',
      });
    }
  };

  const handleDeleteEntry = async (item: AssignmentItem) => {
    if (!window.confirm(`Remove assignment "${item.name}" from Sem-${semester}?`)) return;
    const next = assignments.filter((a) => a.id !== item.id);
    await persistList(next, `Removed "${item.name}" from Sem-${semester}.`);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/55 dark:bg-black/75 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <AdminSavingOverlay isVisible={isSaving} message="Updating Assignments..." />
      <div
        className="w-full max-w-4xl h-[86dvh] sm:h-[660px] max-h-[90dvh] bg-white dark:bg-[#0E0E14] border border-slate-200 dark:border-[#262632] rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 flex flex-col gap-3.5 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-[#222228] flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/40 text-[#8048A8] dark:text-[#D1A7FF] flex items-center justify-center flex-shrink-0">
              <ClipboardList className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-black text-sm sm:text-base text-slate-900 dark:text-white truncate">
                Assignments &amp; Deadlines Manager (Sem 1–8)
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                Stored in dedicated `Sem-1`..`Sem-8` tabs with optional Semester Data document redirect
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              type="button"
              onClick={() => void loadSemester(semester, true)}
              disabled={isLoading || isSaving}
              className="p-2 rounded-xl border border-slate-200 dark:border-[#262632] hover:bg-slate-100 dark:hover:bg-[#1A1A24] text-slate-600 dark:text-slate-300 transition-colors cursor-pointer disabled:opacity-50"
              title="Refresh from Google Sheet"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-[#8048A8]' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1A1A24] transition-colors cursor-pointer"
            >
              <XCircle className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Semester Selector Tabs & Add Button */}
        <div className="flex items-center justify-between gap-2 flex-wrap flex-shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => (
              <button
                key={sem}
                type="button"
                onClick={() => handleSelectSem(sem)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap cursor-pointer ${
                  semester === sem
                    ? 'bg-[#8048A8] text-white border-[#8048A8] shadow-xs'
                    : 'bg-slate-50 dark:bg-[#15151E] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#262632] hover:border-[#8048A8]/50'
                }`}
              >
                Sem {sem}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleStartAdd}
            disabled={isSaving}
            className="px-3.5 py-2 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-60"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Assignment</span>
          </button>
        </div>

        {/* Status Message */}
        {statusMsg && (
          <div
            className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 flex-shrink-0 ${
              statusMsg.isError
                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/40'
                : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/40'
            }`}
          >
            {statusMsg.isError ? <AlertTriangle className="w-4 h-4 flex-shrink-0" /> : <Check className="w-4 h-4 flex-shrink-0" />}
            <span>{statusMsg.text}</span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 pr-1">
          {showForm && (
            <form
              onSubmit={(e) => void handleSaveEntry(e)}
              className="p-4 rounded-2xl border border-[#8048A8]/40 bg-purple-50/40 dark:bg-[#141320] space-y-3"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#8048A8] dark:text-[#D1A7FF]">
                  {editingId ? `Edit Sem-${semester} Assignment` : `New Assignment (Sem-${semester})`}
                </h4>
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Assignment Name *"
                  className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white"
                />
                <input
                  type="date"
                  required
                  value={formDeadline}
                  onChange={(e) => setFormDeadline(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  required
                  value={formSubject}
                  onChange={(e) => setFormSubject(e.target.value)}
                  placeholder="Subject * (e.g. DSA)"
                  className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white"
                />
              </div>

              <textarea
                rows={2}
                value={formDetails}
                onChange={(e) => setFormDetails(e.target.value)}
                placeholder="Details / instructions (optional)"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white resize-y"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={formDocumentRef}
                  onChange={(e) => setFormDocumentRef(e.target.value)}
                  placeholder="Document in Semester Data (optional filename/topic/URL)"
                  className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white"
                />

                {semesterFiles.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) setFormDocumentRef(e.target.value);
                    }}
                    className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-700 dark:text-slate-200"
                  >
                    <option value="">Pick file from Sem-{semester} Semester Data...</option>
                    {semesterFiles.map((f) => (
                      <option key={f.id} value={f.name}>
                        {f.subject ? `[${f.subject}] ` : ''}{f.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyStudents}
                    onChange={(e) => setNotifyStudents(e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-[#8048A8]"
                  />
                  <Bell className="w-3.5 h-3.5 text-[#8048A8] dark:text-[#D1A7FF]" />
                  <span>Notify Sem-{semester} Students</span>
                </label>

                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{editingId ? 'Update Assignment' : 'Save Assignment'}</span>
                </button>
              </div>
            </form>
          )}

          {isLoading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-400">
              <RefreshCw className="w-4 h-4 animate-spin text-[#8048A8]" />
              <span>Loading Sem-{semester} assignments...</span>
            </div>
          ) : assignments.length === 0 ? (
            <div className="p-8 rounded-2xl border border-dashed border-slate-200 dark:border-[#252534] text-center space-y-2">
              <ClipboardList className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                No assignments saved for Sem-{semester} yet
              </p>
              <p className="text-[11px] text-slate-400">
                Click &ldquo;Add Assignment&rdquo; to create the `Sem-{semester}` tab automatically in your Google Sheet.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {assignments.map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 rounded-2xl border border-slate-200/80 dark:border-[#22222E] bg-slate-50/70 dark:bg-[#13131B] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-950/50 text-[#8048A8] dark:text-[#D1A7FF]">
                        <BookOpen className="w-2.5 h-2.5" />
                        {item.subject}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300">
                        <Calendar className="w-2.5 h-2.5" />
                        Due: {item.deadline || 'TBD'}
                      </span>
                      <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                        {item.name}
                      </span>
                    </div>

                    {item.details && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                        {item.details}
                      </p>
                    )}

                    {item.documentRef && (
                      <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
                        <FileText className="w-3 h-3" />
                        <span className="truncate max-w-[320px]">Semester Data Doc: {item.documentRef}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 self-end sm:self-center flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => handleStartEdit(item)}
                      disabled={isSaving}
                      className="p-2 rounded-xl border border-slate-200 dark:border-[#2A2A36] text-slate-500 hover:text-[#8048A8] hover:bg-purple-50 dark:hover:bg-purple-950/30 transition-colors cursor-pointer disabled:opacity-50"
                      title="Edit assignment"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteEntry(item)}
                      disabled={isSaving}
                      className="p-2 rounded-xl border border-slate-200 dark:border-[#2A2A36] text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer disabled:opacity-50"
                      title="Delete assignment"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
