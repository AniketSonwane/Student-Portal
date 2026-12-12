import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Edit2,
  ExternalLink,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Trophy,
  XCircle,
} from 'lucide-react';
import { PortalEventItem } from '../../types/events';
import { eventsService } from '../../services/eventsService';
import { adminSheetService } from '../../services/adminSheetService';
import { normalizeDateString } from '../../services/examDates';

interface AdminEventsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AdminEventsModal: React.FC<AdminEventsModalProps> = ({ isOpen, onClose }) => {
  const [events, setEvents] = useState<PortalEventItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError?: boolean } | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDate, setFormDate] = useState('');
  const [formTiming, setFormTiming] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formLink, setFormLink] = useState('');
  const [formContact, setFormContact] = useState('');

  const loadEvents = async (force = false) => {
    setIsLoading(true);
    try {
      const res = await eventsService.fetchEvents(force);
      setEvents(res.success && res.data ? res.data : []);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setShowForm(false);
      setEditingId(null);
      setStatusMsg(null);
      loadEvents(true);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const resetForm = () => {
    setEditingId(null);
    setFormTitle('');
    setFormDate('');
    setFormTiming('');
    setFormDesc('');
    setFormLink('');
    setFormContact('');
    setShowForm(false);
  };

  const openAdd = () => {
    resetForm();
    setShowForm(true);
    setStatusMsg(null);
  };

  const openEdit = (ev: PortalEventItem) => {
    setEditingId(ev.id);
    setFormTitle(ev.title);
    setFormDate(/^\d{4}-\d{2}-\d{2}$/.test(ev.date) ? ev.date : '');
    setFormTiming(ev.timing === 'TBA' ? '' : ev.timing);
    setFormDesc(ev.description || '');
    setFormLink(ev.link || '');
    setFormContact(ev.contact || '');
    setShowForm(true);
    setStatusMsg(null);
  };

  const persistList = async (updated: PortalEventItem[], successText: string) => {
    setIsSaving(true);
    setStatusMsg(null);
    try {
      const sorted = [...updated].sort((a, b) => a.date.localeCompare(b.date));
      const res = await adminSheetService.saveEventsToSheet(
        sorted.map((ev) => ({
          id: ev.id,
          title: ev.title,
          date: ev.date,
          timing: ev.timing,
          description: ev.description,
          link: ev.link || '',
          contact: ev.contact || '',
        }))
      );
      if (res.success) {
        eventsService.clearCache();
        setEvents(sorted);
        setStatusMsg({ text: successText });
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

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formDate) {
      setStatusMsg({ text: 'Please enter a title and date.', isError: true });
      return;
    }

    const norm = normalizeDateString(formDate);
    const entry: PortalEventItem = {
      id: editingId || `evt-${Date.now()}`,
      title: formTitle.trim(),
      date: norm.isoDate,
      formattedDate: norm.formattedDate,
      dayOfWeek: norm.dayOfWeek,
      timing: formTiming.trim() || 'TBA',
      description: formDesc.trim(),
      link: formLink.trim() || undefined,
      contact: formContact.trim() || undefined,
    };

    const nextList = editingId
      ? events.map((ev) => (ev.id === editingId ? entry : ev))
      : [...events, entry];

    await persistList(
      nextList,
      editingId ? 'Event updated & synced to Google Sheet.' : 'Event added & synced to Google Sheet.'
    );
    resetForm();
  };

  const handleDelete = async (id: string) => {
    const nextList = events.filter((ev) => ev.id !== id);
    await persistList(nextList, 'Event removed & synced to Google Sheet.');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/55 dark:bg-black/75 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl h-[84dvh] sm:h-[640px] max-h-[90dvh] bg-white dark:bg-[#0E0E14] border border-slate-200 dark:border-[#262632] rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 flex flex-col gap-3 sm:gap-4 overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-[#202028]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/40 text-amber-600 dark:text-amber-400 flex items-center justify-center flex-shrink-0">
              <Trophy className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                Events &amp; Competitions
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Manage college events, hackathons &amp; competitions
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              type="button"
              onClick={() => loadEvents(true)}
              disabled={isLoading || isSaving}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-[#282834] text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:opacity-50"
              title="Reload from Google Sheet"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              <XCircle className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {events.length} event{events.length === 1 ? '' : 's'} published
          </span>

          <button
            type="button"
            onClick={showForm ? resetForm : openAdd}
            className="px-3 py-1.5 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer flex-shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showForm ? 'Cancel' : 'Add Event'}</span>
          </button>
        </div>

        {statusMsg && (
          <div
            className={`px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-2 border ${
              statusMsg.isError
                ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300'
                : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {statusMsg.isError ? (
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
            ) : (
              <Check className="w-3.5 h-3.5 flex-shrink-0" />
            )}
            <span>{statusMsg.text}</span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-3 pr-1">
          {showForm && (
            <form
              onSubmit={handleSaveForm}
              className="p-4 rounded-2xl bg-slate-50 dark:bg-[#14141D] border border-[#8048A8]/30 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-1">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="e.g. Smart India Hackathon"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A38] bg-white dark:bg-[#0E0E14] text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A38] bg-white dark:bg-[#0E0E14] text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Timing
                  </label>
                  <input
                    type="text"
                    value={formTiming}
                    onChange={(e) => setFormTiming(e.target.value)}
                    placeholder="e.g. 10:00 AM - 4:00 PM"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A38] bg-white dark:bg-[#0E0E14] text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  placeholder="Details, rules, eligibility, venue, prizes..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A38] bg-white dark:bg-[#0E0E14] text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Links (Optional)
                  </label>
                  <input
                    type="text"
                    value={formLink}
                    onChange={(e) => setFormLink(e.target.value)}
                    placeholder="https://... (comma separated for multiple)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A38] bg-white dark:bg-[#0E0E14] text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Contact (Optional)
                  </label>
                  <input
                    type="text"
                    value={formContact}
                    onChange={(e) => setFormContact(e.target.value)}
                    placeholder="Coordinator phone or email"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-[#2A2A38] bg-white dark:bg-[#0E0E14] text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#2A2A38] text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'Saving...' : editingId ? 'Update Event' : 'Save to Sheet'}</span>
                </button>
              </div>
            </form>
          )}

          {isLoading ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Loading events &amp; competitions...
            </div>
          ) : events.length === 0 ? (
            <div className="py-12 text-center rounded-2xl border border-dashed border-slate-200 dark:border-[#262634]">
              <Trophy className="w-8 h-8 text-amber-500 mx-auto mb-2" />
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                No events or competitions saved yet.
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Click &ldquo;Add Event&rdquo; to publish to the Google Sheet.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className="p-3.5 rounded-xl border border-slate-200/90 dark:border-[#242432] bg-slate-50/70 dark:bg-[#13131B] flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                        {ev.title}
                      </span>
                      <span className="text-[11px] font-semibold text-[#8048A8] dark:text-[#D1A7FF]">
                        {ev.formattedDate} ({ev.timing})
                      </span>
                    </div>
                    {ev.description && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                        {ev.description}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                      {ev.link && (
                        <span className="inline-flex items-center gap-1 text-[#8048A8] dark:text-[#D1A7FF] truncate max-w-xs">
                          <ExternalLink className="w-3 h-3 flex-shrink-0" />
                          {ev.link}
                        </span>
                      )}
                      {ev.contact && <span>Contact: {ev.contact}</span>}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(ev)}
                      disabled={isSaving}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-[#8048A8] hover:bg-purple-50 dark:hover:bg-purple-950/30 transition-colors cursor-pointer"
                      title="Edit event"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(ev.id)}
                      disabled={isSaving}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                      title="Delete event"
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
