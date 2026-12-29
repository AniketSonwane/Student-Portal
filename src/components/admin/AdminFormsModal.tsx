import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BarChart3,
  Bell,
  Check,
  Copy,
  Download,
  Edit2,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Link2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Search,
  Table2,
  Trash2,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  FormField,
  FormFieldType,
  FormPrefillKey,
  FormResponsesData,
  FormStatus,
  FORM_FIELD_TYPE_META,
  FORM_PREFILL_OPTIONS,
  PortalForm,
} from '../../types/forms';
import { formsService } from '../../services/formsService';
import { notificationService } from '../../services/notificationService';
import { FORMS_DRIVE_FOLDER_URL } from '../../config/sheetsConfig';
import { ROUTES } from '../../utils/constants';
import { AdminSavingOverlay } from './AdminSavingOverlay';

type ModalView = 'list' | 'builder' | 'responses';
type ResponsesTab = 'analysis' | 'data';

interface AdminFormsModalProps {
  isOpen: boolean;
  adminEmail: string;
  onClose: () => void;
}

const makeField = (type: FormFieldType = 'text'): FormField => {
  const needsOptions = type === 'dropdown' || type === 'radio' || type === 'checkbox';
  return {
    id: `fld-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    label: '',
    type,
    required: false,
    placeholder: '',
    helpText: '',
    ...(needsOptions ? { options: ['Option 1', 'Option 2'] } : {}),
    ...(type === 'rating' ? { min: 1, max: 5 } : {}),
  };
};

const getFieldMeta = (type: FormFieldType) =>
  FORM_FIELD_TYPE_META.find((m) => m.type === type) || FORM_FIELD_TYPE_META[0];

const escapeCsv = (val: string): string => {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
};

export const AdminFormsModal: React.FC<AdminFormsModalProps> = ({
  isOpen,
  adminEmail,
  onClose,
}) => {
  const [view, setView] = useState<ModalView>('list');
  const [forms, setForms] = useState<PortalForm[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savingMsg, setSavingMsg] = useState('Saving form...');
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError?: boolean } | null>(null);
  const [listSearch, setListSearch] = useState('');
  const [listFilter, setListFilter] = useState<'ALL' | FormStatus>('ALL');
  const [copiedLinkFormId, setCopiedLinkFormId] = useState<string | null>(null);

  // Builder state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingSheetId, setEditingSheetId] = useState<string | undefined>(undefined);
  const [editingSheetUrl, setEditingSheetUrl] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [targetSemester, setTargetSemester] = useState<string>('ALL');
  const [status, setStatus] = useState<FormStatus>('OPEN');
  const [deadline, setDeadline] = useState('');
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [allowResubmit, setAllowResubmit] = useState(false);
  const [prefilledFields, setPrefilledFields] = useState<FormPrefillKey[]>(['name', 'email', 'usn']);
  const [prefilledLocked, setPrefilledLocked] = useState(true);
  const [fields, setFields] = useState<FormField[]>([makeField('text')]);
  const [notifyStudents, setNotifyStudents] = useState(true);

  // Responses state
  const [responsesTab, setResponsesTab] = useState<ResponsesTab>('analysis');
  const [responsesForm, setResponsesForm] = useState<PortalForm | null>(null);
  const [responsesData, setResponsesData] = useState<FormResponsesData | null>(null);
  const [isLoadingResponses, setIsLoadingResponses] = useState(false);
  const [responseSearch, setResponseSearch] = useState('');

  const flashMsg = (text: string, isError = false) => {
    setStatusMsg({ text, isError });
    if (!isError) setTimeout(() => setStatusMsg(null), 4500);
  };

  const loadForms = async (force = true) => {
    setIsLoading(true);
    try {
      const res = await formsService.fetchAdminForms(force);
      if (res.success && res.data) {
        setForms(res.data);
      } else {
        flashMsg(res.error || 'Could not load forms list.', true);
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setView('list');
      setStatusMsg(null);
      setListSearch('');
      setListFilter('ALL');
      void loadForms(true);
    }
  }, [isOpen]);

  const startCreate = () => {
    setEditingId(null);
    setEditingSheetId(undefined);
    setEditingSheetUrl(undefined);
    setTitle('');
    setDescription('');
    setTargetSemester('ALL');
    setStatus('OPEN');
    setDeadline('');
    setAllowMultiple(false);
    setAllowResubmit(false);
    setPrefilledFields(['name', 'email', 'usn']);
    setPrefilledLocked(true);
    setFields([makeField('text')]);
    setNotifyStudents(true);
    setStatusMsg(null);
    setView('builder');
  };

  const startEdit = (form: PortalForm) => {
    setEditingId(form.id);
    setEditingSheetId(form.sheetId);
    setEditingSheetUrl(form.sheetUrl);
    setTitle(form.title);
    setDescription(form.description || '');
    setTargetSemester(form.targetSemester || 'ALL');
    setStatus(form.status);
    setDeadline(form.deadline || '');
    setAllowMultiple(Boolean(form.allowMultiple));
    setAllowResubmit(Boolean(form.allowResubmit));
    setPrefilledFields(
      Array.isArray(form.prefilledFields) ? [...form.prefilledFields] : ['name', 'email', 'usn']
    );
    setPrefilledLocked(form.prefilledLocked !== false);
    setFields(
      form.fields.length > 0
        ? form.fields.map((f) => ({
            ...f,
            options: f.options ? [...f.options] : undefined,
          }))
        : [makeField('text')]
    );
    setNotifyStudents(false);
    setStatusMsg(null);
    setView('builder');
  };

  const openResponses = async (form: PortalForm) => {
    setResponsesForm(form);
    setResponsesData(null);
    setResponsesTab('analysis');
    setResponseSearch('');
    setView('responses');
    setIsLoadingResponses(true);
    try {
      const res = await formsService.fetchFormResponses(form.id);
      if (res.success && res.data) {
        setResponsesData(res.data);
      } else {
        flashMsg(res.error || 'Could not load responses.', true);
      }
    } finally {
      setIsLoadingResponses(false);
    }
  };

  const toggleTargetSem = (sem: number) => {
    if (targetSemester === 'ALL') {
      setTargetSemester(String(sem));
      return;
    }
    const parts = targetSemester
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const key = String(sem);
    const next = parts.includes(key) ? parts.filter((p) => p !== key) : [...parts, key].sort((a, b) => Number(a) - Number(b));
    setTargetSemester(next.length === 0 || next.length === 8 ? 'ALL' : next.join(','));
  };

  const togglePrefill = (key: FormPrefillKey) => {
    setPrefilledFields((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const updateField = (id: string, patch: Partial<FormField>) => {
    setFields((prev) =>
      prev.map((f) => {
        if (f.id !== id) return f;
        const next: FormField = { ...f, ...patch };
        if (patch.type) {
          const meta = getFieldMeta(patch.type);
          if (meta.needsOptions && (!next.options || next.options.length === 0)) {
            next.options = ['Option 1', 'Option 2'];
          }
          if (patch.type === 'rating') {
            next.min = next.min ?? 1;
            next.max = next.max ?? 5;
          }
        }
        return next;
      })
    );
  };

  const moveField = (idx: number, dir: -1 | 1) => {
    setFields((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const duplicateField = (idx: number) => {
    setFields((prev) => {
      const orig = prev[idx];
      const clone: FormField = {
        ...orig,
        id: `fld-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
        options: orig.options ? [...orig.options] : undefined,
      };
      const copy = [...prev];
      copy.splice(idx + 1, 0, clone);
      return copy;
    });
  };

  const removeField = (id: string) => {
    setFields((prev) => (prev.length <= 1 ? prev : prev.filter((f) => f.id !== id)));
  };

  const addOption = (fieldId: string) => {
    setFields((prev) =>
      prev.map((f) => {
        if (f.id !== fieldId) return f;
        const opts = f.options ? [...f.options] : [];
        opts.push(`Option ${opts.length + 1}`);
        return { ...f, options: opts };
      })
    );
  };

  const updateOption = (fieldId: string, optIdx: number, val: string) => {
    setFields((prev) =>
      prev.map((f) => {
        if (f.id !== fieldId) return f;
        const opts = f.options ? [...f.options] : [];
        opts[optIdx] = val;
        return { ...f, options: opts };
      })
    );
  };

  const removeOption = (fieldId: string, optIdx: number) => {
    setFields((prev) =>
      prev.map((f) => {
        if (f.id !== fieldId) return f;
        const opts = (f.options || []).filter((_, i) => i !== optIdx);
        return { ...f, options: opts.length > 0 ? opts : ['Option 1'] };
      })
    );
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      flashMsg('Please enter a form title.', true);
      return;
    }
    const cleanFields = fields.map((f, idx) => ({
      ...f,
      label: f.label.trim() || `Question ${idx + 1}`,
      placeholder: (f.placeholder || '').trim(),
      helpText: (f.helpText || '').trim(),
      options: getFieldMeta(f.type).needsOptions
        ? (f.options || []).map((o) => o.trim()).filter(Boolean)
        : undefined,
    }));

    setSavingMsg(
      editingId
        ? 'Updating form & syncing Analysis tab...'
        : 'Creating Google Sheet (Whole Data + Analysis) in Drive...'
    );
    setIsSaving(true);
    setStatusMsg(null);
    try {
      const res = await formsService.saveForm({
        ...(editingId ? { id: editingId } : {}),
        title: title.trim(),
        description: description.trim(),
        targetSemester,
        status,
        deadline: deadline.trim(),
        allowMultiple,
        allowResubmit,
        prefilledFields,
        prefilledLocked,
        fields: cleanFields,
        sheetId: editingSheetId,
        sheetUrl: editingSheetUrl,
        createdBy: adminEmail || 'Administrator',
      });

      if (res.success && res.form) {
        const saved = res.form;
        setForms((prev) =>
          editingId ? prev.map((f) => (f.id === saved.id ? saved : f)) : [saved, ...prev]
        );

        if (!editingId && notifyStudents && status === 'OPEN') {
          const semTarget =
            targetSemester !== 'ALL' && !targetSemester.includes(',') ? targetSemester : 'ALL';
          await notificationService.createNotification({
            type: 'CUSTOM',
            title: `New Form: ${saved.title}`,
            message: saved.deadline
              ? `Please fill out this form before ${saved.deadline.replace('T', ' ')}.`
              : saved.description || 'A new form is now open for submission.',
            section: 'Forms',
            targetSemester: semTarget,
            route: ROUTES.FORMS,
            createdBy: 'Administrator',
          });
        }

        setView('list');
        flashMsg(
          editingId
            ? `Updated "${saved.title}" and synced its Analysis tab.`
            : `Created "${saved.title}" with Whole Data & Analysis tabs in Drive!`
        );
      } else {
        flashMsg(res.error || 'Could not save form.', true);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleSetStatus = async (form: PortalForm, nextStatus: FormStatus) => {
    const labelMap: Record<FormStatus, string> = {
      OPEN: 'Showing form to students...',
      CLOSED: 'Closing form...',
      DRAFT: 'Hiding form from students...',
    };
    const msgMap: Record<FormStatus, string> = {
      OPEN: `"${form.title}" is now visible and accepting responses.`,
      CLOSED: `"${form.title}" is now closed (no longer accepting responses).`,
      DRAFT: `"${form.title}" is now hidden from students.`,
    };
    setSavingMsg(labelMap[nextStatus]);
    setIsSaving(true);
    try {
      const res = await formsService.setFormStatus(form.id, nextStatus);
      if (res.success) {
        setForms((prev) =>
          prev.map((f) => (f.id === form.id ? { ...f, status: nextStatus } : f))
        );
        flashMsg(msgMap[nextStatus]);
      } else {
        flashMsg(res.error || 'Failed to update status.', true);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleCopyShareLink = async (form: PortalForm) => {
    const shareUrl = `${window.location.origin}${ROUTES.FORMS}?form=${encodeURIComponent(form.id)}`;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        copied = true;
      }
    } catch {}
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = shareUrl;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {}
    }

    if (copied) {
      setCopiedLinkFormId(form.id);
      setTimeout(() => {
        setCopiedLinkFormId((prev) => (prev === form.id ? null : prev));
      }, 2200);
      if (form.status === 'DRAFT') {
        flashMsg('Link copied! Note: this form is Hidden — click "Show" so students can open it.');
      } else if (form.status === 'CLOSED') {
        flashMsg('Link copied! Note: this form is Closed — click "Reopen" to accept responses.');
      } else {
        flashMsg('Shareable form link copied! Unauthenticated students will sign in and be redirected straight to this form.');
      }
    } else {
      window.prompt('Copy this shareable form link:', shareUrl);
    }
  };

  const handleDuplicate = async (form: PortalForm) => {
    setSavingMsg('Duplicating form and creating new Drive sheet...');
    setIsSaving(true);
    try {
      const res = await formsService.duplicateForm(form.id, adminEmail || 'Administrator');
      if (res.success && res.form) {
        setForms((prev) => [res.form!, ...prev]);
        flashMsg(`Duplicated "${form.title}" as a draft.`);
      } else {
        flashMsg(res.error || 'Failed to duplicate form.', true);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (form: PortalForm) => {
    if (
      !window.confirm(
        `Delete form "${form.title}"?\n\nIts Google Sheet in Drive will be moved to Trash.`
      )
    ) {
      return;
    }
    setSavingMsg('Deleting form...');
    setIsSaving(true);
    try {
      const res = await formsService.deleteForm(form.id, true);
      if (res.success) {
        setForms((prev) => prev.filter((f) => f.id !== form.id));
        flashMsg(`Deleted "${form.title}".`);
      } else {
        flashMsg(res.error || 'Failed to delete form.', true);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const listCounts = useMemo(() => {
    let open = 0;
    let closed = 0;
    let draft = 0;
    for (const f of forms) {
      if (f.status === 'OPEN') open++;
      else if (f.status === 'CLOSED') closed++;
      else draft++;
    }
    return { ALL: forms.length, OPEN: open, CLOSED: closed, DRAFT: draft };
  }, [forms]);

  const filteredForms = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return forms.filter((f) => {
      if (listFilter !== 'ALL' && f.status !== listFilter) return false;
      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        (f.description || '').toLowerCase().includes(q) ||
        f.targetSemester.toLowerCase().includes(q)
      );
    });
  }, [forms, listSearch, listFilter]);

  const filteredResponseRows = useMemo(() => {
    if (!responsesData) return [];
    const q = responseSearch.trim().toLowerCase();
    if (!q) return responsesData.rows;
    return responsesData.rows.filter((row) =>
      row.some((cell) => String(cell || '').toLowerCase().includes(q))
    );
  }, [responsesData, responseSearch]);

  const exportCsv = () => {
    if (!responsesData) return;
    const lines = [
      responsesData.headers.map(escapeCsv).join(','),
      ...responsesData.rows.map((r) => r.map(escapeCsv).join(',')),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(responsesData.title || 'form-responses').replace(/[^a-z0-9-_]+/gi, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/55 dark:bg-black/75 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <AdminSavingOverlay isVisible={isSaving} message={savingMsg} />
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-5xl h-[90dvh] max-h-[820px] bg-white dark:bg-[#0E0E14] border border-slate-200 dark:border-[#262632] rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 flex flex-col gap-3.5 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-[#222228] flex-shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {view !== 'list' && (
              <button
                type="button"
                onClick={() => setView('list')}
                className="p-2 rounded-xl border border-slate-200 dark:border-[#262632] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1A1A24] cursor-pointer"
                title="Back to Forms list"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="w-9 h-9 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/40 text-[#8048A8] dark:text-[#D1A7FF] flex items-center justify-center flex-shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-black text-sm sm:text-base text-slate-900 dark:text-white truncate">
                {view === 'list'
                  ? 'Forms Builder & Responses'
                  : view === 'builder'
                  ? editingId
                    ? 'Edit Form'
                    : 'Create New Form'
                  : `Responses — ${responsesForm?.title || ''}`}
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                1 Google Sheet per form in Drive folder · Whole Data + live Analysis tabs
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            {FORMS_DRIVE_FOLDER_URL && view === 'list' && (
              <a
                href={FORMS_DRIVE_FOLDER_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-[#262632] hover:bg-slate-100 dark:hover:bg-[#1A1A24] text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[#8048A8] dark:text-[#D1A7FF]" />
                <span>Drive Folder</span>
                <ExternalLink className="w-3 h-3 opacity-60" />
              </a>
            )}
            {view === 'list' && (
              <button
                type="button"
                onClick={() => void loadForms(true)}
                disabled={isLoading || isSaving}
                className="p-2 rounded-xl border border-slate-200 dark:border-[#262632] hover:bg-slate-100 dark:hover:bg-[#1A1A24] text-slate-600 dark:text-slate-300 cursor-pointer disabled:opacity-50"
                title="Refresh forms"
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-[#8048A8]' : ''}`} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1A1A24] cursor-pointer"
              aria-label="Close"
            >
              <XCircle className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Status Toast */}
        {statusMsg && (
          <div
            className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 flex-shrink-0 ${
              statusMsg.isError
                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/40'
                : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/40'
            }`}
          >
            {statusMsg.isError ? <AlertTriangle className="w-4 h-4 flex-shrink-0" /> : <Check className="w-4 h-4 flex-shrink-0" />}
            <span className="flex-1">{statusMsg.text}</span>
            <button type="button" onClick={() => setStatusMsg(null)} className="cursor-pointer opacity-70 hover:opacity-100">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* VIEW 1: FORMS LIST */}
        {view === 'list' && (
          <>
            <div className="flex items-center justify-between gap-2 flex-wrap flex-shrink-0">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={listSearch}
                  onChange={(e) => setListSearch(e.target.value)}
                  placeholder="Search forms..."
                  className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#262632] bg-slate-50 dark:bg-[#15151E] text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex items-center gap-2">
                {FORMS_DRIVE_FOLDER_URL && (
                  <a
                    href={FORMS_DRIVE_FOLDER_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="sm:hidden inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-[#262632] text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Drive</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={startCreate}
                  className="px-4 py-2 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Form</span>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 flex-shrink-0 no-scrollbar">
              {(
                [
                  { key: 'ALL', label: 'All' },
                  { key: 'OPEN', label: 'Showing / Open' },
                  { key: 'CLOSED', label: 'Closed' },
                  { key: 'DRAFT', label: 'Hidden' },
                ] as Array<{ key: 'ALL' | FormStatus; label: string }>
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setListFilter(tab.key)}
                  className={`px-3 py-1 rounded-full text-[11px] font-bold border transition-colors whitespace-nowrap cursor-pointer ${
                    listFilter === tab.key
                      ? 'bg-[#8048A8] text-white border-[#8048A8]'
                      : 'bg-slate-50 dark:bg-[#15151E] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#262632] hover:border-[#8048A8]/50'
                  }`}
                >
                  {tab.label} ({listCounts[tab.key]})
                </button>
              ))}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2.5 pr-1">
              {isLoading ? (
                <div className="py-16 flex items-center justify-center gap-2 text-xs text-slate-400">
                  <RefreshCw className="w-4 h-4 animate-spin text-[#8048A8]" />
                  <span>Loading forms...</span>
                </div>
              ) : filteredForms.length === 0 ? (
                <div className="p-10 rounded-2xl border border-dashed border-slate-200 dark:border-[#252534] text-center space-y-2">
                  <FileText className="w-8 h-8 text-slate-400 mx-auto" />
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                    {forms.length === 0 ? 'No forms created yet' : 'No matching forms'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Click &ldquo;Create Form&rdquo; to build a form and automatically create its Google Sheet in Drive.
                  </p>
                </div>
              ) : (
                filteredForms.map((form) => (
                  <div
                    key={form.id}
                    className="p-4 rounded-2xl border border-slate-200/80 dark:border-[#22222E] bg-slate-50/70 dark:bg-[#13131B] flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                            form.status === 'OPEN'
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/40'
                              : form.status === 'CLOSED'
                              ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/40'
                              : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/40'
                          }`}
                        >
                          {form.status === 'OPEN'
                            ? 'OPEN · Showing'
                            : form.status === 'CLOSED'
                            ? 'CLOSED'
                            : 'HIDDEN'}
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-950/50 text-[#8048A8] dark:text-[#D1A7FF]">
                          {form.targetSemester === 'ALL' ? 'All Semesters' : `Sem ${form.targetSemester}`}
                        </span>
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                          {form.responseCount} response{form.responseCount === 1 ? '' : 's'}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          • {form.fields.length} question{form.fields.length === 1 ? '' : 's'}
                        </span>
                      </div>

                      <h4 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                        {form.title}
                      </h4>
                      {form.description && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                          {form.description}
                        </p>
                      )}
                      {form.deadline && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                          Deadline: {form.deadline.replace('T', ' ')}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => void openResponses(form)}
                        className="px-3 py-1.5 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        <span>Responses</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyShareLink(form)}
                        className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                          copiedLinkFormId === form.id
                            ? 'border-emerald-400 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                            : 'border-purple-300 dark:border-purple-800/50 bg-purple-50 dark:bg-purple-950/30 text-[#8048A8] dark:text-[#D1A7FF] hover:bg-purple-100 dark:hover:bg-purple-900/40'
                        }`}
                        title="Copy direct shareable link (redirects students after login)"
                      >
                        {copiedLinkFormId === form.id ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedLinkFormId === form.id ? 'Copied!' : 'Copy Link'}</span>
                      </button>
                      {form.sheetUrl && (
                        <a
                          href={form.sheetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-800/50 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1"
                          title="Open dedicated Google Sheet (Whole Data + Analysis)"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                          <span>Sheet</span>
                        </a>
                      )}
                      {form.status !== 'OPEN' ? (
                        <button
                          type="button"
                          onClick={() => void handleSetStatus(form, 'OPEN')}
                          disabled={isSaving}
                          className="px-2.5 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-800/50 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          title={form.status === 'DRAFT' ? 'Show form to students and accept responses' : 'Reopen form to accept responses'}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{form.status === 'DRAFT' ? 'Show' : 'Reopen'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleSetStatus(form, 'CLOSED')}
                          disabled={isSaving}
                          className="px-2.5 py-1.5 rounded-xl border border-rose-300 dark:border-rose-800/50 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/40 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          title="Close form (stops accepting responses)"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>Close</span>
                        </button>
                      )}
                      {form.status !== 'DRAFT' && (
                        <button
                          type="button"
                          onClick={() => void handleSetStatus(form, 'DRAFT')}
                          disabled={isSaving}
                          className="px-2.5 py-1.5 rounded-xl border border-amber-300 dark:border-amber-800/50 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          title="Hide form from students completely"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Hide</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => startEdit(form)}
                        className="p-2 rounded-xl border border-slate-200 dark:border-[#2A2A36] text-slate-600 dark:text-slate-300 hover:text-[#8048A8] cursor-pointer"
                        title="Edit form"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDuplicate(form)}
                        className="p-2 rounded-xl border border-slate-200 dark:border-[#2A2A36] text-slate-600 dark:text-slate-300 hover:text-indigo-500 cursor-pointer"
                        title="Duplicate form"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(form)}
                        className="p-2 rounded-xl border border-slate-200 dark:border-[#2A2A36] text-slate-600 dark:text-slate-300 hover:text-rose-600 cursor-pointer"
                        title="Delete form"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}

        {/* VIEW 2: GOOGLE FORMS-STYLE BUILDER */}
        {view === 'builder' && (
          <form onSubmit={(e) => void handleSaveForm(e)} className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 pr-1">
              {/* Form Metadata Card */}
              <div className="p-4 rounded-2xl border border-[#8048A8]/40 bg-purple-50/40 dark:bg-[#141320] space-y-3">
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Form Title *"
                  className="w-full px-3.5 py-2.5 text-base font-bold rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white"
                />
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Form description / instructions (optional)"
                  className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white resize-y"
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Status</label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as FormStatus)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white"
                    >
                      <option value="OPEN">Open (Accepting Responses)</option>
                      <option value="DRAFT">Draft (Hidden from students)</option>
                      <option value="CLOSED">Closed</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Deadline (Optional)</label>
                    <input
                      type="datetime-local"
                      value={deadline}
                      onChange={(e) => setDeadline(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="space-y-1 flex flex-col justify-end">
                    <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowMultiple}
                        onChange={(e) => setAllowMultiple(e.target.checked)}
                        className="w-3.5 h-3.5 accent-[#8048A8]"
                      />
                      <span>Allow multiple responses</span>
                    </label>
                  </div>
                </div>

                {/* Resubmit / Edit Option (Disabled by default) */}
                <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowResubmit}
                      onChange={(e) => setAllowResubmit(e.target.checked)}
                      className="w-3.5 h-3.5 accent-[#8048A8]"
                    />
                    <span>Allow students to resubmit / update response</span>
                  </label>
                  <span className="text-[11px] text-slate-400">
                    {allowResubmit
                      ? 'Enabled: students can edit & overwrite their previous answer'
                      : 'Disabled: each student can submit only once'}
                  </span>
                </div>

                {/* Target Semesters */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">
                    Target Semesters
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setTargetSemester('ALL')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                        targetSemester === 'ALL'
                          ? 'bg-[#8048A8] text-white border-[#8048A8]'
                          : 'bg-white dark:bg-[#1A1A24] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#2A2A36]'
                      }`}
                    >
                      All (1–8)
                    </button>
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => {
                      const active =
                        targetSemester !== 'ALL' &&
                        targetSemester
                          .split(',')
                          .map((s) => s.trim())
                          .includes(String(sem));
                      return (
                        <button
                          key={sem}
                          type="button"
                          onClick={() => toggleTargetSem(sem)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                            active
                              ? 'bg-[#8048A8] text-white border-[#8048A8]'
                              : 'bg-white dark:bg-[#1A1A24] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#2A2A36]'
                          }`}
                        >
                          Sem {sem}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Prefilled Student Fields Card */}
              <div className="p-4 rounded-2xl border border-slate-200 dark:border-[#252534] bg-slate-50/70 dark:bg-[#13131B] space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-[#8048A8] dark:text-[#D1A7FF]" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                      Prefilled Student Fields
                    </h4>
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={prefilledLocked}
                      onChange={(e) => setPrefilledLocked(e.target.checked)}
                      className="w-3.5 h-3.5 accent-[#8048A8]"
                    />
                    <Lock className="w-3 h-3" />
                    <span>Lock read-only</span>
                  </label>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {FORM_PREFILL_OPTIONS.map((opt) => {
                    const checked = prefilledFields.includes(opt.key);
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => togglePrefill(opt.key)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                          checked
                            ? 'bg-[#8048A8] text-white border-[#8048A8]'
                            : 'bg-white dark:bg-[#1A1A24] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#2A2A36]'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" />}
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Questions List */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    Questions ({fields.length})
                  </h4>
                  <span className="text-[11px] text-slate-400">
                    Each question becomes a column in Whole Data &amp; summarized in Analysis
                  </span>
                </div>

                {fields.map((field, idx) => {
                  const meta = getFieldMeta(field.type);
                  return (
                    <div
                      key={field.id}
                      className="p-4 rounded-2xl border border-slate-200 dark:border-[#262634] bg-white dark:bg-[#15151E] space-y-2.5"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                        <input
                          type="text"
                          value={field.label}
                          onChange={(e) => updateField(field.id, { label: e.target.value })}
                          placeholder={`Question ${idx + 1} label *`}
                          className="sm:col-span-7 px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-slate-50 dark:bg-[#1A1A24] text-slate-900 dark:text-white"
                        />
                        <select
                          value={field.type}
                          onChange={(e) =>
                            updateField(field.id, { type: e.target.value as FormFieldType })
                          }
                          className="sm:col-span-5 px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-slate-50 dark:bg-[#1A1A24] text-slate-900 dark:text-white"
                        >
                          {FORM_FIELD_TYPE_META.map((t) => (
                            <option key={t.type} value={t.type}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={field.placeholder || ''}
                          onChange={(e) => updateField(field.id, { placeholder: e.target.value })}
                          placeholder="Placeholder (optional)"
                          className="px-3 py-1.5 text-[11px] rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-slate-50/70 dark:bg-[#12121A] text-slate-800 dark:text-slate-200"
                        />
                        <input
                          type="text"
                          value={field.helpText || ''}
                          onChange={(e) => updateField(field.id, { helpText: e.target.value })}
                          placeholder="Help text / note (optional)"
                          className="px-3 py-1.5 text-[11px] rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-slate-50/70 dark:bg-[#12121A] text-slate-800 dark:text-slate-200"
                        />
                      </div>

                      {/* Options Editor */}
                      {meta.needsOptions && (
                        <div className="space-y-1.5 pt-1 pl-2 border-l-2 border-[#8048A8]/40">
                          {(field.options || []).map((opt, oi) => (
                            <div key={oi} className="flex items-center gap-2">
                              <span className="text-[11px] text-slate-400 w-4 text-right">
                                {field.type === 'dropdown' ? `${oi + 1}.` : field.type === 'radio' ? '○' : '☐'}
                              </span>
                              <input
                                type="text"
                                value={opt}
                                onChange={(e) => updateOption(field.id, oi, e.target.value)}
                                placeholder={`Option ${oi + 1}`}
                                className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#2A2A36] bg-slate-50 dark:bg-[#1A1A24] text-slate-900 dark:text-white"
                              />
                              <button
                                type="button"
                                onClick={() => removeOption(field.id, oi)}
                                className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                                title="Remove option"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                          <button
                            type="button"
                            onClick={() => addOption(field.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-[#8048A8] dark:text-[#D1A7FF] hover:underline ml-6 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Add option</span>
                          </button>
                        </div>
                      )}

                      {/* Min / Max for Number / Rating */}
                      {meta.hasRange && (
                        <div className="flex items-center gap-3 flex-wrap pt-1">
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            <span>Min:</span>
                            <input
                              type="number"
                              value={field.min ?? ''}
                              onChange={(e) =>
                                updateField(field.id, {
                                  min: e.target.value === '' ? undefined : Number(e.target.value),
                                })
                              }
                              className="w-20 px-2 py-1 text-xs rounded-lg border border-slate-200 dark:border-[#2A2A36] bg-slate-50 dark:bg-[#1A1A24] text-slate-900 dark:text-white"
                            />
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            <span>Max:</span>
                            <input
                              type="number"
                              value={field.max ?? ''}
                              onChange={(e) =>
                                updateField(field.id, {
                                  max: e.target.value === '' ? undefined : Number(e.target.value),
                                })
                              }
                              className="w-20 px-2 py-1 text-xs rounded-lg border border-slate-200 dark:border-[#2A2A36] bg-slate-50 dark:bg-[#1A1A24] text-slate-900 dark:text-white"
                            />
                          </label>
                        </div>
                      )}

                      {/* Field Actions */}
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-[#20202C]">
                        <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={field.required}
                            onChange={(e) => updateField(field.id, { required: e.target.checked })}
                            className="w-3.5 h-3.5 accent-[#8048A8]"
                          />
                          <span>Required</span>
                        </label>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => moveField(idx, -1)}
                            disabled={idx === 0}
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-[#1E1E2A] disabled:opacity-30 cursor-pointer"
                            title="Move up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveField(idx, 1)}
                            disabled={idx === fields.length - 1}
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-[#1E1E2A] disabled:opacity-30 cursor-pointer"
                            title="Move down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => duplicateField(idx)}
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-[#1E1E2A] cursor-pointer"
                            title="Duplicate question"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeField(field.id)}
                            disabled={fields.length <= 1}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-30 cursor-pointer"
                            title="Delete question"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {/* Quick Add Field Bar */}
                <div className="p-3 rounded-2xl border border-dashed border-slate-300 dark:border-[#2C2C3A] bg-slate-50/50 dark:bg-[#111119] flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-bold text-slate-500 mr-1">Add question:</span>
                  {(['text', 'textarea', 'number', 'email', 'date', 'time', 'dropdown', 'radio', 'checkbox', 'rating', 'yes_no'] as FormFieldType[]).map(
                    (type) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setFields((prev) => [...prev, makeField(type)])}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#1A1A24] border border-slate-200 dark:border-[#2A2A36] hover:border-[#8048A8] text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                      >
                        + {getFieldMeta(type).label}
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>

            {/* Builder Footer */}
            <div className="flex items-center justify-between gap-2 flex-wrap pt-3 border-t border-slate-200/80 dark:border-[#222228] flex-shrink-0">
              {!editingId ? (
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyStudents}
                    onChange={(e) => setNotifyStudents(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#8048A8]"
                  />
                  <Bell className="w-3.5 h-3.5 text-[#8048A8] dark:text-[#D1A7FF]" />
                  <span>Notify students on publish</span>
                </label>
              ) : (
                <span className="text-[11px] text-slate-400">
                  Existing responses stay safe; new questions append new columns.
                </span>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setView('list')}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A36] text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{editingId ? 'Save Changes' : 'Create Form & Sheet'}</span>
                </button>
              </div>
            </div>
          </form>
        )}

        {/* VIEW 3: RESPONSES & ANALYSIS */}
        {view === 'responses' && (
          <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
            {isLoadingResponses ? (
              <div className="flex-1 flex items-center justify-center gap-2 text-xs text-slate-400">
                <RefreshCw className="w-4 h-4 animate-spin text-[#8048A8]" />
                <span>Reading responses from form Google Sheet...</span>
              </div>
            ) : !responsesData ? (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
                Could not load response data.
              </div>
            ) : (
              <>
                {/* KPI & Actions */}
                <div className="flex items-center justify-between gap-2 flex-wrap flex-shrink-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-3 py-1.5 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/40 text-xs font-bold text-[#8048A8] dark:text-[#D1A7FF]">
                      {responsesData.totalResponses} Total Response{responsesData.totalResponses === 1 ? '' : 's'}
                    </span>
                    <span className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-[#171722] border border-slate-200 dark:border-[#262634] text-xs font-bold text-slate-700 dark:text-slate-200">
                      {responsesData.uniqueStudents} Unique Student{responsesData.uniqueStudents === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <div className="inline-flex rounded-xl border border-slate-200 dark:border-[#262634] p-0.5 bg-slate-50 dark:bg-[#14141D]">
                      <button
                        type="button"
                        onClick={() => setResponsesTab('analysis')}
                        className={`px-3 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                          responsesTab === 'analysis'
                            ? 'bg-white dark:bg-[#222230] text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-500'
                        }`}
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        <span>Analysis</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setResponsesTab('data')}
                        className={`px-3 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                          responsesTab === 'data'
                            ? 'bg-white dark:bg-[#222230] text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-500'
                        }`}
                      >
                        <Table2 className="w-3.5 h-3.5" />
                        <span>Whole Data</span>
                      </button>
                    </div>
                    {responsesForm && (
                      <button
                        type="button"
                        onClick={() => void handleCopyShareLink(responsesForm)}
                        className={`px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                          copiedLinkFormId === responsesForm.id
                            ? 'border-emerald-400 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                            : 'border-purple-300 dark:border-purple-800/50 bg-purple-50 dark:bg-purple-950/30 text-[#8048A8] dark:text-[#D1A7FF] hover:bg-purple-100 dark:hover:bg-purple-900/40'
                        }`}
                        title="Copy direct shareable link"
                      >
                        {copiedLinkFormId === responsesForm.id ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedLinkFormId === responsesForm.id ? 'Copied!' : 'Copy Link'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={exportCsv}
                      disabled={responsesData.rows.length === 0}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#262634] text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>CSV</span>
                    </button>
                    {responsesData.sheetUrl && (
                      <a
                        href={responsesData.sheetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>Open Sheet</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>

                {responsesTab === 'analysis' ? (
                  <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 pr-1">
                    {responsesData.analysis.map((item) => (
                      <div
                        key={item.fieldId}
                        className="p-4 rounded-2xl border border-slate-200 dark:border-[#242432] bg-slate-50/70 dark:bg-[#13131B] space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                            {item.label}
                          </h4>
                          <span className="text-[11px] font-semibold text-slate-500">
                            {item.answeredCount} answered ({item.fillRate}%)
                          </span>
                        </div>

                        {item.numericStats && (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {[
                              ['Average', item.numericStats.avg],
                              ['Minimum', item.numericStats.min],
                              ['Maximum', item.numericStats.max],
                              ['Sum', item.numericStats.sum],
                            ].map(([label, val]) => (
                              <div
                                key={String(label)}
                                className="p-2.5 rounded-xl bg-white dark:bg-[#1A1A26] border border-slate-200 dark:border-[#262634]"
                              >
                                <div className="text-[10px] font-semibold text-slate-400">{label}</div>
                                <div className="text-base font-extrabold text-slate-900 dark:text-white">
                                  {val}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {item.optionCounts && item.optionCounts.length > 0 && (
                          <div className="space-y-2">
                            {item.optionCounts.map((oc) => (
                              <div key={oc.option} className="space-y-1">
                                <div className="flex items-center justify-between text-xs font-semibold">
                                  <span className="text-slate-700 dark:text-slate-200 truncate pr-2">
                                    {oc.option}
                                  </span>
                                  <span className="text-slate-500 flex-shrink-0">
                                    {oc.count} ({oc.percentage}%)
                                  </span>
                                </div>
                                <div className="h-2 rounded-full bg-slate-200 dark:bg-[#232330] overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-gradient-to-r from-[#8048A8] to-[#F59E51]"
                                    style={{ width: `${Math.min(100, oc.percentage)}%` }}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
                    <div className="relative max-w-xs flex-shrink-0">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={responseSearch}
                        onChange={(e) => setResponseSearch(e.target.value)}
                        placeholder="Search responses..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-[#262634] bg-slate-50 dark:bg-[#15151E] text-slate-900 dark:text-white"
                      />
                    </div>
                    <div className="flex-1 min-h-0 overflow-auto rounded-2xl border border-slate-200 dark:border-[#242432]">
                      <table className="w-full text-xs border-collapse">
                        <thead className="sticky top-0 bg-purple-50 dark:bg-[#1B1829] text-slate-800 dark:text-purple-200">
                          <tr>
                            {responsesData.headers.map((h, i) => (
                              <th
                                key={i}
                                className="text-left font-bold px-3 py-2.5 border-b border-slate-200 dark:border-[#2A2A3A] whitespace-nowrap"
                              >
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {filteredResponseRows.length === 0 ? (
                            <tr>
                              <td
                                colSpan={Math.max(1, responsesData.headers.length)}
                                className="px-4 py-10 text-center text-slate-400"
                              >
                                No responses yet.
                              </td>
                            </tr>
                          ) : (
                            filteredResponseRows.map((row, ri) => (
                              <tr
                                key={ri}
                                className="border-b border-slate-100 dark:border-[#1E1E2A] hover:bg-slate-50 dark:hover:bg-[#161620]"
                              >
                                {responsesData.headers.map((_, ci) => (
                                  <td
                                    key={ci}
                                    className="px-3 py-2 text-slate-700 dark:text-slate-200 whitespace-nowrap max-w-[260px] truncate"
                                    title={row[ci] || ''}
                                  >
                                    {row[ci] || ''}
                                  </td>
                                ))}
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
