import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Info,
  RefreshCw,
  Search,
  Send,
  XCircle,
} from 'lucide-react';
import { StudentSemesterMarks } from '../../types/marks';
import { ChangeRequest } from '../../types/admin';
import { adminSheetService } from '../../services/adminSheetService';
import { activityService } from '../../services/activityService';

interface EditMarksModalProps {
  isOpen: boolean;
  marks: StudentSemesterMarks | null;
  onClose: () => void;
  onSubmitted: (created: ChangeRequest[]) => void;
}

interface MarksEditableField {
  key: string;
  fieldName: string;
  displayLabel: string;
  originalValue: string;
  currentValue: string;
}

const cleanInput = (val?: string | number | null): string => {
  if (val === undefined || val === null) return '';
  const s = String(val).trim();
  return s.toUpperCase() === 'NA' || s === '-' ? '' : s;
};

const makeFieldKey = (subjectCode: string, metric: string) => `${subjectCode}::${metric}`;

export const EditMarksModal: React.FC<EditMarksModalProps> = React.memo(
  ({ isOpen, marks, onClose, onSubmitted }) => {
    const [initialValues, setInitialValues] = useState<Record<string, string>>({});
    const [draftValues, setDraftValues] = useState<Record<string, string>>({});
    const [subjectFilter, setSubjectFilter] = useState('');
    const [showOnlyModified, setShowOnlyModified] = useState(false);
    const [reason, setReason] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    useEffect(() => {
      if (isOpen && marks) {
        const init: Record<string, string> = {};
        marks.subjects.forEach((sub) => {
          sub.assessments.forEach((ass) => {
            init[makeFieldKey(sub.code, ass.name)] = cleanInput(ass.score);
          });
          init[makeFieldKey(sub.code, 'Total')] = cleanInput(sub.total);
          init[makeFieldKey(sub.code, 'Grade')] = cleanInput(sub.grade);
          init[makeFieldKey(sub.code, 'Grade Point')] = cleanInput(sub.gradePoint);
          init[makeFieldKey(sub.code, 'Credit Points')] = cleanInput(sub.creditPoints);
        });
        init[makeFieldKey('Summary', 'SGPA')] = cleanInput(marks.summary?.sgpa);
        init[makeFieldKey('Summary', 'Result Status')] = cleanInput(marks.summary?.status);

        setInitialValues(init);
        setDraftValues({ ...init });
        setSubjectFilter('');
        setShowOnlyModified(false);
        setReason('');
        setErrorMsg(null);
      }
    }, [isOpen, marks]);

    useEffect(() => {
      if (!isOpen) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [isOpen, onClose]);

    const changedFields = useMemo<MarksEditableField[]>(() => {
      if (!marks) return [];
      const changes: MarksEditableField[] = [];

      marks.subjects.forEach((sub) => {
        const metrics: string[] = [
          ...sub.assessments.map((a) => a.name),
          'Total',
          'Grade',
          'Grade Point',
          'Credit Points',
        ];
        metrics.forEach((metric) => {
          const key = makeFieldKey(sub.code, metric);
          const orig = (initialValues[key] || '').trim();
          const curr = (draftValues[key] || '').trim();
          if (curr !== orig && curr.length > 0) {
            changes.push({
              key,
              fieldName: `Marks | Sem ${marks.semester} | ${sub.code} | ${metric}`,
              displayLabel: `${sub.code} (${metric})`,
              originalValue: orig,
              currentValue: curr,
            });
          }
        });
      });

      (['SGPA', 'Result Status'] as const).forEach((metric) => {
        const key = makeFieldKey('Summary', metric);
        const orig = (initialValues[key] || '').trim();
        const curr = (draftValues[key] || '').trim();
        if (curr !== orig && curr.length > 0) {
          changes.push({
            key,
            fieldName: `Marks | Sem ${marks.semester} | Summary | ${metric}`,
            displayLabel: `Summary (${metric})`,
            originalValue: orig,
            currentValue: curr,
          });
        }
      });

      return changes;
    }, [marks, initialValues, draftValues]);

    const modifiedSubjectSet = useMemo(() => {
      const set = new Set<string>();
      changedFields.forEach((cf) => {
        const prefix = cf.key.split('::')[0];
        if (prefix) set.add(prefix);
      });
      return set;
    }, [changedFields]);

    const visibleSubjects = useMemo(() => {
      if (!marks) return [];
      const q = subjectFilter.trim().toLowerCase();
      return marks.subjects.filter((sub) => {
        if (showOnlyModified && !modifiedSubjectSet.has(sub.code)) {
          return false;
        }
        if (q) {
          return (
            sub.code.toLowerCase().includes(q) ||
            sub.name.toLowerCase().includes(q) ||
            sub.type.toLowerCase().includes(q)
          );
        }
        return true;
      });
    }, [marks, subjectFilter, showOnlyModified, modifiedSubjectSet]);

    if (!isOpen || !marks) return null;

    const updateField = (subjectCode: string, metric: string, value: string) => {
      const key = makeFieldKey(subjectCode, metric);
      setDraftValues((prev) => ({ ...prev, [key]: value }));
    };

    const getVal = (subjectCode: string, metric: string) => {
      return draftValues[makeFieldKey(subjectCode, metric)] ?? '';
    };

    const isModified = (subjectCode: string, metric: string) => {
      const key = makeFieldKey(subjectCode, metric);
      const orig = (initialValues[key] || '').trim();
      const curr = (draftValues[key] || '').trim();
      return curr !== orig && curr.length > 0;
    };

    const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (changedFields.length === 0) return;

      setIsSubmitting(true);
      setErrorMsg(null);
      try {
        const items = changedFields.map((cf) => ({
          student_usn: marks.usn,
          student_name: marks.name,
          field_name: cf.fieldName,
          old_value: cf.originalValue || '-',
          new_value: cf.currentValue,
          reason: reason.trim(),
        }));

        const res = await adminSheetService.submitChangeRequestsBatch(items);
        if (res.success) {
          activityService.trackItemOpen(
            'Semester Marks',
            `Requested Sem ${marks.semester} marks edit (${changedFields.map((f) => f.displayLabel).join(', ')})`
          );
          onSubmitted(res.requests);
          onClose();
        } else {
          setErrorMsg(res.error || 'Could not submit marks change request. Please try again.');
        }
      } catch (err: any) {
        setErrorMsg(err?.message || 'Unexpected error submitting marks change request.');
      } finally {
        setIsSubmitting(false);
      }
    };

    const baseInputClass =
      'w-full px-2.5 py-1.5 text-xs rounded-xl border bg-white dark:bg-[#161620] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#8048A8]/20 transition-colors';

    const getInputClass = (modified: boolean) =>
      `${baseInputClass} ${
        modified
          ? 'border-[#8048A8] ring-1 ring-[#8048A8]/30 bg-purple-50/40 dark:bg-purple-950/20 font-bold'
          : 'border-slate-200 dark:border-[#2A2A36] focus:border-[#8048A8]'
      }`;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/55 dark:bg-black/75 backdrop-blur-[3px]" onClick={onClose}>
        <div
          className="w-full max-w-3xl h-[84dvh] sm:h-[650px] max-h-[90dvh] bg-white dark:bg-[#0E0E14] border border-slate-200 dark:border-[#262632] rounded-3xl shadow-2xl p-4 sm:p-6 flex flex-col gap-3.5 overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-[#222228] flex-shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/40 text-[#8048A8] dark:text-[#D1A7FF] flex items-center justify-center flex-shrink-0">
                <Edit3 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-black text-base text-slate-900 dark:text-white truncate">
                  Edit Semester {marks.semester} Marks
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  Modified scores &amp; grades are sent to administrator approval before updating the Master-Sheet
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

          {/* Info + Quick Subject Filter */}
          <div className="space-y-2.5 flex-shrink-0">
            <div className="p-2.5 px-3 rounded-xl bg-purple-50/70 dark:bg-purple-950/25 border border-purple-200/80 dark:border-purple-800/40 text-[11px] text-slate-700 dark:text-slate-300 flex items-center gap-2">
              <Info className="w-3.5 h-3.5 text-[#8048A8] dark:text-[#D1A7FF] flex-shrink-0" />
              <span>
                Student <strong className="font-mono">{marks.usn}</strong> &bull; Semester{' '}
                <strong>{marks.semester}</strong>. Only edited values will be submitted for review.
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={subjectFilter}
                  onChange={(e) => setSubjectFilter(e.target.value)}
                  placeholder="Filter subject by code or name (e.g. DMGT, DSA)..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#161620] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#8048A8]"
                />
              </div>

              <button
                type="button"
                onClick={() => setShowOnlyModified((prev) => !prev)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                  showOnlyModified
                    ? 'bg-[#8048A8] text-white border-[#8048A8]'
                    : 'bg-slate-50 dark:bg-[#161620] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#2A2A36] hover:border-[#8048A8]/50'
                }`}
              >
                Edited ({modifiedSubjectSet.size})
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="p-2.5 px-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/40 text-xs text-rose-700 dark:text-rose-300 flex-shrink-0">
              {errorMsg}
            </div>
          )}

          {/* Scrollable Form */}
          <form
            id="edit-marks-form"
            onSubmit={handleSubmit}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3.5 pr-1"
          >
            {visibleSubjects.length === 0 ? (
              <div className="p-8 text-center rounded-2xl border border-dashed border-slate-200 dark:border-zinc-800 text-xs text-slate-500 dark:text-slate-400">
                {showOnlyModified
                  ? 'No courses have been edited yet. Turn off the Edited filter to view all courses.'
                  : `No courses matched "${subjectFilter}".`}
              </div>
            ) : (
              visibleSubjects.map((sub) => {
                const subEdited = modifiedSubjectSet.has(sub.code);
                return (
                  <div
                    key={sub.code}
                    className={`p-3.5 rounded-2xl border transition-colors space-y-3 ${
                      subEdited
                        ? 'border-[#8048A8]/50 bg-purple-50/20 dark:bg-purple-950/10'
                        : 'border-slate-200/90 dark:border-[#22222C] bg-slate-50/60 dark:bg-[#121218]'
                    }`}
                  >
                    {/* Course Header */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-2 py-0.5 rounded-lg text-[11px] font-extrabold font-mono bg-slate-900 dark:bg-[#1C1C26] text-[#F8D299]">
                          {sub.code}
                        </span>
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {sub.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white dark:bg-[#1A1A24] border border-slate-200 dark:border-zinc-700 text-slate-500 dark:text-slate-400">
                          {sub.type} &bull; {sub.credits || '0'} Cr
                        </span>
                        {subEdited && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-950/60 text-[#8048A8] dark:text-[#D1A7FF]">
                            Edited
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Individual Assessments */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {sub.assessments.map((ass) => (
                        <div key={ass.name}>
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1 truncate">
                            {ass.name}{' '}
                            <span className="text-slate-400 dark:text-zinc-500">/ {ass.max}</span>
                          </label>
                          <input
                            type="text"
                            value={getVal(sub.code, ass.name)}
                            onChange={(e) => updateField(sub.code, ass.name, e.target.value)}
                            placeholder="-"
                            className={getInputClass(isModified(sub.code, ass.name))}
                          />
                        </div>
                      ))}
                    </div>

                    {/* Course Totals & Grade Row */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200/70 dark:border-[#1E1E28]">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                          Total <span className="text-slate-400 dark:text-zinc-500">/ {sub.maxTotal}</span>
                        </label>
                        <input
                          type="text"
                          value={getVal(sub.code, 'Total')}
                          onChange={(e) => updateField(sub.code, 'Total', e.target.value)}
                          placeholder="-"
                          className={getInputClass(isModified(sub.code, 'Total'))}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                          Grade
                        </label>
                        <input
                          type="text"
                          value={getVal(sub.code, 'Grade')}
                          onChange={(e) => updateField(sub.code, 'Grade', e.target.value)}
                          placeholder="e.g. A+"
                          className={getInputClass(isModified(sub.code, 'Grade'))}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                          Grade Point
                        </label>
                        <input
                          type="text"
                          value={getVal(sub.code, 'Grade Point')}
                          onChange={(e) => updateField(sub.code, 'Grade Point', e.target.value)}
                          placeholder="-"
                          className={getInputClass(isModified(sub.code, 'Grade Point'))}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                          Credit Points
                        </label>
                        <input
                          type="text"
                          value={getVal(sub.code, 'Credit Points')}
                          onChange={(e) => updateField(sub.code, 'Credit Points', e.target.value)}
                          placeholder="-"
                          className={getInputClass(isModified(sub.code, 'Credit Points'))}
                        />
                      </div>
                    </div>
                  </div>
                );
              })
            )}

            {/* Semester Summary Fields */}
            <div
              className={`p-3.5 rounded-2xl border space-y-2.5 ${
                modifiedSubjectSet.has('Summary')
                  ? 'border-[#8048A8]/50 bg-purple-50/20 dark:bg-purple-950/10'
                  : 'border-slate-200/90 dark:border-[#22222C] bg-slate-50/60 dark:bg-[#121218]'
              }`}
            >
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Semester {marks.semester} Summary
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    SGPA
                  </label>
                  <input
                    type="text"
                    value={getVal('Summary', 'SGPA')}
                    onChange={(e) => updateField('Summary', 'SGPA', e.target.value)}
                    placeholder="e.g. 9.25"
                    className={getInputClass(isModified('Summary', 'SGPA'))}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    Result Status
                  </label>
                  <input
                    type="text"
                    value={getVal('Summary', 'Result Status')}
                    onChange={(e) => updateField('Summary', 'Result Status', e.target.value)}
                    placeholder="e.g. PASS"
                    className={getInputClass(isModified('Summary', 'Result Status'))}
                  />
                </div>
              </div>
            </div>

            {/* Reason */}
            <div className="space-y-1.5 pt-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Reason / Note for Admin (optional)
              </label>
              <textarea
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Re-evaluation score updated or CAE-2 marks discrepancy"
                className={`${baseInputClass} border-slate-200 dark:border-[#2A2A36] focus:border-[#8048A8] resize-none`}
              />
            </div>
          </form>

          {/* Footer */}
          <div className="pt-3 border-t border-slate-200/80 dark:border-[#222228] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 flex-shrink-0">
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 min-w-0">
              {changedFields.length > 0 ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                  <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                    {changedFields.length} mark{changedFields.length === 1 ? '' : 's'} edited:{' '}
                    {changedFields.map((f) => f.displayLabel).join(', ')}
                  </span>
                </>
              ) : (
                <span>Modify any score, grade, or summary field above to submit a request</span>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 flex-shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E1E26] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="edit-marks-form"
                disabled={isSubmitting || changedFields.length === 0}
                className="px-4 py-2 rounded-xl bg-[#8048A8] hover:bg-[#6c3990] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Sending Request...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>Submit for Approval</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
);
