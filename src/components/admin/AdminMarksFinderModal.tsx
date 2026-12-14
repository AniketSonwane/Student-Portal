import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  ChevronDown,
  Crown,
  RefreshCw,
  Search,
  Trophy,
  Users,
  XCircle,
} from 'lucide-react';
import { Student } from '../../types/auth';
import { StudentSemesterMarks, SubjectMarks } from '../../types/marks';
import { ALL_SEMESTERS, SEMESTER_SHEETS_CONFIG } from '../../config/sheetsConfig';
import { marksService } from '../../services/marks';

interface AdminMarksFinderModalProps {
  isOpen: boolean;
  initialSemester?: number;
  students: Student[];
  onClose: () => void;
}

type FinderTab = 'student' | 'toppers';

interface SubjectTopperGroup {
  code: string;
  name: string;
  type: SubjectMarks['type'];
  maxTotal: number;
  topScore: number;
  toppers: Array<{
    usn: string;
    name: string;
    total: string;
    grade: string;
  }>;
  top5: Array<{
    usn: string;
    name: string;
    total: string;
    grade: string;
    numeric: number;
  }>;
}

export const AdminMarksFinderModal: React.FC<AdminMarksFinderModalProps> = ({
  isOpen,
  initialSemester = 3,
  students,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<FinderTab>('student');
  const [marksBySem, setMarksBySem] = useState<Record<number, StudentSemesterMarks[]>>({});
  const [isLoading, setIsLoading] = useState(false);

  // Student Finder state
  const [studentQuery, setStudentQuery] = useState('');
  const [selectedUsn, setSelectedUsn] = useState<string>('');
  const [studentSemFilter, setStudentSemFilter] = useState<'ALL' | number>('ALL');

  // Subject Toppers state
  const connectedSemesters = useMemo(
    () => ALL_SEMESTERS.filter((s) => Boolean(SEMESTER_SHEETS_CONFIG[s]?.spreadsheetId)),
    []
  );
  const [topperSem, setTopperSem] = useState<number>(() =>
    connectedSemesters.includes(initialSemester)
      ? initialSemester
      : connectedSemesters[connectedSemesters.length - 1] || 3
  );
  const [subjectQuery, setSubjectQuery] = useState('');
  const [expandedTopperCode, setExpandedTopperCode] = useState<string | null>(null);

  const loadAllMarks = async (force = false) => {
    setIsLoading(true);
    try {
      const results = await Promise.all(
        connectedSemesters.map(async (sem) => {
          const res = await marksService.fetchSemesterMarks(sem, force);
          return { sem, data: res.success && res.data ? res.data : [] };
        })
      );
      const next: Record<number, StudentSemesterMarks[]> = {};
      results.forEach(({ sem, data }) => {
        next[sem] = data;
      });
      setMarksBySem(next);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void loadAllMarks(false);
      if (!selectedUsn && students.length > 0) {
        setSelectedUsn(students[0].usn);
      }
    }
  }, [isOpen]);

  const sortedStudents = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    return [...students]
      .sort((a, b) => (a.usn || '').localeCompare(b.usn || ''))
      .filter((st) => {
        if (!q) return true;
        return (
          (st.usn || '').toLowerCase().includes(q) ||
          (st.name || '').toLowerCase().includes(q)
        );
      });
  }, [students, studentQuery]);

  const selectedStudent = useMemo(
    () => students.find((s) => s.usn === selectedUsn) || sortedStudents[0] || null,
    [students, selectedUsn, sortedStudents]
  );

  const selectedStudentSemesters = useMemo(() => {
    if (!selectedStudent) return [];
    const targetUsn = selectedStudent.usn.trim().toUpperCase();
    return ALL_SEMESTERS.filter(
      (sem) => studentSemFilter === 'ALL' || studentSemFilter === sem
    )
      .map((sem) => {
        const list = marksBySem[sem] || [];
        const record = list.find((m) => m.usn.trim().toUpperCase() === targetUsn) || null;
        return { sem, record };
      })
      .filter((entry) => entry.record !== null) as Array<{
      sem: number;
      record: StudentSemesterMarks;
    }>;
  }, [selectedStudent, marksBySem, studentSemFilter]);

  const topperGroups = useMemo<SubjectTopperGroup[]>(() => {
    const list = marksBySem[topperSem] || [];
    const byCode = new Map<
      string,
      {
        code: string;
        name: string;
        type: SubjectMarks['type'];
        maxTotal: number;
        entries: Array<{
          usn: string;
          name: string;
          total: string;
          grade: string;
          numeric: number;
        }>;
      }
    >();

    for (const stu of list) {
      for (const sub of stu.subjects) {
        const num = parseFloat(String(sub.total || '').replace(/[^\d.-]/g, ''));
        if (isNaN(num) || num <= 0) continue;

        const existing = byCode.get(sub.code) || {
          code: sub.code,
          name: sub.name,
          type: sub.type,
          maxTotal: sub.maxTotal || 100,
          entries: [],
        };
        existing.entries.push({
          usn: stu.usn,
          name: stu.name,
          total: sub.total,
          grade: sub.grade,
          numeric: num,
        });
        byCode.set(sub.code, existing);
      }
    }

    const q = subjectQuery.trim().toLowerCase();
    return Array.from(byCode.values())
      .filter(
        (g) =>
          !q ||
          g.code.toLowerCase().includes(q) ||
          g.name.toLowerCase().includes(q)
      )
      .map((g) => {
        const sorted = [...g.entries].sort((a, b) => b.numeric - a.numeric);
        const topScore = sorted[0]?.numeric ?? 0;
        const toppers = sorted
          .filter((e) => e.numeric === topScore)
          .map(({ usn, name, total, grade }) => ({ usn, name, total, grade }));
        return {
          code: g.code,
          name: g.name,
          type: g.type,
          maxTotal: g.maxTotal,
          topScore,
          toppers,
          top5: sorted.slice(0, 5),
        };
      });
  }, [marksBySem, topperSem, subjectQuery]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/55 dark:bg-black/75 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl h-[86dvh] sm:h-[690px] max-h-[90dvh] bg-white dark:bg-[#0E0E14] border border-slate-200 dark:border-[#262632] rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 flex flex-col gap-3 sm:gap-4 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-[#222228] flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-purple-50 dark:bg-[#1A1626] border border-purple-200 dark:border-purple-800/40 text-[#8048A8] dark:text-[#D1A7FF] flex items-center justify-center flex-shrink-0">
              <Award className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-black text-sm sm:text-base text-slate-900 dark:text-white truncate">
                Marks Finder &amp; Subject Toppers
              </h3>
              <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 truncate">
                Inspect any student&apos;s marks across all semesters or find highest scorers per subject.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => void loadAllMarks(true)}
              disabled={isLoading}
              className="px-3 py-1.5 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1A1A24] transition-all cursor-pointer"
            >
              <XCircle className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('student')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'student'
                ? 'bg-[#8048A8] text-white shadow-xs'
                : 'bg-slate-100 dark:bg-[#181822] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#222230]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Student Marks (All Semesters)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('toppers')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'toppers'
                ? 'bg-[#8048A8] text-white shadow-xs'
                : 'bg-slate-100 dark:bg-[#181822] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#222230]'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            <span>Highest Marks (Subject Wise)</span>
          </button>
        </div>

        {/* TAB 1: STUDENT MARKS ACROSS ALL SEMESTERS */}
        {activeTab === 'student' && (
          <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 gap-3 overflow-hidden">
            {/* Student List */}
            <div className="md:col-span-4 flex flex-col gap-2 min-h-0 max-h-[210px] md:max-h-none border border-slate-200/80 dark:border-[#22222C] rounded-2xl p-2.5 bg-slate-50/70 dark:bg-[#12121A]">
              <div className="relative flex-shrink-0">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={studentQuery}
                  onChange={(e) => setStudentQuery(e.target.value)}
                  placeholder="Search student name or USN..."
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#181822] text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-[#8048A8]"
                />
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-1 pr-0.5">
                {sortedStudents.map((st) => {
                  const isActive = selectedStudent?.usn === st.usn;
                  return (
                    <button
                      key={st.usn}
                      type="button"
                      onClick={() => setSelectedUsn(st.usn)}
                      className={`w-full text-left px-2.5 py-2 rounded-xl border transition-all cursor-pointer ${
                        isActive
                          ? 'bg-[#8048A8] text-white border-[#8048A8] shadow-xs'
                          : 'bg-white dark:bg-[#181822] text-slate-800 dark:text-slate-200 border-slate-200/80 dark:border-[#242430] hover:border-[#8048A8]/50'
                      }`}
                    >
                      <p className="text-xs font-bold truncate">{st.name}</p>
                      <p
                        className={`text-[10px] font-mono ${
                          isActive ? 'text-purple-100' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {st.usn} • Sem {st.current_semester || '—'}
                      </p>
                    </button>
                  );
                })}
                {sortedStudents.length === 0 && (
                  <p className="text-center text-xs text-slate-400 py-6">No students found.</p>
                )}
              </div>
            </div>

            {/* Selected Student Marks */}
            <div className="md:col-span-8 flex flex-col gap-2.5 min-h-0 overflow-hidden">
              {selectedStudent ? (
                <>
                  <div className="p-3 rounded-2xl border border-slate-200/80 dark:border-[#22222C] bg-slate-50/70 dark:bg-[#12121A] flex flex-wrap items-center justify-between gap-2 flex-shrink-0">
                    <div className="min-w-0">
                      <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                        {selectedStudent.name}
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                        {selectedStudent.usn} • Current Sem {selectedStudent.current_semester || '—'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setStudentSemFilter('ALL')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                          studentSemFilter === 'ALL'
                            ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                            : 'bg-white dark:bg-[#1B1B24] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-zinc-800'
                        }`}
                      >
                        All Sems
                      </button>
                      {connectedSemesters.map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => setStudentSemFilter(s)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                            studentSemFilter === s
                              ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                              : 'bg-white dark:bg-[#1B1B24] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-zinc-800'
                          }`}
                        >
                          S{s}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 pr-1">
                    {isLoading && selectedStudentSemesters.length === 0 && (
                      <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                        <RefreshCw className="w-5 h-5 animate-spin text-[#8048A8]" />
                        <span>Loading semester marks...</span>
                      </div>
                    )}

                    {!isLoading && selectedStudentSemesters.length === 0 && (
                      <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-zinc-800 rounded-2xl">
                        No marks records found for {selectedStudent.usn} in connected semesters.
                      </div>
                    )}

                    {selectedStudentSemesters.map(({ sem, record }) => (
                      <div
                        key={sem}
                        className="rounded-2xl border border-slate-200/90 dark:border-[#242430] bg-white dark:bg-[#12121A] overflow-hidden"
                      >
                        <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-[#171722] border-b border-slate-200/80 dark:border-[#22222C] flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                            <BookOpen className="w-3.5 h-3.5 text-[#8048A8] dark:text-[#D1A7FF]" />
                            <span>Semester {sem}</span>
                          </span>
                          <div className="flex items-center gap-2 text-[11px]">
                            <span className="px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/40 text-[#8048A8] dark:text-[#D1A7FF] font-bold border border-purple-200 dark:border-purple-800/40">
                              SGPA: {record.summary.sgpa || '—'}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#22222E] text-slate-700 dark:text-slate-300 font-bold">
                              {record.summary.status || '—'}
                            </span>
                          </div>
                        </div>

                        <div className="divide-y divide-slate-100 dark:divide-[#1E1E28]">
                          {record.subjects.map((sub) => (
                            <div key={sub.code} className="px-3.5 py-2.5 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#1D1D28] text-slate-700 dark:text-slate-300">
                                      {sub.code}
                                    </span>
                                    <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                      {sub.name}
                                    </span>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 flex-shrink-0">
                                  <span className="text-xs font-black text-slate-900 dark:text-white">
                                    {sub.total} / {sub.maxTotal}
                                  </span>
                                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/40 text-[#8048A8] dark:text-[#D1A7FF] border border-purple-200 dark:border-purple-800/40">
                                    {sub.grade || '—'}
                                  </span>
                                </div>
                              </div>
                              {sub.assessments.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  {sub.assessments.map((a) => (
                                    <span
                                      key={a.name}
                                      className="text-[10px] px-1.5 py-0.5 rounded bg-slate-50 dark:bg-[#181822] text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-[#242430]"
                                    >
                                      {a.name}: <strong>{a.score}</strong>/{a.max}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="py-12 text-center text-xs text-slate-400">
                  Select a student to view marks.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: HIGHEST MARKS SUBJECT WISE */}
        {activeTab === 'toppers' && (
          <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 flex-shrink-0">
              <div className="flex flex-wrap items-center gap-1.5">
                {ALL_SEMESTERS.map((sem) => {
                  const isConnected = connectedSemesters.includes(sem);
                  return (
                    <button
                      key={sem}
                      type="button"
                      disabled={!isConnected}
                      onClick={() => {
                        setTopperSem(sem);
                        setExpandedTopperCode(null);
                      }}
                      className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        topperSem === sem
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                          : 'bg-slate-100 dark:bg-[#181822] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#222230]'
                      }`}
                    >
                      Sem {sem}
                    </button>
                  );
                })}
              </div>

              <div className="relative sm:w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={subjectQuery}
                  onChange={(e) => setSubjectQuery(e.target.value)}
                  placeholder="Filter subject code or name..."
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#181822] text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-[#8048A8]"
                />
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2.5 pr-1">
              {isLoading && topperGroups.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                  <RefreshCw className="w-5 h-5 animate-spin text-[#8048A8]" />
                  <span>Calculating highest marks for Semester {topperSem}...</span>
                </div>
              ) : topperGroups.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-zinc-800 rounded-2xl">
                  No scored subjects found for Semester {topperSem}.
                </div>
              ) : (
                topperGroups.map((grp) => {
                  const isExpanded = expandedTopperCode === grp.code;
                  return (
                    <div
                      key={grp.code}
                      className="p-3.5 rounded-2xl border border-slate-200/90 dark:border-[#22222C] bg-slate-50/70 dark:bg-[#12121A] space-y-2.5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-white dark:bg-[#1C1C26] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-zinc-800">
                              {grp.code}
                            </span>
                            <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                              {grp.name}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0">
                          <span className="px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-[#F8D299] border border-amber-200 dark:border-amber-800/40 text-xs font-black inline-flex items-center gap-1">
                            <Crown className="w-3.5 h-3.5" />
                            <span>
                              Highest: {grp.topScore} / {grp.maxTotal}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTopperCode(isExpanded ? null : grp.code)
                            }
                            className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#1B1B26] border border-slate-200 dark:border-zinc-800 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:border-[#8048A8] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span>Top 5</span>
                            <ChevronDown
                              className={`w-3 h-3 transition-transform ${
                                isExpanded ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                        </div>
                      </div>

                      {/* Highest Scorer(s) */}
                      <div className="flex flex-wrap gap-1.5">
                        {grp.toppers.map((t) => (
                          <div
                            key={t.usn}
                            className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#191924] border border-purple-200/80 dark:border-purple-800/40 flex items-center gap-2 text-xs"
                          >
                            <span className="font-bold text-slate-900 dark:text-white">
                              {t.name}
                            </span>
                            <span className="font-mono text-[10px] text-slate-500">
                              ({t.usn})
                            </span>
                            <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-950/40 text-[#8048A8] dark:text-[#D1A7FF]">
                              {t.total} • {t.grade}
                            </span>
                          </div>
                        ))}
                      </div>

                      {/* Expandable Top 5 */}
                      {isExpanded && (
                        <div className="pt-2 border-t border-slate-200/70 dark:border-[#22222C] space-y-1">
                          {grp.top5.map((entry, idx) => (
                            <div
                              key={`${entry.usn}-${idx}`}
                              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#171722] flex items-center justify-between text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-[11px] font-black text-slate-400 w-4">
                                  #{idx + 1}
                                </span>
                                <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                                  {entry.name}
                                </span>
                                <span className="font-mono text-[10px] text-slate-500">
                                  {entry.usn}
                                </span>
                              </div>
                              <span className="font-black text-[#8048A8] dark:text-[#D1A7FF] flex-shrink-0">
                                {entry.total} / {grp.maxTotal} ({entry.grade})
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
