import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Edit2,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { FacultyMember } from '../../types/faculty';
import { facultyService } from '../../services/facultyService';
import { adminSheetService } from '../../services/adminSheetService';
import { AdminSavingOverlay } from './AdminSavingOverlay';

interface AdminFacultyDirectoryModalProps {
  isOpen: boolean;
  initialSemester?: number;
  onClose: () => void;
}

export const AdminFacultyDirectoryModal: React.FC<AdminFacultyDirectoryModalProps> = ({
  isOpen,
  initialSemester = 3,
  onClose,
}) => {
  const [semester, setSemester] = useState<number>(initialSemester);
  const [facultyList, setFacultyList] = useState<FacultyMember[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError?: boolean } | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formSubject, setFormSubject] = useState('');
  const [formContact, setFormContact] = useState('');
  const [formRoom, setFormRoom] = useState('');
  const [formBatch, setFormBatch] = useState('');

  const loadSemester = async (sem: number, force = false) => {
    setIsLoading(true);
    try {
      const res = await facultyService.fetchSemesterFaculty(sem, force);
      setFacultyList(res.success && res.data ? res.data : []);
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
    setFormSubject('');
    setFormContact('');
    setFormRoom('');
    setFormBatch('');
  };

  const handleStartAdd = () => {
    resetForm();
    setShowForm(true);
  };

  const handleStartEdit = (item: FacultyMember) => {
    setEditingId(item.id);
    setFormName(item.name);
    setFormSubject(item.subject);
    setFormContact(item.contactNumber);
    setFormRoom(item.seatingRoom);
    setFormBatch(item.batch);
    setShowForm(true);
  };

  const persistList = async (nextList: FacultyMember[], message: string) => {
    setIsSaving(true);
    setStatusMsg(null);
    try {
      const res = await adminSheetService.saveFacultyDirectoryToSheet(semester, nextList);
      if (res.success) {
        facultyService.clearCache(semester);
        setFacultyList(nextList);
        setStatusMsg({ text: message });
        setTimeout(() => setStatusMsg(null), 4000);
      } else {
        setStatusMsg({
          text: res.error || 'Could not save faculty directory to Google Sheet.',
          isError: true,
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formSubject.trim()) return;

    const entry: FacultyMember = {
      id: editingId || `fac-s${semester}-${Date.now()}`,
      semester,
      name: formName.trim(),
      subject: formSubject.trim(),
      contactNumber: formContact.trim(),
      seatingRoom: formRoom.trim(),
      batch: formBatch.trim(),
    };

    const next = editingId
      ? facultyList.map((f) => (f.id === editingId ? entry : f))
      : [...facultyList, entry];

    resetForm();
    await persistList(next, `Saved to Sem-${semester} tab in Faculty Directory sheet.`);
  };

  const handleDeleteEntry = async (id: string) => {
    const next = facultyList.filter((f) => f.id !== id);
    await persistList(next, `Removed entry from Sem-${semester} tab.`);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/55 dark:bg-black/75 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <AdminSavingOverlay isVisible={isSaving} message="Updating Faculty Directory..." />
      <div
        className="w-full max-w-4xl h-[86dvh] sm:h-[660px] max-h-[90dvh] bg-white dark:bg-[#0E0E14] border border-slate-200 dark:border-[#262632] rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 flex flex-col gap-3.5 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-[#222228] flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/40 text-[#8048A8] dark:text-[#D1A7FF] flex items-center justify-center flex-shrink-0">
              <UserCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-black text-sm sm:text-base text-slate-900 dark:text-white truncate">
                Faculty Directory Manager
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                Separate Google Sheet tab per semester (`Sem-1` to `Sem-8`)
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

        {/* Semester Tabs (1-8) & Add Button */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 flex-shrink-0">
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
            className="px-3.5 py-2 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer flex-shrink-0 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Faculty</span>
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

        {/* Add/Edit Form */}
        {showForm && (
          <form
            onSubmit={handleSaveEntry}
            className="p-3.5 rounded-2xl bg-slate-50/90 dark:bg-[#14141D] border border-slate-200 dark:border-[#262634] space-y-2.5 flex-shrink-0"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 dark:text-white">
                {editingId ? `Edit Faculty (Sem-${semester})` : `Add Faculty to Sem-${semester}`}
              </span>
              <button
                type="button"
                onClick={resetForm}
                className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              <input
                type="text"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Faculty Name *"
                required
                className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#8048A8]"
              />
              <input
                type="text"
                value={formSubject}
                onChange={(e) => setFormSubject(e.target.value)}
                placeholder="Subject Name / Code *"
                required
                className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#8048A8]"
              />
              <input
                type="text"
                value={formContact}
                onChange={(e) => setFormContact(e.target.value)}
                placeholder="Contact Number (e.g. +91 98...)"
                className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#8048A8]"
              />
              <input
                type="text"
                value={formRoom}
                onChange={(e) => setFormRoom(e.target.value)}
                placeholder="Seating Room (e.g. CS Staff Room - 204)"
                className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#8048A8]"
              />
              <input
                type="text"
                value={formBatch}
                onChange={(e) => setFormBatch(e.target.value)}
                placeholder="Batch (e.g. All, B1, B2, Sec A)"
                className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#8048A8]"
              />
              <button
                type="submit"
                disabled={isSaving || !formName.trim() || !formSubject.trim()}
                className="px-4 py-2 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
              >
                {isSaving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>{editingId ? 'Save Changes' : 'Save to Sheet'}</span>
              </button>
            </div>
          </form>
        )}

        {/* Faculty List */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2 pr-1">
          {isLoading ? (
            <div className="h-full flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
              <RefreshCw className="w-5 h-5 animate-spin text-[#8048A8]" />
              <span>Loading Sem-{semester} faculty list...</span>
            </div>
          ) : facultyList.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center space-y-1.5 py-8">
              <UserCheck className="w-8 h-8 text-slate-300 dark:text-slate-700" />
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                No faculty entries in Sem-{semester} yet
              </p>
              <p className="text-[11px] text-slate-400">
                Click &ldquo;Add Faculty&rdquo; above or edit the `Sem-{semester}` tab directly in Google Sheets.
              </p>
            </div>
          ) : (
            facultyList.map((item) => (
              <div
                key={item.id}
                className="p-3 rounded-2xl border border-slate-200/80 dark:border-[#22222E] bg-slate-50/70 dark:bg-[#13131B] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                      {item.name}
                    </span>
                    {item.batch && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/40">
                        <Users className="w-2.5 h-2.5" />
                        {item.batch}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                    {item.subject && (
                      <span className="inline-flex items-center gap-1 font-semibold text-[#8048A8] dark:text-[#D1A7FF]">
                        <BookOpen className="w-3 h-3" />
                        {item.subject}
                      </span>
                    )}
                    {item.seatingRoom && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-emerald-500" />
                        {item.seatingRoom}
                      </span>
                    )}
                    {item.contactNumber && (
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Phone className="w-3 h-3 text-blue-500" />
                        {item.contactNumber}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-shrink-0 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => handleStartEdit(item)}
                    disabled={isSaving}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-[#2A2A36] text-slate-500 hover:text-[#8048A8] dark:hover:text-[#D1A7FF] hover:bg-white dark:hover:bg-[#1B1B26] transition-colors cursor-pointer disabled:opacity-50"
                    title="Edit"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteEntry(item.id)}
                    disabled={isSaving}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-[#2A2A36] text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer disabled:opacity-50"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
