import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  Lock,
  RefreshCw,
  Search,
  Send,
  Star,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { ThemeToggle } from '../../components/common/ThemeToggle';
import { NotificationBell } from '../../components/common/NotificationBell';
import { Button } from '../../components/ui/Button';
import { LoadingState } from '../../components/common/LoadingState';
import { consumePostLoginRedirect, ROUTES } from '../../utils/constants';
import { activityService } from '../../services/activityService';
import { formsService } from '../../services/formsService';
import {
  FormField,
  FormPrefillKey,
  FORM_PREFILL_OPTIONS,
  PortalForm,
} from '../../types/forms';

type FormFilter = 'ALL' | 'PENDING' | 'SUBMITTED' | 'CLOSED';

const getDeadlineMeta = (deadline?: string): { expired: boolean; label: string; tone: 'rose' | 'amber' | 'emerald' | 'slate' } | null => {
  if (!deadline || !deadline.trim()) return null;
  const raw = deadline.trim();
  const targetMs = new Date(raw.length === 10 ? `${raw}T23:59:59+05:30` : raw).getTime();
  if (isNaN(targetMs)) {
    return { expired: false, label: `Due: ${raw}`, tone: 'slate' };
  }
  const diffMs = targetMs - Date.now();
  const formatted = new Date(targetMs).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(raw.length > 10 ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
  if (diffMs < 0) return { expired: true, label: `Closed ${formatted}`, tone: 'slate' };
  const diffHours = diffMs / (1000 * 60 * 60);
  if (diffHours <= 24) return { expired: false, label: `Due soon · ${formatted}`, tone: 'rose' };
  const diffDays = Math.ceil(diffHours / 24);
  if (diffDays <= 3) return { expired: false, label: `${diffDays}d left · ${formatted}`, tone: 'amber' };
  return { expired: false, label: `${diffDays}d left · ${formatted}`, tone: 'emerald' };
};

const getPrefillLabel = (key: FormPrefillKey): string =>
  FORM_PREFILL_OPTIONS.find((p) => p.key === key)?.label || key.toUpperCase();

const isFormClosedCheck = (form: PortalForm): boolean => {
  if (form.status !== 'OPEN') return true;
  const dl = getDeadlineMeta(form.deadline);
  return Boolean(dl?.expired);
};

const buildFormPrefillValues = (
  user: { name?: string; college_email?: string; google_email?: string; usn?: string; current_semester?: number; phone?: string } | null,
  form?: PortalForm,
  asResubmit = false
): Record<string, string> => {
  const base: Record<string, string> = {
    name: user?.name || '',
    email: user?.college_email || user?.google_email || '',
    usn: user?.usn || '',
    semester: user?.current_semester ? `Semester ${user.current_semester}` : '',
    phone: user?.phone || '',
  };
  if (asResubmit && form && !form.prefilledLocked && form.previousPrefilled) {
    Object.assign(base, form.previousPrefilled);
  }
  return base;
};

const buildFormInitialAnswers = (
  form: PortalForm,
  asResubmit = false
): Record<string, string | string[]> => {
  const out: Record<string, string | string[]> = {};
  form.fields.forEach((f) => {
    if (asResubmit && form.previousAnswers && form.previousAnswers[f.id] !== undefined) {
      out[f.id] = form.previousAnswers[f.id];
    } else {
      out[f.id] = f.type === 'checkbox' ? [] : '';
    }
  });
  return out;
};

export const FormsPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const deepLinkFormId = (searchParams.get('form') || '').trim();
  const deepLinkHandledRef = useRef<string | null>(null);
  const deepLinkRefreshedRef = useRef<string | null>(null);
  const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);

  const isStandalone = Boolean(deepLinkFormId);
  const semester = user?.current_semester || 3;

  // Check cached single form synchronously so deep links render the form on frame 1
  const initialCachedDeepLink = useMemo(() => {
    if (!deepLinkFormId) return null;
    const one = formsService.getCachedSingleForm(deepLinkFormId);
    if (one) return one;
    const all = formsService.getCachedStudentForms(semester);
    return all?.find((f) => f.id === deepLinkFormId) || null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const initialCanAutoOpen =
    Boolean(initialCachedDeepLink) &&
    !isFormClosedCheck(initialCachedDeepLink!) &&
    (!initialCachedDeepLink!.alreadySubmitted ||
      Boolean(initialCachedDeepLink!.allowResubmit) ||
      initialCachedDeepLink!.allowMultiple);

  const initialAutoResubmit =
    initialCanAutoOpen &&
    Boolean(initialCachedDeepLink?.alreadySubmitted) &&
    Boolean(initialCachedDeepLink?.allowResubmit);

  const [forms, setForms] = useState<PortalForm[]>(() => {
    if (deepLinkFormId && initialCachedDeepLink) return [initialCachedDeepLink];
    return formsService.getCachedStudentForms(semester) || [];
  });
  const [isLoading, setIsLoading] = useState<boolean>(() => {
    if (deepLinkFormId) return !initialCachedDeepLink;
    return !formsService.hasCachedStudentForms(semester);
  });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<FormFilter>('ALL');

  // Active form filling state (initialized synchronously if deep-link form is cached)
  const [activeForm, setActiveForm] = useState<PortalForm | null>(() =>
    initialCanAutoOpen ? initialCachedDeepLink : null
  );
  const [isResubmitting, setIsResubmitting] = useState<boolean>(initialAutoResubmit);
  const [isOpeningResubmit, setIsOpeningResubmit] = useState<boolean>(false);
  const [prefilledValues, setPrefilledValues] = useState<Record<string, string>>(() =>
    initialCanAutoOpen && initialCachedDeepLink
      ? buildFormPrefillValues(user, initialCachedDeepLink, initialAutoResubmit)
      : {}
  );
  const [answers, setAnswers] = useState<Record<string, string | string[]>>(() =>
    initialCanAutoOpen && initialCachedDeepLink
      ? buildFormInitialAnswers(initialCachedDeepLink, initialAutoResubmit)
      : {}
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedSuccess, setSubmittedSuccess] = useState<{
    formTitle: string;
    submittedAt?: string;
    allowMultiple: boolean;
    allowResubmit: boolean;
    updated: boolean;
  } | null>(null);

  if (initialCanAutoOpen && initialCachedDeepLink && !deepLinkHandledRef.current) {
    deepLinkHandledRef.current = initialCachedDeepLink.id;
  }

  const applyDeepLinkTarget = (list: PortalForm[], targetId: string) => {
    const target = list.find((f) => f.id === targetId);
    if (!target) {
      deepLinkHandledRef.current = targetId;
      setDeepLinkNotice('The requested form is unavailable, hidden, or not assigned to your semester.');
      return;
    }
    deepLinkHandledRef.current = targetId;
    if (isFormClosedCheck(target)) {
      setDeepLinkNotice(`"${target.title}" is currently closed and no longer accepting responses.`);
      return;
    }
    if (target.alreadySubmitted && target.allowResubmit) {
      setPrefilledValues(buildFormPrefillValues(user, target, true));
      setAnswers(buildFormInitialAnswers(target, true));
      setIsResubmitting(true);
      setDeepLinkNotice(null);
      setActiveForm(target);
      activityService.trackItemOpen('Forms', `Resubmitting form: ${target.title}`);
      return;
    }
    if (target.alreadySubmitted && !target.allowMultiple) {
      setDeepLinkNotice(`You have already submitted "${target.title}".`);
      return;
    }
    setPrefilledValues(buildFormPrefillValues(user, target, false));
    setAnswers(buildFormInitialAnswers(target, false));
    setIsResubmitting(false);
    setDeepLinkNotice(null);
    setActiveForm(target);
    activityService.trackItemOpen('Forms', `Opened form: ${target.title}`);
  };

  const loadForms = async (forceRefresh = false, onlyFormId?: string) => {
    const targetId = (onlyFormId ?? '').trim() || undefined;
    if (!forceRefresh) {
      if (targetId) {
        const cachedOne = formsService.getCachedSingleForm(targetId);
        if (cachedOne) {
          setForms([cachedOne]);
          if (deepLinkHandledRef.current !== targetId) {
            applyDeepLinkTarget([cachedOne], targetId);
          }
          setIsLoading(false);
          return;
        }
      } else {
        const cached = formsService.getCachedStudentForms(semester);
        if (cached) {
          setForms(cached);
          setIsLoading(false);
          return;
        }
      }
    }
    if (forceRefresh) setIsRefreshing(true);
    else if (forms.length === 0) setIsLoading(true);
    setLoadError(null);

    try {
      const res = await formsService.fetchStudentForms(semester, forceRefresh, targetId);
      if (res.success && res.data) {
        setForms(res.data);
        if (targetId && deepLinkHandledRef.current !== targetId) {
          applyDeepLinkTarget(res.data, targetId);
        }
      } else {
        setLoadError(res.error || 'Could not load available forms right now.');
      }
    } catch {
      setLoadError('Could not load available forms right now.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (deepLinkFormId) {
      void loadForms(false, deepLinkFormId);
    } else {
      void loadForms(false);
    }
  }, [semester, deepLinkFormId]);

  useEffect(() => {
    if (searchQuery.trim()) {
      activityService.trackSearch('Forms', searchQuery);
    }
  }, [searchQuery]);

  const buildInitialPrefill = (): Record<string, string> => ({
    name: user?.name || '',
    email: user?.college_email || user?.google_email || '',
    usn: user?.usn || '',
    semester: user?.current_semester ? `Semester ${user.current_semester}` : '',
    phone: user?.phone || '',
  });

  const openForm = (form: PortalForm, syncUrl = true, asResubmit = false) => {
    const initialAnswers: Record<string, string | string[]> = {};
    form.fields.forEach((f) => {
      if (asResubmit && form.previousAnswers && form.previousAnswers[f.id] !== undefined) {
        initialAnswers[f.id] = form.previousAnswers[f.id];
      } else {
        initialAnswers[f.id] = f.type === 'checkbox' ? [] : '';
      }
    });
    const basePrefill = buildInitialPrefill();
    if (asResubmit && !form.prefilledLocked && form.previousPrefilled) {
      Object.assign(basePrefill, form.previousPrefilled);
    }
    setPrefilledValues(basePrefill);
    setAnswers(initialAnswers);
    setIsResubmitting(asResubmit);
    setValidationError(null);
    setSubmittedSuccess(null);
    setDeepLinkNotice(null);
    setActiveForm(form);
    if (syncUrl && searchParams.get('form') !== form.id) {
      const next = new URLSearchParams(searchParams);
      next.set('form', form.id);
      setSearchParams(next, { replace: true });
    }
    activityService.trackItemOpen('Forms', `${asResubmit ? 'Resubmitting' : 'Opened'} form: ${form.title}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenResubmit = async (form: PortalForm) => {
    if (form.previousAnswers) {
      openForm(form, true, true);
      return;
    }
    setIsOpeningResubmit(true);
    try {
      const res = await formsService.fetchStudentForms(semester, true, form.id);
      const fresh = res.success && res.data?.[0] ? res.data[0] : form;
      openForm(fresh, true, true);
    } finally {
      setIsOpeningResubmit(false);
    }
  };

  const closeActiveForm = () => {
    setActiveForm(null);
    setIsResubmitting(false);
    setValidationError(null);
    setSubmittedSuccess(null);
    setDeepLinkNotice(null);
    if (searchParams.get('form')) {
      deepLinkHandledRef.current = searchParams.get('form');
      const next = new URLSearchParams(searchParams);
      next.delete('form');
      setSearchParams(next, { replace: true });
    }
  };

  // Handle shareable deep links: /forms?form=<id>
  useEffect(() => {
    if (!deepLinkFormId) {
      deepLinkHandledRef.current = null;
      deepLinkRefreshedRef.current = null;
      return;
    }
    consumePostLoginRedirect();
    if (isLoading || isRefreshing || loadError) return;
    if (deepLinkHandledRef.current === deepLinkFormId) return;

    const target = forms.find((f) => f.id === deepLinkFormId);
    if (!target) {
      // Refresh single form once if not cached yet
      if (
        deepLinkRefreshedRef.current !== deepLinkFormId &&
        !formsService.getCachedSingleForm(deepLinkFormId)
      ) {
        deepLinkRefreshedRef.current = deepLinkFormId;
        void loadForms(true, deepLinkFormId);
        return;
      }
      deepLinkHandledRef.current = deepLinkFormId;
      setDeepLinkNotice('The requested form is unavailable, hidden, or not assigned to your semester.');
      return;
    }

    deepLinkHandledRef.current = deepLinkFormId;
    const closed = isFormClosed(target);
    if (closed) {
      setDeepLinkNotice(`"${target.title}" is currently closed and no longer accepting responses.`);
      return;
    }
    if (target.alreadySubmitted && target.allowResubmit) {
      openForm(target, false, true);
      return;
    }
    if (target.alreadySubmitted && !target.allowMultiple) {
      setDeepLinkNotice(`You have already submitted "${target.title}".`);
      return;
    }
    openForm(target, false, false);
  }, [deepLinkFormId, forms, isLoading, isRefreshing, loadError]);

  const isResolvingDeepLink =
    Boolean(deepLinkFormId) &&
    !activeForm &&
    !loadError &&
    deepLinkHandledRef.current !== deepLinkFormId;

  const isFormClosed = isFormClosedCheck;

  const counts = useMemo(() => {
    let pending = 0;
    let submitted = 0;
    let closed = 0;
    for (const f of forms) {
      const fClosed = isFormClosed(f);
      if (f.alreadySubmitted) submitted++;
      if (fClosed) closed++;
      else if (!f.alreadySubmitted || f.allowMultiple) pending++;
    }
    return { ALL: forms.length, PENDING: pending, SUBMITTED: submitted, CLOSED: closed };
  }, [forms]);

  const filteredForms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return forms.filter((f) => {
      const fClosed = isFormClosed(f);
      if (filter === 'PENDING' && (fClosed || (f.alreadySubmitted && !f.allowMultiple))) return false;
      if (filter === 'SUBMITTED' && !f.alreadySubmitted) return false;
      if (filter === 'CLOSED' && !fClosed) return false;
      if (q) {
        return (
          f.title.toLowerCase().includes(q) ||
          (f.description || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [forms, filter, searchQuery]);

  const updateAnswer = (fieldId: string, value: string | string[]) => {
    setAnswers((prev) => ({ ...prev, [fieldId]: value }));
    if (validationError) setValidationError(null);
  };

  const toggleCheckboxOption = (fieldId: string, option: string) => {
    setAnswers((prev) => {
      const current = Array.isArray(prev[fieldId]) ? (prev[fieldId] as string[]) : [];
      const exists = current.includes(option);
      return {
        ...prev,
        [fieldId]: exists ? current.filter((o) => o !== option) : [...current, option],
      };
    });
    if (validationError) setValidationError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeForm) return;
    setValidationError(null);

    // Client-side validation
    for (const f of activeForm.fields) {
      const val = answers[f.id];
      const strVal = Array.isArray(val) ? val.join(', ').trim() : String(val || '').trim();
      if (f.required && !strVal) {
        setValidationError(`Please answer the required question: "${f.label}"`);
        return;
      }
      if (strVal && f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(strVal)) {
        setValidationError(`Please enter a valid email address for "${f.label}"`);
        return;
      }
      if (strVal && f.type === 'url' && !/^https?:\/\/\S+$/i.test(strVal)) {
        setValidationError(`Please enter a valid URL starting with http:// or https:// for "${f.label}"`);
        return;
      }
      if (strVal && f.type === 'number') {
        const n = Number(strVal);
        if (isNaN(n)) {
          setValidationError(`Please enter a valid number for "${f.label}"`);
          return;
        }
        if (typeof f.min === 'number' && n < f.min) {
          setValidationError(`"${f.label}" must be at least ${f.min}.`);
          return;
        }
        if (typeof f.max === 'number' && n > f.max) {
          setValidationError(`"${f.label}" must be at most ${f.max}.`);
          return;
        }
      }
    }

    setIsSubmitting(true);
    try {
      const res = await formsService.submitFormResponse(
        activeForm.id,
        answers,
        activeForm.prefilledLocked ? undefined : prefilledValues,
        isResubmitting
      );
      if (res.success) {
        const snapshotAnswers = { ...answers };
        activityService.trackItemOpen(
          'Forms',
          `${res.updated ? 'Resubmitted' : 'Submitted'} form: ${activeForm.title}`
        );
        setSubmittedSuccess({
          formTitle: activeForm.title,
          submittedAt: res.submittedAt,
          allowMultiple: activeForm.allowMultiple,
          allowResubmit: Boolean(activeForm.allowResubmit),
          updated: Boolean(res.updated),
        });
        setActiveForm((prev) =>
          prev
            ? {
                ...prev,
                alreadySubmitted: true,
                lastSubmittedAt: res.submittedAt || new Date().toISOString(),
                previousAnswers: snapshotAnswers,
                previousPrefilled: prev.prefilledLocked ? undefined : { ...prefilledValues },
              }
            : prev
        );
        setForms((prev) =>
          prev.map((f) =>
            f.id === activeForm.id
              ? {
                  ...f,
                  alreadySubmitted: true,
                  lastSubmittedAt: res.submittedAt || new Date().toISOString(),
                  previousAnswers: snapshotAnswers,
                  previousPrefilled: f.prefilledLocked ? undefined : { ...prefilledValues },
                }
              : f
          )
        );
      } else {
        setValidationError(res.error || 'Could not submit form. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderFieldInput = (field: FormField) => {
    const val = answers[field.id];
    const strVal = typeof val === 'string' ? val : '';
    const arrVal = Array.isArray(val) ? val : [];
    const baseInputClass =
      'w-full px-3.5 py-2.5 text-sm rounded-xl bg-slate-50 dark:bg-[#171824] border border-slate-200 dark:border-[#282A3A] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#8048A8]/40 focus:border-[#8048A8] transition-all';

    switch (field.type) {
      case 'textarea':
        return (
          <textarea
            rows={3}
            required={field.required}
            value={strVal}
            onChange={(e) => updateAnswer(field.id, e.target.value)}
            placeholder={field.placeholder || 'Type your answer...'}
            className={`${baseInputClass} resize-y`}
          />
        );
      case 'number':
        return (
          <input
            type="number"
            required={field.required}
            min={field.min}
            max={field.max}
            step="any"
            value={strVal}
            onChange={(e) => updateAnswer(field.id, e.target.value)}
            placeholder={field.placeholder || 'Enter a number'}
            className={baseInputClass}
          />
        );
      case 'email':
        return (
          <input
            type="email"
            required={field.required}
            value={strVal}
            onChange={(e) => updateAnswer(field.id, e.target.value)}
            placeholder={field.placeholder || 'name@example.com'}
            className={baseInputClass}
          />
        );
      case 'phone':
        return (
          <input
            type="tel"
            required={field.required}
            value={strVal}
            onChange={(e) => updateAnswer(field.id, e.target.value)}
            placeholder={field.placeholder || 'Enter phone number'}
            className={baseInputClass}
          />
        );
      case 'url':
        return (
          <input
            type="url"
            required={field.required}
            value={strVal}
            onChange={(e) => updateAnswer(field.id, e.target.value)}
            placeholder={field.placeholder || 'https://...'}
            className={baseInputClass}
          />
        );
      case 'date':
        return (
          <input
            type="date"
            required={field.required}
            value={strVal}
            onChange={(e) => updateAnswer(field.id, e.target.value)}
            className={`${baseInputClass} sm:max-w-[260px]`}
          />
        );
      case 'time':
        return (
          <input
            type="time"
            required={field.required}
            value={strVal}
            onChange={(e) => updateAnswer(field.id, e.target.value)}
            className={`${baseInputClass} sm:max-w-[220px]`}
          />
        );
      case 'dropdown':
        return (
          <select
            required={field.required}
            value={strVal}
            onChange={(e) => updateAnswer(field.id, e.target.value)}
            className={baseInputClass}
          >
            <option value="">{field.placeholder || 'Select an option...'}</option>
            {(field.options || []).map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        );
      case 'radio':
        return (
          <div className="space-y-2">
            {(field.options || []).map((opt) => {
              const selected = strVal === opt;
              return (
                <label
                  key={opt}
                  className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                    selected
                      ? 'bg-[#8048A8]/10 border-[#8048A8] text-slate-900 dark:text-white'
                      : 'bg-slate-50/70 dark:bg-[#171824] border-slate-200 dark:border-[#282A3A] text-slate-700 dark:text-slate-200 hover:border-[#8048A8]/40'
                  }`}
                >
                  <input
                    type="radio"
                    name={`field-${field.id}`}
                    checked={selected}
                    onChange={() => updateAnswer(field.id, opt)}
                    className="w-4 h-4 accent-[#8048A8]"
                  />
                  <span className="text-sm font-medium">{opt}</span>
                </label>
              );
            })}
          </div>
        );
      case 'checkbox':
        return (
          <div className="space-y-2">
            {(field.options || []).map((opt) => {
              const checked = arrVal.includes(opt);
              return (
                <label
                  key={opt}
                  className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                    checked
                      ? 'bg-[#8048A8]/10 border-[#8048A8] text-slate-900 dark:text-white'
                      : 'bg-slate-50/70 dark:bg-[#171824] border-slate-200 dark:border-[#282A3A] text-slate-700 dark:text-slate-200 hover:border-[#8048A8]/40'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCheckboxOption(field.id, opt)}
                    className="w-4 h-4 rounded accent-[#8048A8]"
                  />
                  <span className="text-sm font-medium">{opt}</span>
                </label>
              );
            })}
          </div>
        );
      case 'yes_no':
        return (
          <div className="flex items-center gap-2.5">
            {['Yes', 'No'].map((opt) => {
              const selected = strVal === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => updateAnswer(field.id, opt)}
                  className={`flex-1 sm:flex-none sm:min-w-[120px] py-2.5 px-5 rounded-xl border text-sm font-bold transition-all cursor-pointer ${
                    selected
                      ? opt === 'Yes'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                        : 'bg-rose-600 text-white border-rose-600 shadow-sm'
                      : 'bg-slate-50 dark:bg-[#171824] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-[#282A3A] hover:border-[#8048A8]/50'
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        );
      case 'rating': {
        const min = typeof field.min === 'number' ? field.min : 1;
        const max = typeof field.max === 'number' ? field.max : 5;
        const values: number[] = [];
        for (let i = min; i <= Math.min(max, min + 10); i++) values.push(i);
        return (
          <div className="flex items-center gap-2 flex-wrap">
            {values.map((n) => {
              const selected = strVal === String(n);
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => updateAnswer(field.id, String(n))}
                  className={`w-11 h-11 rounded-xl border text-sm font-bold flex items-center justify-center gap-0.5 transition-all cursor-pointer ${
                    selected
                      ? 'bg-[#8048A8] text-white border-[#8048A8] shadow-sm scale-105'
                      : 'bg-slate-50 dark:bg-[#171824] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-[#282A3A] hover:border-[#8048A8]/50'
                  }`}
                >
                  <span>{n}</span>
                  {max <= 5 && <Star className={`w-3 h-3 ${selected ? 'fill-[#F8D299] text-[#F8D299]' : 'text-amber-400'}`} />}
                </button>
              );
            })}
          </div>
        );
      }
      case 'text':
      default:
        return (
          <input
            type="text"
            required={field.required}
            value={strVal}
            onChange={(e) => updateAnswer(field.id, e.target.value)}
            placeholder={field.placeholder || 'Your answer'}
            className={baseInputClass}
          />
        );
    }
  };

  // Minimal headerless loader when opening a standalone form link before the form arrives
  if (isStandalone && !activeForm && !deepLinkNotice && !loadError && (isLoading || isResolvingDeepLink)) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-transparent">
        <LoadingState message="Opening your form..." />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-transparent text-slate-900 dark:text-slate-100 flex flex-col justify-between transition-colors duration-200">
      {/* Top Sticky Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#000000]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#222228] px-3 sm:px-6 transition-colors duration-200">
        <div className="max-w-6xl mx-auto h-14 sm:h-[60px] flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-1.5 sm:gap-3 flex-shrink-0 min-w-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => (activeForm && !isStandalone ? closeActiveForm() : navigate(ROUTES.DASHBOARD))}
              leftIcon={<ArrowLeft className="w-4 h-4" />}
              className="inline-flex px-2 sm:px-3 text-xs flex-shrink-0 min-h-[36px]"
            >
              <span className="hidden sm:inline">{activeForm && !isStandalone ? 'All Forms' : 'Dashboard'}</span>
            </Button>
            <div className="hidden sm:block h-4 w-px bg-slate-200 dark:bg-zinc-800 flex-shrink-0" />

            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-slate-900 dark:bg-[#16161B] border border-slate-700/50 dark:border-[#8048A8]/40 flex items-center justify-center text-[#F8D299] shadow-sm flex-shrink-0">
                <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#F8D299]" />
              </div>
              <h1 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-tight truncate">
                {activeForm ? activeForm.title : isStandalone ? 'Form' : 'Forms'}
              </h1>
            </div>
          </div>

          {!activeForm && !isStandalone && (
            <div className="relative flex-1 min-w-0 max-w-xs sm:max-w-md mx-1 sm:mx-3">
              <div className="relative flex items-center min-w-0">
                <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400 dark:text-zinc-400 absolute left-3 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search forms..."
                  className="w-full min-w-0 pl-8 sm:pl-9 pr-8 py-1.5 sm:py-2 text-xs sm:text-sm rounded-full bg-slate-50 dark:bg-[#151621] border border-slate-200 dark:border-[#282A3A] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#8048A8]/40 focus:border-[#8048A8] transition-all shadow-sm"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 p-0.5 rounded-full hover:bg-slate-200 dark:hover:bg-zinc-800 text-slate-400 cursor-pointer"
                    title="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
            {!activeForm && !isStandalone && (
              <button
                type="button"
                onClick={() => void loadForms(true)}
                disabled={isRefreshing}
                className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl border border-slate-200 dark:border-[#282A3A] hover:bg-slate-100 dark:hover:bg-[#1E202E] text-slate-700 dark:text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                title="Refresh forms"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#8048A8]' : ''}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            )}
            {!isStandalone && <NotificationBell />}
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-5xl mx-auto w-full px-3 sm:px-6 py-4 sm:py-6 pb-24 sm:pb-10 flex-1 space-y-4 sm:space-y-5">
        {!isStandalone && deepLinkNotice && !activeForm && (
          <div
            role="status"
            className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 text-amber-800 dark:text-amber-200 text-xs sm:text-sm font-semibold flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{deepLinkNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setDeepLinkNotice(null);
                if (searchParams.get('form')) {
                  const next = new URLSearchParams(searchParams);
                  next.delete('form');
                  setSearchParams(next, { replace: true });
                }
              }}
              className="p-1 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/40 cursor-pointer flex-shrink-0"
              aria-label="Dismiss notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {isStandalone && !activeForm && deepLinkNotice ? (
          <div className="max-w-lg mx-auto mt-10 rounded-2xl border border-amber-200 dark:border-amber-800/50 bg-white dark:bg-[#151621] p-6 sm:p-8 text-center shadow-card dark:shadow-card-dark space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/40 text-amber-600 dark:text-amber-300 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <p className="text-sm font-bold text-slate-900 dark:text-white leading-relaxed">
              {deepLinkNotice}
            </p>
            <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
              <Button variant="primary" size="sm" onClick={() => navigate(ROUTES.DASHBOARD)}>
                Go to Dashboard
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setDeepLinkNotice(null);
                  setSearchParams({}, { replace: true });
                }}
              >
                View All Forms
              </Button>
            </div>
          </div>
        ) : activeForm ? (
          submittedSuccess ? (
            <div className="max-w-xl mx-auto rounded-2xl border border-emerald-200 dark:border-emerald-800/50 bg-white dark:bg-[#151621] p-6 sm:p-8 text-center shadow-card dark:shadow-card-dark space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                  {submittedSuccess.updated ? 'Response Updated' : 'Response Submitted'}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {submittedSuccess.updated
                    ? <>Your updated response for <strong>{submittedSuccess.formTitle}</strong> has been saved.</>
                    : <>Your response for <strong>{submittedSuccess.formTitle}</strong> has been recorded successfully.</>}
                </p>
              </div>
              <div className="flex items-center justify-center gap-2.5 flex-wrap pt-2">
                {submittedSuccess.allowResubmit && (
                  <Button variant="secondary" size="sm" onClick={() => openForm(activeForm, false, true)}>
                    Edit &amp; Resubmit
                  </Button>
                )}
                {submittedSuccess.allowMultiple && (
                  <Button variant="secondary" size="sm" onClick={() => openForm(activeForm, false, false)}>
                    Submit Another Response
                  </Button>
                )}
                <Button variant="primary" size="sm" onClick={() => (isStandalone ? navigate(ROUTES.DASHBOARD) : closeActiveForm())}>
                  {isStandalone ? 'Go to Dashboard' : 'Back to All Forms'}
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="max-w-2xl mx-auto space-y-4">
              {isResubmitting && (
                <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/40 text-[#6e3796] dark:text-[#D1A7FF] text-xs font-semibold flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>You have already submitted this form. Submitting again will update your previous response.</span>
                </div>
              )}
              {/* Form Header Card */}
              <div className="rounded-2xl border border-slate-200 dark:border-[#282A3A] bg-white dark:bg-[#151621] overflow-hidden shadow-card dark:shadow-card-dark">
                <div className="h-2 bg-gradient-to-r from-[#8048A8] via-[#9B5CC4] to-[#F59E51]" />
                <div className="p-5 sm:p-6 space-y-2.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-50 dark:bg-purple-950/50 text-[#8048A8] dark:text-[#D1A7FF] border border-purple-200/80 dark:border-purple-800/40">
                      {activeForm.targetSemester === 'ALL'
                        ? 'All Semesters'
                        : `Sem ${activeForm.targetSemester}`}
                    </span>
                    {activeForm.deadline && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        <Calendar className="w-3.5 h-3.5" />
                        {getDeadlineMeta(activeForm.deadline)?.label || activeForm.deadline}
                      </span>
                    )}
                  </div>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white leading-snug">
                    {activeForm.title}
                  </h2>
                  {activeForm.description && (
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                      {activeForm.description}
                    </p>
                  )}
                  <p className="text-xs text-rose-600 dark:text-rose-400 font-medium pt-1">
                    * Indicates required question
                  </p>
                </div>
              </div>

              {/* Prefilled Student Details Card */}
              {activeForm.prefilledFields.length > 0 && (
                <div className="rounded-2xl border border-slate-200 dark:border-[#282A3A] bg-white dark:bg-[#151621] p-4 sm:p-5 space-y-3 shadow-card dark:shadow-card-dark">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <UserCheck className="w-4 h-4 text-[#8048A8] dark:text-[#D1A7FF]" />
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        Your Details (Auto-filled)
                      </h3>
                    </div>
                    {activeForm.prefilledLocked && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                        <Lock className="w-3 h-3" />
                        Locked
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {activeForm.prefilledFields.map((key) => {
                      const isLocked = activeForm.prefilledLocked || key === 'usn';
                      return (
                        <div key={key} className="space-y-1">
                          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                            {getPrefillLabel(key)}
                          </label>
                          <input
                            type={key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'}
                            readOnly={isLocked}
                            value={prefilledValues[key] || ''}
                            onChange={(e) =>
                              !isLocked &&
                              setPrefilledValues((prev) => ({ ...prev, [key]: e.target.value }))
                            }
                            className={`w-full px-3 py-2 text-sm rounded-xl border ${
                              isLocked
                                ? 'bg-slate-100/90 dark:bg-[#10111A] border-slate-200 dark:border-[#232534] text-slate-600 dark:text-slate-300 cursor-default'
                                : 'bg-slate-50 dark:bg-[#171824] border-slate-200 dark:border-[#282A3A] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#8048A8]/40'
                            }`}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Question Cards */}
              {activeForm.fields.map((field, idx) => (
                <div
                  key={field.id}
                  className="rounded-2xl border border-slate-200 dark:border-[#282A3A] bg-white dark:bg-[#151621] p-4 sm:p-5 space-y-2.5 shadow-card dark:shadow-card-dark"
                >
                  <div className="space-y-0.5">
                    <label className="block text-sm font-bold text-slate-900 dark:text-white leading-snug">
                      <span className="text-slate-400 dark:text-slate-500 font-semibold mr-1.5">
                        {idx + 1}.
                      </span>
                      {field.label}
                      {field.required && (
                        <span className="text-rose-500 ml-1" aria-label="required">
                          *
                        </span>
                      )}
                    </label>
                    {field.helpText && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">{field.helpText}</p>
                    )}
                  </div>
                  {renderFieldInput(field)}
                </div>
              ))}

              {/* Error banner */}
              {validationError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/50 text-rose-700 dark:text-rose-300 text-xs sm:text-sm font-semibold flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{validationError}</span>
                </div>
              )}

              {/* Submit Footer */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => (isStandalone ? navigate(ROUTES.DASHBOARD) : closeActiveForm())}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#282A3A] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E202E] text-sm font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-6 py-2.5 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] text-white text-sm font-bold inline-flex items-center gap-2 shadow-sm transition-all disabled:opacity-60 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>{isResubmitting ? 'Updating...' : 'Submitting...'}</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      <span>{isResubmitting ? 'Update Response' : 'Submit Form'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )
        ) : isLoading || isResolvingDeepLink ? (
          <div className="min-h-[60vh] flex items-center justify-center">
            <LoadingState
              message={
                deepLinkFormId ? 'Opening your form...' : 'Loading available forms...'
              }
            />
          </div>
        ) : loadError ? (
          <div className="p-8 rounded-2xl border border-rose-200 dark:border-rose-800/40 bg-white dark:bg-[#151621] text-center max-w-lg mx-auto space-y-3">
            <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
            <p className="text-sm font-bold text-slate-900 dark:text-white">{loadError}</p>
            <Button variant="primary" size="sm" onClick={() => void loadForms(true)}>
              Try Again
            </Button>
          </div>
        ) : forms.length === 0 ? (
          <div className="p-8 sm:p-12 rounded-2xl border border-dashed border-slate-300 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] shadow-card dark:shadow-card-dark text-center max-w-xl mx-auto">
            <div className="w-14 h-14 rounded-2xl bg-slate-100 dark:bg-[#1E202E] border border-slate-200 dark:border-[#2C2E40] flex items-center justify-center mx-auto mb-3">
              <FileText className="w-7 h-7 text-[#8048A8] dark:text-[#D1A7FF]" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1">
              No forms available right now
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Surveys, registrations, and feedback forms will appear here when published.
            </p>
          </div>
        ) : (
          <>
            {/* Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {(
                [
                  { key: 'ALL', label: 'All' },
                  { key: 'PENDING', label: 'Pending' },
                  { key: 'SUBMITTED', label: 'Submitted' },
                  { key: 'CLOSED', label: 'Closed' },
                ] as Array<{ key: FormFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilter(tab.key)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors whitespace-nowrap cursor-pointer ${
                    filter === tab.key
                      ? 'bg-[#8048A8] text-white border-[#8048A8]'
                      : 'bg-white dark:bg-[#151621] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#282A3A] hover:border-[#8048A8]/50'
                  }`}
                >
                  {tab.label} ({counts[tab.key]})
                </button>
              ))}
            </div>

            {filteredForms.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] text-center space-y-2">
                <Search className="w-7 h-7 text-slate-400 mx-auto" />
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  No forms matched your filter
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setFilter('ALL');
                  }}
                  className="px-4 py-1.5 rounded-xl bg-[#8048A8] text-white text-xs font-bold cursor-pointer"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {filteredForms.map((form) => {
                  const closed = isFormClosed(form);
                  const dl = getDeadlineMeta(form.deadline);
                  const canFill = !closed && (!form.alreadySubmitted || form.allowMultiple);

                  const dlColor =
                    dl?.tone === 'rose'
                      ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/40'
                      : dl?.tone === 'amber'
                      ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/40'
                      : dl?.tone === 'emerald'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/40'
                      : 'bg-slate-100 dark:bg-[#1E1E28] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-[#2C2C38]';

                  return (
                    <div
                      key={form.id}
                      className={`rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-3.5 shadow-card dark:shadow-card-dark transition-all ${
                        closed
                          ? 'bg-slate-50/80 dark:bg-[#0D0D12]/80 border-slate-200/70 dark:border-[#1E1E26] opacity-85'
                          : 'bg-white/95 dark:bg-[#151621]/95 border-slate-200/90 dark:border-[#242534] hover:border-[#8048A8]/60'
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {form.alreadySubmitted && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/40">
                                <CheckCircle2 className="w-3 h-3" />
                                Submitted
                              </span>
                            )}
                            {closed && (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-[#1E1E28] text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-[#2C2C38]">
                                Closed
                              </span>
                            )}
                            {!closed && !form.alreadySubmitted && (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-50 dark:bg-purple-950/50 text-[#8048A8] dark:text-[#D1A7FF] border border-purple-200/80 dark:border-purple-800/40">
                                Open
                              </span>
                            )}
                          </div>

                          {dl && (
                            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${dlColor}`}>
                              <Clock className="w-3 h-3" />
                              {dl.label}
                            </span>
                          )}
                        </div>

                        <div>
                          <h3 className="text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                            {form.title}
                          </h3>
                          {form.description && (
                            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                              {form.description}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex-wrap">
                          <span>{form.fields.length} question{form.fields.length === 1 ? '' : 's'}</span>
                          {form.prefilledFields.length > 0 && (
                            <span>• Auto-fills {form.prefilledFields.map(getPrefillLabel).join(', ')}</span>
                          )}
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-100 dark:border-[#1E1E2B] flex items-center gap-2 flex-wrap">
                        {!closed && form.alreadySubmitted && form.allowResubmit && (
                          <button
                            type="button"
                            disabled={isOpeningResubmit}
                            onClick={() => void handleOpenResubmit(form)}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-[#8048A8]/50 bg-[#8048A8]/10 hover:bg-[#8048A8] text-[#8048A8] dark:text-[#D1A7FF] hover:text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${isOpeningResubmit ? 'animate-spin' : ''}`} />
                            <span>Resubmit</span>
                          </button>
                        )}
                        {canFill ? (
                          <button
                            type="button"
                            onClick={() => openForm(form, true, false)}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] text-white text-xs font-bold transition-colors cursor-pointer"
                          >
                            <span>{form.alreadySubmitted ? 'Submit Again' : 'Fill Form'}</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        ) : !form.allowResubmit || closed ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 dark:text-slate-500">
                            {form.alreadySubmitted ? 'Already submitted' : 'No longer accepting responses'}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};

export default FormsPage;
