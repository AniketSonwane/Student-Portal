import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Armchair,
  Bell,
  Calendar,
  Check,
  FileSpreadsheet,
  FileText,
  Layers,
  RefreshCw,
  Save,
  Trash2,
  Upload,
  Users,
  XCircle,
} from 'lucide-react';
import { AdminSavingOverlay } from './AdminSavingOverlay';
import { Student } from '../../types/auth';
import { ExamCategory, ParsedTheoryRoomGroup, SeatingEntry } from '../../types/seating';
import {
  detectExamCategory,
  formatExamTitleWithCategory,
  makeExamGroupKey,
  seatingService,
  stripExamCategoryPrefix,
} from '../../services/seatingService';
import {
  compareUsns,
  materializeTheoryRoomGroups,
  parseSeatingExcel,
  parseSeatingPdf,
} from '../../services/seatingParserService';
import { adminSheetService } from '../../services/adminSheetService';
import { notificationService } from '../../services/notificationService';
import { profileService } from '../../services/profile';
import { ROUTES } from '../../utils/constants';

interface AdminSeatingModalProps {
  isOpen: boolean;
  initialSemester?: number;
  students?: Student[];
  onClose: () => void;
}

export const AdminSeatingModal: React.FC<AdminSeatingModalProps> = ({
  isOpen,
  initialSemester = 3,
  students = [],
  onClose,
}) => {
  const [semester, setSemester] = useState<number>(initialSemester);
  const [roster, setRoster] = useState<Student[]>(() =>
    students.length > 0 ? students : profileService.getAllLocal()
  );

  const [savedEntries, setSavedEntries] = useState<SeatingEntry[]>([]);
  const [didLoadSaved, setDidLoadSaved] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError?: boolean } | null>(null);
  const [savedCategoryFilter, setSavedCategoryFilter] = useState<'ALL' | ExamCategory>('ALL');

  // Parsed Upload Preview State
  const [previewMode, setPreviewMode] = useState<'THEORY' | 'PRACTICAL' | null>(null);
  const [examCategory, setExamCategory] = useState<ExamCategory>('ESE');
  const [examDate, setExamDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [examTitle, setExamTitle] = useState<string>('');
  const [practicalSubject, setPracticalSubject] = useState<string>('');
  const [theoryGroups, setTheoryGroups] = useState<ParsedTheoryRoomGroup[]>([]);
  const [practicalEntries, setPracticalEntries] = useState<SeatingEntry[]>([]);
  const [filterClassOnly, setFilterClassOnly] = useState<boolean>(true);
  const [notifyStudents, setNotifyStudents] = useState<boolean>(true);
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [electivesSummary, setElectivesSummary] = useState<{
    tabName: string;
    mdmCount: number;
    oeCount: number;
  } | null>(null);

  const loadSemester = async (sem: number, force = false) => {
    setIsLoading(true);
    try {
      const res = await seatingService.fetchSemesterSeating(sem, force);
      setDidLoadSaved(Boolean(res.success));
      setSavedEntries(res.success && res.data ? res.data : []);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      const initSem = initialSemester || 3;
      setSemester(initSem);
      setPreviewMode(null);
      setStatusMsg(null);
      if (students.length > 0) {
        setRoster(students);
      } else {
        profileService.fetchAllStudents(false).then((res) => {
          if (res.success && res.data && res.data.length > 0) {
            setRoster(res.data);
          }
        });
      }
      void loadSemester(initSem, true);
    }
  }, [isOpen, initialSemester]);

  const handleSelectSem = (sem: number) => {
    setSemester(sem);
    setPreviewMode(null);
    setStatusMsg(null);
    void loadSemester(sem, true);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    setIsParsing(true);
    setStatusMsg(null);
    setUploadedFileName(file.name);
    setElectivesSummary(null);

    try {
      let activeRoster = roster.length > 0 ? roster : profileService.getAllLocal();
      if (activeRoster.length === 0) {
        const allRes = await profileService.fetchAllStudents(false);
        if (allRes.success && allRes.data) {
          activeRoster = allRes.data;
          setRoster(allRes.data);
        }
      }

      // Read 2nd tab (e.g. sem3-MDM/OE) from Student Detail Sheet for exact MDM & OE matching
      const elecRes = await profileService.fetchStudentElectives(semester, true);
      if (elecRes.success && elecRes.data.size > 0) {
        activeRoster = profileService.mergeElectivesIntoRoster(activeRoster, elecRes.data);
        let mdmCount = 0;
        let oeCount = 0;
        elecRes.data.forEach((rec) => {
          if (rec.mdm) mdmCount++;
          if (rec.oe) oeCount++;
        });
        setElectivesSummary({
          tabName: elecRes.tabName || `sem${semester}-MDM/OE`,
          mdmCount,
          oeCount,
        });
      }

      const lower = file.name.toLowerCase();

      if (lower.endsWith('.pdf')) {
        const parsed = await parseSeatingPdf(file, activeRoster);
        const detectedCat = detectExamCategory(`${file.name} ${parsed.examTitle}`);
        setPreviewMode('THEORY');
        setExamCategory(detectedCat);
        setExamDate(parsed.examDate);
        setExamTitle(stripExamCategoryPrefix(parsed.examTitle));
        setPracticalSubject('');
        setTheoryGroups(parsed.roomGroups);
        setPracticalEntries([]);

        if (parsed.roomGroups.length === 0) {
          setStatusMsg({
            text: 'No matching rooms were found for your class roster in this PDF. Verify the PDF table layout.',
            isError: true,
          });
        }
      } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
        const parsed = await parseSeatingExcel(file, semester, activeRoster, filterClassOnly);
        const firstSubj = parsed.entries[0]?.subject || parsed.examTitle;
        const detectedCat = detectExamCategory(`${file.name} ${parsed.examTitle}`, firstSubj);
        setPreviewMode('PRACTICAL');
        setExamCategory(detectedCat);
        setExamDate(parsed.examDate);
        setExamTitle(stripExamCategoryPrefix(parsed.examTitle));
        setPracticalSubject(firstSubj);
        setPracticalEntries(parsed.entries);
        setTheoryGroups([]);

        if (parsed.entries.length === 0) {
          setStatusMsg({
            text: `Read ${parsed.sheetsRead.length} tab(s), but 0 matching student rows were found.`,
            isError: true,
          });
        }
      } else {
        setStatusMsg({
          text: 'Unsupported file type. Please upload a .pdf, .xlsx, .xls, or .csv seating file.',
          isError: true,
        });
      }
    } catch (err: any) {
      setStatusMsg({
        text: err?.message || 'Failed to parse the uploaded seating file.',
        isError: true,
      });
    } finally {
      setIsParsing(false);
    }
  };

  const previewEntryCount = useMemo(() => {
    if (previewMode === 'THEORY') {
      return theoryGroups.reduce((acc, g) => acc + g.matchedStudents.length, 0);
    }
    if (previewMode === 'PRACTICAL') {
      return practicalEntries.length;
    }
    return 0;
  }, [previewMode, theoryGroups, practicalEntries]);

  const handleSaveParsedToSheet = async () => {
    if (!previewMode) return;
    setIsSaving(true);
    setStatusMsg(null);
    try {
      const formattedTitle = formatExamTitleWithCategory(
        examCategory,
        examTitle.trim() || (previewMode === 'THEORY' ? 'Semester Examination' : 'Practical Examination')
      );
      const cleanPracticalSubj = practicalSubject.trim();

      const entriesToSave =
        previewMode === 'THEORY'
          ? materializeTheoryRoomGroups(theoryGroups, semester, examDate, formattedTitle)
          : practicalEntries
              .map((e) => ({
                ...e,
                examDate,
                examTitle: formattedTitle,
                subject: cleanPracticalSubj || e.subject,
              }))
              .sort((a, b) => compareUsns(a.usn, b.usn));

      if (entriesToSave.length === 0) {
        setStatusMsg({ text: 'Nothing to save — 0 entries matched.', isError: true });
        return;
      }

      // Merge per (examDate + examTitle + subject) so uploading separate subjects for CAE-1/CAE-2/ESE never overwrites others
      let payloadEntries = entriesToSave;
      let saveMode: 'merge_by_exam' | 'replace_all' = 'merge_by_exam';
      if (didLoadSaved) {
        const makeSubjKey = (e: SeatingEntry) =>
          `${String(e.examDate || '').trim()}||${String(e.examTitle || '').trim().toUpperCase()}||${String(e.subject || '').trim().toUpperCase()}`;
        const incomingKeys = new Set(entriesToSave.map(makeSubjKey));
        const kept = savedEntries.filter((ex) => !incomingKeys.has(makeSubjKey(ex)));
        payloadEntries = [...kept, ...entriesToSave];
        saveMode = 'replace_all';
      }

      const res = await adminSheetService.saveExamSeatingToSheet(
        semester,
        payloadEntries,
        saveMode
      );

      if (res.success) {
        seatingService.clearCache(semester);
        setPreviewMode(null);
        setTheoryGroups([]);
        setPracticalEntries([]);

        let notifOk = false;
        if (notifyStudents) {
          const roomList = Array.from(new Set(entriesToSave.map((e) => e.roomNo).filter(Boolean)));
          const subjectList = Array.from(new Set(entriesToSave.map((e) => e.subject).filter(Boolean)));
          const subjectSummary =
            subjectList.length === 1
              ? subjectList[0]
              : subjectList.length > 1
                ? `${subjectList.slice(0, 3).join(', ')}${subjectList.length > 3 ? ` +${subjectList.length - 3} more` : ''}`
                : 'All Subjects';
          const roomsPreview =
            roomList.length > 0
              ? `${roomList.slice(0, 5).join(', ')}${roomList.length > 5 ? ` +${roomList.length - 5}` : ''}`
              : 'Check portal';
          const cleanName = stripExamCategoryPrefix(formattedTitle) || 'Exam Seating';

          const notifRes = await notificationService.createNotification({
            type: 'EXAM',
            title: `${examCategory} Seating Updated — ${cleanName}`,
            message: `${examDate || 'Upcoming'} • ${subjectSummary} • Rooms: ${roomsPreview} (${entriesToSave.length} students).`,
            section: 'Exam Seating',
            targetSemester: String(semester),
            route: ROUTES.SEATING,
            createdBy: 'Administrator',
          });
          notifOk = Boolean(notifRes.success);
        }

        setStatusMsg({
          text: notifyStudents
            ? notifOk
              ? `Saved ${entriesToSave.length} ${examCategory} record(s) to Sem-${semester} sheet & notified students.`
              : `Saved ${entriesToSave.length} ${examCategory} record(s) to Sem-${semester} sheet (notification queued locally; backend notice post timed out).`
            : `Saved ${entriesToSave.length} ${examCategory} record(s) to Sem-${semester} Google Sheet tab.`,
        });
        await loadSemester(semester, true);
      } else {
        setStatusMsg({
          text: res.error || 'Could not save seating data to Google Sheets.',
          isError: true,
        });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const todayIso = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);

  // Group saved entries by examDate + examTitle, breaking down rooms and subjects
  const savedExamGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        examDate: string;
        examTitle: string;
        category: ExamCategory;
        mode: string;
        count: number;
        rooms: Set<string>;
        subjectCounts: Map<string, number>;
      }
    >();

    for (const e of savedEntries) {
      const key = makeExamGroupKey(e.examDate, e.examTitle);
      const cur = map.get(key) || {
        key,
        examDate: e.examDate,
        examTitle: e.examTitle || 'Exam Seating',
        category: detectExamCategory(e.examTitle, e.subject),
        mode: e.mode,
        count: 0,
        rooms: new Set<string>(),
        subjectCounts: new Map<string, number>(),
      };
      cur.count += 1;
      if (e.roomNo) cur.rooms.add(e.roomNo);
      const subj = (e.subject || '').trim() || 'General';
      cur.subjectCounts.set(subj, (cur.subjectCounts.get(subj) || 0) + 1);
      map.set(key, cur);
    }

    return Array.from(map.values()).sort((a, b) => b.examDate.localeCompare(a.examDate));
  }, [savedEntries]);

  const savedCategoryCounts = useMemo(() => {
    const counts = { ALL: savedExamGroups.length, 'CAE-1': 0, 'CAE-2': 0, ESE: 0, 'Unit Test': 0 };
    savedExamGroups.forEach((g) => {
      counts[g.category] = (counts[g.category] || 0) + 1;
    });
    return counts;
  }, [savedExamGroups]);

  const filteredSavedExamGroups = useMemo(() => {
    if (savedCategoryFilter === 'ALL') return savedExamGroups;
    return savedExamGroups.filter((g) => g.category === savedCategoryFilter);
  }, [savedExamGroups, savedCategoryFilter]);

  const handleDeleteExamSubject = async (examKey: string, subjectName: string) => {
    if (!window.confirm(`Remove seating records for subject "${subjectName}"?`)) return;
    setIsSaving(true);
    setStatusMsg(null);
    try {
      const remaining = savedEntries.filter(
        (e) =>
          !(
            makeExamGroupKey(e.examDate, e.examTitle) === examKey &&
            ((e.subject || '').trim() || 'General') === subjectName
          )
      );
      const res = await adminSheetService.saveExamSeatingToSheet(semester, remaining, 'replace_all');
      if (res.success) {
        seatingService.clearCache(semester);
        setSavedEntries(remaining);
        setStatusMsg({ text: `Removed "${subjectName}" from Sem-${semester} tab.` });
      } else {
        setStatusMsg({ text: res.error || 'Could not remove subject seating.', isError: true });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const passedCount = useMemo(
    () => savedExamGroups.filter((g) => Boolean(g.examDate && g.examDate < todayIso)).length,
    [savedExamGroups, todayIso]
  );

  const handleClearPassedExams = async () => {
    if (passedCount === 0) return;
    setIsSaving(true);
    setStatusMsg(null);
    try {
      const remaining = savedEntries.filter((e) => !e.examDate || e.examDate >= todayIso);
      const res = await adminSheetService.saveExamSeatingToSheet(
        semester,
        remaining,
        'replace_all'
      );
      if (res.success) {
        seatingService.clearCache(semester);
        setSavedEntries(remaining);
        setStatusMsg({ text: `Cleared ${passedCount} passed exam(s) from Sem-${semester} sheet.` });
      } else {
        setStatusMsg({ text: res.error || 'Could not clear passed exams.', isError: true });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteExamGroup = async (key: string, label: string) => {
    if (!window.confirm(`Remove seating records for "${label}" from Sem-${semester}?`)) {
      return;
    }
    setIsSaving(true);
    setStatusMsg(null);
    try {
      const remaining = savedEntries.filter(
        (e) => makeExamGroupKey(e.examDate, e.examTitle) !== key
      );
      const res = await adminSheetService.saveExamSeatingToSheet(
        semester,
        remaining,
        'replace_all'
      );
      if (res.success) {
        seatingService.clearCache(semester);
        setSavedEntries(remaining);
        setStatusMsg({ text: `Removed "${label}" from Sem-${semester} tab.` });
      } else {
        setStatusMsg({ text: res.error || 'Could not delete exam group.', isError: true });
      }
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/55 dark:bg-black/75 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <AdminSavingOverlay isVisible={isSaving} message="Updating Exam Seating..." />
      <div
        className="w-full max-w-5xl h-[90vh] sm:h-[680px] max-h-[90dvh] bg-white dark:bg-[#0E0E14] border border-slate-200 dark:border-[#262632] rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 flex flex-col gap-3.5 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-[#222228] flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/40 text-[#8048A8] dark:text-[#D1A7FF] flex items-center justify-center flex-shrink-0">
              <Armchair className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-black text-sm sm:text-base text-slate-900 dark:text-white truncate">
                Exam Seating Manager (PDF &amp; Excel Upload)
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                Parses Controller PDFs &amp; Practical Excels for your {roster.length || 68} class students and saves to `Sem-1`..`Sem-8`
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

        {/* Semester Tabs */}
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

          <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={filterClassOnly}
              onChange={(e) => setFilterClassOnly(e.target.checked)}
              className="w-3.5 h-3.5 rounded accent-[#8048A8]"
            />
            <span>Filter Excel to Class Roster ({roster.length || 68})</span>
          </label>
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

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 pr-1">
          {/* Upload Dropzone */}
          <label className="block p-4 rounded-2xl border-2 border-dashed border-[#8048A8]/40 hover:border-[#8048A8] bg-purple-50/40 dark:bg-[#151420] cursor-pointer transition-colors">
            <input
              type="file"
              accept=".pdf,.xlsx,.xls,.csv"
              onChange={(e) => void handleFileUpload(e)}
              className="hidden"
              disabled={isParsing || isSaving}
            />
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#8048A8] text-white flex items-center justify-center flex-shrink-0">
                  {isParsing ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Upload className="w-5 h-5" />}
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    {isParsing ? 'Parsing seating file...' : 'Upload Theory Seating PDF or Practical Excel (.xlsx)'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Supports Controller Roll-Range PDFs (M-113, B-004, MDM/OE) &amp; multi-tab Lab/Seat Excels (M005, C-104, E-008)
                  </p>
                </div>
              </div>
              <span className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#1E1E2A] border border-slate-200 dark:border-[#2E2E3E] text-xs font-bold text-[#8048A8] dark:text-[#D1A7FF] flex-shrink-0">
                Choose File
              </span>
            </div>
          </label>

          {/* Parsed Preview */}
          {previewMode && (
            <div className="p-4 rounded-2xl border border-[#8048A8]/40 bg-slate-50/90 dark:bg-[#13131D] space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-[#242434]">
                <div className="flex items-center gap-2 flex-wrap">
                  {previewMode === 'THEORY' ? (
                    <FileText className="w-4 h-4 text-[#8048A8] dark:text-[#D1A7FF]" />
                  ) : (
                    <FileSpreadsheet className="w-4 h-4 text-emerald-500" />
                  )}
                  <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    Preview ({uploadedFileName}) — {previewEntryCount} class seat(s) ready
                  </span>
                  {electivesSummary && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50">
                      {electivesSummary.tabName}: {electivesSummary.mdmCount} MDM · {electivesSummary.oeCount} OE matched
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewMode(null)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#2C2C3C] text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    Discard
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveParsedToSheet()}
                    disabled={isSaving || previewEntryCount === 0}
                    className="px-4 py-1.5 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    {isSaving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    <span>Save to Sem-{semester} Sheet</span>
                  </button>
                </div>
              </div>

              {/* Editable Exam Metadata */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                      Exam Type
                    </label>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {(['CAE-1', 'CAE-2', 'ESE', 'Unit Test'] as ExamCategory[]).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setExamCategory(cat)}
                          className={`px-3 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                            examCategory === cat
                              ? 'bg-[#8048A8] text-white border-[#8048A8]'
                              : 'bg-white dark:bg-[#1A1A24] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#2A2A36]'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer self-end">
                    <input
                      type="checkbox"
                      checked={notifyStudents}
                      onChange={(e) => setNotifyStudents(e.target.checked)}
                      className="w-3.5 h-3.5 rounded accent-[#8048A8]"
                    />
                    <Bell className="w-3.5 h-3.5 text-[#8048A8] dark:text-[#D1A7FF]" />
                    <span>Notify Sem-{semester} Students</span>
                  </label>
                </div>

                <div className={`grid grid-cols-1 ${previewMode === 'PRACTICAL' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-2`}>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Exam Date</label>
                    <input
                      type="date"
                      value={examDate}
                      onChange={(e) => setExamDate(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Exam Name / Slot</label>
                    <input
                      type="text"
                      value={examTitle}
                      onChange={(e) => setExamTitle(e.target.value)}
                      placeholder="e.g. DMGT / Winter 2026"
                      className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white"
                    />
                  </div>
                  {previewMode === 'PRACTICAL' && (
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Subject</label>
                      <input
                        type="text"
                        value={practicalSubject}
                        onChange={(e) => setPracticalSubject(e.target.value)}
                        placeholder="e.g. DSA Practical"
                        className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Theory Room Groups Preview */}
              {previewMode === 'THEORY' && theoryGroups.length > 0 && (
                <div className="space-y-2">
                  {theoryGroups.map((g) => (
                    <div
                      key={g.id}
                      className="p-3 rounded-xl border border-slate-200 dark:border-[#252534] bg-white dark:bg-[#171722] flex items-center justify-between gap-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2 flex-wrap min-w-0">
                        <span className="px-2 py-0.5 rounded-lg bg-purple-100 dark:bg-purple-950/50 text-[#8048A8] dark:text-[#D1A7FF] font-black">
                          {g.roomNo}
                        </span>
                        <span className="font-bold text-slate-900 dark:text-white">{g.course}</span>
                        <span className="text-[11px] font-mono text-slate-500">
                          ({g.fromUsn} → {g.toUsn}) • {g.matchedStudents.length} class students
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTheoryGroups((prev) => prev.filter((item) => item.id !== g.id))}
                        className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer flex-shrink-0"
                        title="Exclude this room/subject before saving"
                      >
                        <XCircle className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Practical Summary */}
              {previewMode === 'PRACTICAL' && practicalEntries.length > 0 && (
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  Matched <strong>{practicalEntries.length}</strong> student(s) across rooms:{' '}
                  <span className="font-mono font-semibold text-[#8048A8] dark:text-[#D1A7FF]">
                    {Array.from(new Set(practicalEntries.map((e) => e.roomNo))).join(', ')}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Currently Saved Exams in Sem-X */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Saved Exams in Sem-{semester} ({savedExamGroups.length})
                </h4>
                <div className="flex items-center gap-1 flex-wrap">
                  {(['ALL', 'CAE-1', 'CAE-2', 'ESE', 'Unit Test'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSavedCategoryFilter(cat)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer transition-colors ${
                        savedCategoryFilter === cat
                          ? 'bg-[#8048A8] text-white border-[#8048A8]'
                          : 'bg-white dark:bg-[#15151E] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#262632]'
                      }`}
                    >
                      {cat === 'ALL' ? 'All' : cat} ({savedCategoryCounts[cat]})
                    </button>
                  ))}
                </div>
              </div>
              {passedCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleClearPassedExams()}
                  disabled={isSaving}
                  className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer disabled:opacity-50"
                >
                  Clear Passed ({passedCount})
                </button>
              )}
            </div>

            {isLoading ? (
              <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-400">
                <RefreshCw className="w-4 h-4 animate-spin text-[#8048A8]" />
                <span>Loading Sem-{semester} seating records...</span>
              </div>
            ) : filteredSavedExamGroups.length === 0 ? (
              <div className="p-6 rounded-2xl border border-dashed border-slate-200 dark:border-[#252534] text-center text-xs text-slate-500 dark:text-slate-400">
                {savedExamGroups.length === 0
                  ? `No seating data saved in Sem-${semester} yet. Upload a PDF or Excel above.`
                  : `No ${savedCategoryFilter} seating entries saved in Sem-${semester}.`}
              </div>
            ) : (
              filteredSavedExamGroups.map((grp) => {
                const isPassed = Boolean(grp.examDate && grp.examDate < todayIso);
                const isToday = grp.examDate === todayIso;
                const subjectList = Array.from(grp.subjectCounts.entries());
                return (
                <div
                  key={grp.key}
                  className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                    isPassed
                      ? 'border-slate-200/70 dark:border-[#1E1E28] bg-slate-100/70 dark:bg-[#0B0B10]'
                      : 'border-slate-200/80 dark:border-[#22222E] bg-slate-50/70 dark:bg-[#13131B]'
                  }`}
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                        {grp.category}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-950/50 text-[#8048A8] dark:text-[#D1A7FF]">
                        <Calendar className="w-2.5 h-2.5" />
                        {grp.examDate || 'No Date'}
                      </span>
                      {isPassed ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-[#1E1E28] text-slate-600 dark:text-slate-400">
                          Passed • Older Archive
                        </span>
                      ) : isToday ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                          Today • Live
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400">
                          Upcoming
                        </span>
                      )}
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white dark:bg-[#1C1C28] border border-slate-200 dark:border-[#2A2A38] text-slate-600 dark:text-slate-300">
                        {grp.mode}
                      </span>
                      <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                        {stripExamCategoryPrefix(grp.examTitle)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3 h-3 text-emerald-500" />
                        {grp.count} records
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Layers className="w-3 h-3 text-amber-500" />
                        Rooms: {Array.from(grp.rooms).join(', ')}
                      </span>
                    </div>
                    {subjectList.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {subjectList.map(([subjName, cnt]) => (
                          <span
                            key={subjName}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-white dark:bg-[#191924] border border-slate-200 dark:border-[#2B2B3B] text-slate-700 dark:text-slate-200"
                          >
                            <span className="truncate max-w-[220px]">{subjName}</span>
                            <span className="text-slate-400">({cnt})</span>
                            {subjectList.length > 1 && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteExamSubject(grp.key, subjName)}
                                disabled={isSaving}
                                className="text-slate-400 hover:text-rose-500 ml-0.5 cursor-pointer"
                                title={`Remove only ${subjName}`}
                              >
                                ×
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleDeleteExamGroup(grp.key, `${grp.examTitle} (${grp.examDate})`)}
                    disabled={isSaving}
                    className="p-2 rounded-xl border border-slate-200 dark:border-[#2A2A36] text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer self-end sm:self-center disabled:opacity-50"
                    title="Delete exam seating"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
