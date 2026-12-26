import React, { useEffect, useState } from 'react';
import {
  Bell,
  CalendarDays,
  FileText,
  Layers,
  Megaphone,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { notificationService } from '../../services/notificationService';
import { PortalNotification, PortalNotificationType } from '../../types/admin';
import { ROUTES } from '../../utils/constants';
import { AdminSavingOverlay } from './AdminSavingOverlay';

const IST_DT_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const ROUTE_DEFAULTS: Record<PortalNotificationType, { section: string; route: string }> = {
  CUSTOM: { section: 'Portal', route: ROUTES.DASHBOARD },
  NOTICE: { section: 'Notices', route: ROUTES.NOTICES },
  SEMESTER_DATA: { section: 'Semester Data', route: ROUTES.SEMESTER_DATA },
  EXAM: { section: 'Exam Dates', route: ROUTES.EXAM_DATES },
};

interface AdminNotificationsModalProps {
  isOpen: boolean;
  adminEmail: string;
  onClose: () => void;
  onCountChange?: (count: number) => void;
}

export const AdminNotificationsModal: React.FC<AdminNotificationsModalProps> = React.memo(
  ({ isOpen, adminEmail, onClose, onCountChange }) => {
    const [notifications, setNotifications] = useState<PortalNotification[]>(() =>
      notificationService.getLocalNotifications()
    );
    const [isLoading, setIsLoading] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [deletingId, setDeletingId] = useState<string | null>(null);
    const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

    const [notifType, setNotifType] = useState<PortalNotificationType>('CUSTOM');
    const [title, setTitle] = useState('');
    const [message, setMessage] = useState('');
    const [targetSemester, setTargetSemester] = useState<string>('ALL');
    const [route, setRoute] = useState<string>(ROUTES.DASHBOARD);
    const [loginPopup, setLoginPopup] = useState<boolean>(false);

    const loadList = async (force = true) => {
      setIsLoading(true);
      try {
        const list = await notificationService.fetchNotifications(force);
        setNotifications(list);
        onCountChange?.(list.length);
      } finally {
        setIsLoading(false);
      }
    };

    useEffect(() => {
      if (isOpen) {
        setStatusMsg(null);
        void loadList(true);
      }
    }, [isOpen]);

    const handleTypeChange = (nextType: PortalNotificationType) => {
      setNotifType(nextType);
      setRoute(ROUTE_DEFAULTS[nextType].route);
    };

    const handlePublish = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!title.trim()) return;

      setIsSubmitting(true);
      setStatusMsg(null);
      try {
        const meta = ROUTE_DEFAULTS[notifType];
        const res = await notificationService.createNotification({
          type: notifType,
          title: title.trim(),
          message: message.trim(),
          section: meta.section,
          targetSemester,
          route,
          createdBy: adminEmail || 'Administrator',
          loginPopup,
        });

        const updated = notificationService.getLocalNotifications();
        setNotifications(updated);
        onCountChange?.(updated.length);

        if (res.success) {
          setTitle('');
          setMessage('');
          setTargetSemester('ALL');
          setLoginPopup(false);
          setStatusMsg({ ok: true, text: 'Notification broadcast live to students.' });
          setTimeout(() => setStatusMsg(null), 4000);
        } else {
          setStatusMsg({ ok: false, text: res.error || 'Failed to save notification.' });
        }
      } finally {
        setIsSubmitting(false);
      }
    };

    const handleDelete = async (id: string) => {
      if (id === 'ALL' && !window.confirm('Clear all notifications for students?')) {
        return;
      }
      setDeletingId(id);
      try {
        await notificationService.deleteNotification(id);
        const updated = notificationService.getLocalNotifications();
        setNotifications(updated);
        onCountChange?.(updated.length);
      } finally {
        setDeletingId(null);
      }
    };

    if (!isOpen) return null;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-slate-900/55 dark:bg-black/75 backdrop-blur-[3px]" onClick={onClose}>
        <AdminSavingOverlay
          isVisible={isSubmitting || Boolean(deletingId)}
          message={deletingId ? 'Deleting notification...' : 'Sending notification...'}
        />
        <div
          className="w-full max-w-4xl h-[84dvh] sm:h-[640px] max-h-[90dvh] bg-white dark:bg-[#0E0E14] border border-slate-200 dark:border-[#262632] rounded-2xl sm:rounded-3xl shadow-2xl p-4 sm:p-6 flex flex-col gap-3 sm:gap-4 overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-[#222228] flex-shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/40 text-[#8048A8] dark:text-[#D1A7FF] flex items-center justify-center flex-shrink-0">
                <Megaphone className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="font-black text-sm sm:text-base text-slate-900 dark:text-white flex items-center gap-2">
                  <span className="truncate">Live Portal Notifications</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/40 text-[#8048A8] dark:text-[#D1A7FF] border border-purple-200 dark:border-purple-800/40 flex-shrink-0">
                    {notifications.length} Active
                  </span>
                </h3>
                <p className="hidden sm:block text-xs text-slate-500 dark:text-slate-400 truncate">
                  Broadcast custom alerts or manage automatic notice, exam &amp; upload notifications
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button
                type="button"
                onClick={() => void loadList(true)}
                disabled={isLoading}
                className="p-2 rounded-xl border border-slate-200 dark:border-[#262632] hover:bg-slate-100 dark:hover:bg-[#1A1A24] text-slate-600 dark:text-slate-300 transition-colors cursor-pointer disabled:opacity-50"
                title="Refresh notifications"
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

          {/* Broadcast Form */}
          <form
            onSubmit={handlePublish}
            className="p-3.5 sm:p-4 rounded-2xl bg-slate-50/80 dark:bg-[#13131B] border border-slate-200/90 dark:border-[#242432] space-y-3 flex-shrink-0"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-[#8048A8] dark:text-[#D1A7FF]" />
                Send Custom Notification
              </span>

              {statusMsg && (
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg ${
                    statusMsg.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {statusMsg.text}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                value={notifType}
                onChange={(e) => handleTypeChange(e.target.value as PortalNotificationType)}
                className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-1 focus:ring-[#8048A8]"
              >
                <option value="CUSTOM">Custom Admin Alert</option>
                <option value="NOTICE">Notice Update</option>
                <option value="SEMESTER_DATA">Semester Data Upload</option>
                <option value="EXAM">Exam Notification</option>
              </select>

              <select
                value={targetSemester}
                onChange={(e) => setTargetSemester(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-1 focus:ring-[#8048A8]"
              >
                <option value="ALL">All Semesters</option>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => (
                  <option key={sem} value={String(sem)}>
                    Semester {sem} Only
                  </option>
                ))}
              </select>

              <select
                value={route}
                onChange={(e) => setRoute(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white font-semibold focus:outline-none focus:ring-1 focus:ring-[#8048A8]"
              >
                <option value={ROUTES.DASHBOARD}>Link: Dashboard</option>
                <option value={ROUTES.NOTICES}>Link: Notices</option>
                <option value={ROUTES.SEMESTER_DATA}>Link: Semester Data</option>
                <option value={ROUTES.EXAM_DATES}>Link: Exam Dates</option>
                <option value={ROUTES.MARKS}>Link: Marks</option>
                <option value={ROUTES.ATTENDANCE}>Link: Attendance</option>
                <option value={ROUTES.TIMETABLE}>Link: Timetable</option>
                <option value={ROUTES.FACULTY_DIRECTORY}>Link: Faculty Directory</option>
                <option value={ROUTES.SEATING}>Link: Exam Seating</option>
                <option value={ROUTES.ASSIGNMENTS}>Link: Assignments &amp; Deadlines</option>
              </select>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Notification title (e.g. Lab Submission Tomorrow)"
                required
                className="flex-1 px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#8048A8]"
              />
              <button
                type="submit"
                disabled={isSubmitting || !title.trim()}
                className="px-4 py-2 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer flex-shrink-0"
              >
                {isSubmitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>{isSubmitting ? 'Sending...' : 'Send Live'}</span>
              </button>
            </div>

            <input
              type="text"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Optional short message details for students..."
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2A2A36] bg-white dark:bg-[#1A1A24] text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#8048A8]"
            />

            <label className="flex items-start sm:items-center gap-2.5 p-2.5 rounded-xl border border-slate-200/90 dark:border-[#262634] bg-white/80 dark:bg-[#181822] cursor-pointer hover:border-[#8048A8]/50 transition-colors">
              <input
                type="checkbox"
                checked={loginPopup}
                onChange={(e) => setLoginPopup(e.target.checked)}
                className="mt-0.5 sm:mt-0 w-4 h-4 rounded accent-[#8048A8] cursor-pointer flex-shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Sparkles className="w-3.5 h-3.5 text-[#8048A8] dark:text-[#D1A7FF] flex-shrink-0" />
                  <span className="text-xs font-bold text-slate-800 dark:text-white">
                    Show as One-Time Login Popup Modal
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Automatically pops up in a centered modal right after the student logs in (shown only 1 time per student).
                </p>
              </div>
            </label>
          </form>

          {/* Published List */}
          <div className="flex items-center justify-between text-xs flex-shrink-0">
            <span className="font-bold text-slate-700 dark:text-slate-300">
              Recent Notifications ({notifications.length})
            </span>
            {notifications.length > 0 && (
              <button
                type="button"
                onClick={() => void handleDelete('ALL')}
                disabled={deletingId === 'ALL'}
                className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer disabled:opacity-50"
              >
                Clear All
              </button>
            )}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2 pr-1">
            {isLoading && notifications.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
                <RefreshCw className="w-5 h-5 animate-spin text-[#8048A8]" />
                <span>Loading notifications...</span>
              </div>
            ) : notifications.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center space-y-1.5">
                <Bell className="w-8 h-8 text-slate-300 dark:text-slate-700" />
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">No notifications sent yet</p>
                <p className="text-[11px] text-slate-400">
                  Notifications appear automatically when you publish notices, exams, or semester files, or send custom alerts above.
                </p>
              </div>
            ) : (
              notifications.map((n) => {
                const icon =
                  n.type === 'NOTICE' ? (
                    <FileText className="w-3.5 h-3.5 text-blue-500" />
                  ) : n.type === 'SEMESTER_DATA' ? (
                    <Layers className="w-3.5 h-3.5 text-cyan-500" />
                  ) : n.type === 'EXAM' ? (
                    <CalendarDays className="w-3.5 h-3.5 text-amber-500" />
                  ) : (
                    <Megaphone className="w-3.5 h-3.5 text-[#8048A8] dark:text-[#D1A7FF]" />
                  );
                const d = new Date(n.timestamp);
                const dateText = isNaN(d.getTime()) ? '' : IST_DT_FMT.format(d);

                return (
                  <div
                    key={n.id}
                    className="p-3 rounded-2xl border border-slate-200/80 dark:border-[#22222E] bg-slate-50/70 dark:bg-[#13131B] flex items-start justify-between gap-2.5"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <div className="w-8 h-8 rounded-xl bg-white dark:bg-[#1B1B26] border border-slate-200 dark:border-[#2A2A38] flex items-center justify-center flex-shrink-0 mt-0.5">
                        {icon}
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white dark:bg-[#1C1C28] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-[#2A2A38]">
                            {n.section}
                          </span>
                          <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                            {n.targetSemester === 'ALL' ? 'All Sems' : `Sem ${n.targetSemester}`}
                          </span>
                          {n.loginPopup && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/40 text-[#8048A8] dark:text-[#D1A7FF] border border-purple-200 dark:border-purple-800/40">
                              <Sparkles className="w-2.5 h-2.5" />
                              Login Popup • 1x
                            </span>
                          )}
                          {dateText && (
                            <span className="text-[10px] text-slate-400 font-mono">• {dateText}</span>
                          )}
                        </div>
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{n.title}</p>
                        {n.message && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">{n.message}</p>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleDelete(n.id)}
                      disabled={deletingId === n.id}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer disabled:opacity-50 flex-shrink-0"
                      title="Delete notification"
                    >
                      {deletingId === n.id ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-rose-500" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    );
  }
);
