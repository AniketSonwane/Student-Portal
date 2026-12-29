import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  BellRing,
  CalendarDays,
  CheckCheck,
  ChevronRight,
  FileText,
  Layers,
  Megaphone,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { notificationService } from '../../services/notificationService';
import { PortalNotification, PortalNotificationType, PortalSectionKey } from '../../types/admin';
import { ROUTES } from '../../utils/constants';

const IST_TIME_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
});

const IST_DATE_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  month: 'short',
  day: 'numeric',
});

const formatRelativeTime = (iso: string): string => {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${IST_DATE_FMT.format(d)} • ${IST_TIME_FMT.format(d)}`;
};

const getSectionKeyForRoute = (route: string): PortalSectionKey | null => {
  if (route === ROUTES.NOTICES) return 'notices';
  if (route === ROUTES.SEMESTER_DATA) return 'semester_data';
  if (route === ROUTES.STUDY_MATERIAL) return 'study_material';
  if (route === ROUTES.EXAM_DATES) return 'exam_dates';
  if (route === ROUTES.ACADEMIC_CALENDAR) return 'academic_calendar';
  if (route === ROUTES.EVENTS) return 'events';
  if (route === ROUTES.FACULTY_DIRECTORY) return 'faculty_directory';
  if (route === ROUTES.SEATING) return 'seating';
  if (route === ROUTES.ASSIGNMENTS) return 'assignments';
  if (route === ROUTES.FORMS) return 'forms';
  if (route === ROUTES.MARKS) return 'marks';
  if (route === ROUTES.ATTENDANCE) return 'attendance';
  if (route === ROUTES.TIMETABLE) return 'timetable';
  if (route === ROUTES.PROFILE) return 'profile';
  if (route === ROUTES.SETTINGS) return 'settings';
  return null;
};

export const GlobalNotificationHost: React.FC = () => {
  const { user, isAuthenticated, isPortalLocked, blockedInfo, getSectionStatus } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState<PortalNotification[]>(() =>
    notificationService.getLocalNotifications()
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [filterType, setFilterType] = useState<'ALL' | PortalNotificationType>('ALL');
  const [liveToast, setLiveToast] = useState<PortalNotification | null>(null);
  const [loginPopupNotif, setLoginPopupNotif] = useState<PortalNotification | null>(null);
  const fetchedForUserRef = useRef<string | null>(null);
  const [readTick, setReadTick] = useState(0);
  const [permState, setPermState] = useState<NotificationPermission | 'unsupported'>(() =>
    notificationService.getBrowserPermission()
  );

  // Sync events + open modal trigger + real-time toast alert
  useEffect(() => {
    const handleOpen = () => {
      setIsOpen(true);
      setLiveToast(null);
      setIsRefreshing(true);
      notificationService
        .fetchNotifications(true)
        .then((list) => setNotifications(list))
        .finally(() => setIsRefreshing(false));
    };

    const handleListChanged = (e: Event) => {
      const customEvt = e as CustomEvent<PortalNotification[]>;
      if (Array.isArray(customEvt.detail)) {
        setNotifications(customEvt.detail);
      }
    };

    const handleReadChanged = () => {
      setReadTick((t) => t + 1);
    };

    let toastTimer: number | null = null;
    const handleNewNotif = (e: Event) => {
      const customEvt = e as CustomEvent<PortalNotification>;
      const notif = customEvt.detail;
      if (!notif) return;
      if (location.pathname === ROUTES.ADMIN) return;
      if (notif.loginPopup) return;
      if (
        notif.targetSemester &&
        notif.targetSemester !== 'ALL' &&
        user?.current_semester &&
        notif.targetSemester !== String(user.current_semester)
      ) {
        return;
      }
      setLiveToast(notif);
      if (toastTimer) window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => setLiveToast(null), 5500);
    };

    window.addEventListener('portal:open-notifications', handleOpen);
    window.addEventListener('portal_notifications_changed', handleListChanged);
    window.addEventListener('portal_notifications_read_changed', handleReadChanged);
    window.addEventListener('portal_new_notification', handleNewNotif);

    return () => {
      if (toastTimer) window.clearTimeout(toastTimer);
      window.removeEventListener('portal:open-notifications', handleOpen);
      window.removeEventListener('portal_notifications_changed', handleListChanged);
      window.removeEventListener('portal_notifications_read_changed', handleReadChanged);
      window.removeEventListener('portal_new_notification', handleNewNotif);
    };
  }, [user?.current_semester]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen && !loginPopupNotif) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (loginPopupNotif) {
          notificationService.markLoginPopupSeen(loginPopupNotif.id, user?.usn);
          notificationService.markAsRead(loginPopupNotif.id, user?.usn);
          setReadTick((t) => t + 1);
          setLoginPopupNotif(null);
        } else {
          setIsOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, loginPopupNotif, user?.usn]);

  // Force-fetch notifications on fresh login / authenticated session entry
  useEffect(() => {
    if (!isAuthenticated || !user?.usn) {
      fetchedForUserRef.current = null;
      setLoginPopupNotif(null);
      return;
    }

    const isInspecting = localStorage.getItem('student_portal_admin_inspecting') === 'true';
    if (isInspecting || location.pathname === ROUTES.ADMIN) return;

    if (fetchedForUserRef.current !== user.usn) {
      fetchedForUserRef.current = user.usn;
      void notificationService.fetchNotifications(true).then((list) => setNotifications(list));
    }

    const handleStudentLoggedIn = () => {
      void notificationService.fetchNotifications(true).then((list) => setNotifications(list));
    };
    window.addEventListener('portal:student-logged-in', handleStudentLoggedIn);
    return () => window.removeEventListener('portal:student-logged-in', handleStudentLoggedIn);
  }, [isAuthenticated, user?.usn, location.pathname]);

  // Trigger one-time centered login popup modal when an unseen loginPopup notification exists
  useEffect(() => {
    if (!isAuthenticated || !user?.usn || isPortalLocked || blockedInfo) return;
    if (loginPopupNotif) return;
    const isInspecting = localStorage.getItem('student_portal_admin_inspecting') === 'true';
    if (isInspecting || location.pathname === ROUTES.ADMIN) return;

    const pending = notificationService.getPendingLoginPopup(
      notifications,
      user.usn,
      user.current_semester
    );
    if (pending) {
      setLoginPopupNotif(pending);
      setLiveToast(null);
    }
  }, [isAuthenticated, user?.usn, user?.current_semester, isPortalLocked, blockedInfo, notifications, loginPopupNotif, location.pathname]);

  // Mark popup as seen only after it has stayed visible (prevents React StrictMode double-invoke from hiding it)
  useEffect(() => {
    if (!loginPopupNotif || !user?.usn) return;
    const timer = window.setTimeout(() => {
      notificationService.markLoginPopupSeen(loginPopupNotif.id, user.usn);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [loginPopupNotif, user?.usn]);

  const dismissLoginPopup = (navigateToRoute = false) => {
    if (!loginPopupNotif) return;
    notificationService.markLoginPopupSeen(loginPopupNotif.id, user?.usn);
    notificationService.markAsRead(loginPopupNotif.id, user?.usn);
    setReadTick((t) => t + 1);

    const targetRoute = loginPopupNotif.route;
    setLoginPopupNotif(null);

    if (navigateToRoute && targetRoute && targetRoute !== ROUTES.DASHBOARD) {
      const secKey = getSectionKeyForRoute(targetRoute);
      if (!secKey || getSectionStatus(secKey) === 'enabled') {
        if (targetRoute !== window.location.pathname) {
          navigate(targetRoute);
        }
      }
    }
  };

  const studentNotifications = useMemo(
    () => notificationService.filterForStudent(notifications, user?.current_semester),
    [notifications, user?.current_semester]
  );

  const filteredList = useMemo(() => {
    if (filterType === 'ALL') return studentNotifications;
    return studentNotifications.filter((n) => n.type === filterType);
  }, [studentNotifications, filterType]);

  const unreadCount = useMemo(
    () => studentNotifications.filter((n) => !notificationService.isRead(n, user?.usn)).length,
    [studentNotifications, user?.usn, isOpen, notifications, readTick]
  );

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      const list = await notificationService.fetchNotifications(true);
      setNotifications(list);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleEnableAlerts = async () => {
    const res = await notificationService.requestBrowserPermission();
    setPermState(res);
  };

  const handleNotificationClick = (notif: PortalNotification) => {
    notificationService.markAsRead(notif.id, user?.usn);
    setReadTick((t) => t + 1);

    const targetRoute = notif.route || '/dashboard';
    const secKey = getSectionKeyForRoute(targetRoute);
    if (secKey && getSectionStatus(secKey) !== 'enabled') {
      return;
    }
    setIsOpen(false);
    if (targetRoute && targetRoute !== window.location.pathname) {
      navigate(targetRoute);
    }
  };

  const getTypeMeta = (type: PortalNotificationType) => {
    switch (type) {
      case 'NOTICE':
        return {
          label: 'Notice Update',
          icon: <FileText className="w-4 h-4 text-blue-500" />,
          badge: 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/40',
        };
      case 'SEMESTER_DATA':
        return {
          label: 'Semester Data',
          icon: <Layers className="w-4 h-4 text-cyan-500" />,
          badge: 'bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800/40',
        };
      case 'EXAM':
        return {
          label: 'Exam Alert',
          icon: <CalendarDays className="w-4 h-4 text-amber-500" />,
          badge: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/40',
        };
      default:
        return {
          label: 'Admin Alert',
          icon: <Megaphone className="w-4 h-4 text-[#8048A8] dark:text-[#D1A7FF]" />,
          badge: 'bg-purple-50 dark:bg-purple-950/40 text-[#8048A8] dark:text-[#D1A7FF] border-purple-200 dark:border-purple-800/40',
        };
    }
  };

  if (!isAuthenticated) return null;

  return (
    <>
      {/* Real-Time In-App Mobile & Desktop Live Notification Toast */}
      {liveToast && !isOpen && (
        <div className="fixed top-3 inset-x-3 sm:left-auto sm:right-5 sm:top-5 sm:w-96 z-50 animate-fade-in">
          <div
            onClick={() => {
              setLiveToast(null);
              setIsOpen(true);
            }}
            className="p-3.5 rounded-2xl bg-slate-900/95 dark:bg-[#161724]/95 text-white border border-[#8048A8]/50 shadow-2xl flex items-start gap-3 cursor-pointer active:scale-[0.98] transition-transform"
          >
            <div className="w-8 h-8 rounded-xl bg-[#8048A8]/25 border border-[#8048A8]/40 flex items-center justify-center flex-shrink-0 mt-0.5">
              <BellRing className="w-4 h-4 text-[#F8D299]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#F8D299]">
                  New {getTypeMeta(liveToast.type).label}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLiveToast(null);
                  }}
                  className="text-slate-400 hover:text-white p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-xs font-bold truncate mt-0.5">{liveToast.title}</p>
              {liveToast.message && (
                <p className="text-[11px] text-slate-300 line-clamp-2 mt-0.5">{liveToast.message}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* One-Time Post-Login Popup Modal */}
      {loginPopupNotif && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 dark:bg-black/75 backdrop-blur-sm animate-fade-in"
          onClick={() => dismissLoginPopup(false)}
        >
          <div
            className="w-full max-w-md max-h-[88dvh] bg-white dark:bg-[#111119] border border-slate-200 dark:border-[#2B2B3B] rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-1.5 w-full bg-gradient-to-r from-[#8048A8] via-[#B47EDE] to-[#F8D299] flex-shrink-0" />

            <div className="p-4 sm:p-6 space-y-3.5 sm:space-y-4 overflow-y-auto overscroll-contain">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-purple-50 dark:bg-purple-950/50 border border-purple-200 dark:border-purple-800/40 flex items-center justify-center flex-shrink-0">
                    {getTypeMeta(loginPopupNotif.type).icon}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          getTypeMeta(loginPopupNotif.type).badge
                        }`}
                      >
                        {getTypeMeta(loginPopupNotif.type).label}
                      </span>
                      {loginPopupNotif.targetSemester && loginPopupNotif.targetSemester !== 'ALL' && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-[#1C1C28] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#2B2B3A]">
                          Sem {loginPopupNotif.targetSemester}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1 flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-[#8048A8] dark:text-[#D1A7FF]" />
                      <span>{formatRelativeTime(loginPopupNotif.timestamp) || 'Just now'}</span>
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => dismissLoginPopup(false)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1D1D29] transition-colors cursor-pointer"
                  title="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
                  {loginPopupNotif.title}
                </h3>
                {loginPopupNotif.message && (
                  <div className="max-h-56 overflow-y-auto overscroll-contain pr-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                    {loginPopupNotif.message}
                  </div>
                )}
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <button
                  type="button"
                  onClick={() => dismissLoginPopup(false)}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#2A2A38] bg-slate-50 dark:bg-[#181822] hover:bg-slate-100 dark:hover:bg-[#222230] text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
                >
                  Got it
                </button>

                {loginPopupNotif.route &&
                  loginPopupNotif.route !== ROUTES.DASHBOARD &&
                  (() => {
                    const secKey = getSectionKeyForRoute(loginPopupNotif.route);
                    return !secKey || getSectionStatus(secKey) === 'enabled';
                  })() && (
                    <button
                      type="button"
                      onClick={() => dismissLoginPopup(true)}
                      className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                    >
                      <span>Open {loginPopupNotif.section || 'Details'}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Notification Center Modal */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/55 dark:bg-black/75 backdrop-blur-[3px]"
          onClick={() => setIsOpen(false)}
        >
          <div
            className="w-full sm:max-w-xl h-[82dvh] sm:h-[600px] max-h-[88dvh] sm:max-h-[90dvh] bg-white dark:bg-[#0E0E14] border-t sm:border border-slate-200 dark:border-[#262632] rounded-t-3xl sm:rounded-3xl shadow-2xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6 flex flex-col gap-3 sm:gap-3.5 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Mobile Drag Handle */}
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700 mx-auto -mt-1 mb-0.5 sm:hidden flex-shrink-0" />
            {/* Header */}
            <div className="flex items-center justify-between gap-2 pb-2.5 sm:pb-3 border-b border-slate-200/80 dark:border-[#222228] flex-shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/40 text-[#8048A8] dark:text-[#D1A7FF] flex items-center justify-center flex-shrink-0">
                  <Bell className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-black text-sm sm:text-base text-slate-900 dark:text-white flex items-center gap-2">
                    <span className="truncate">Notifications</span>
                    {unreadCount > 0 && (
                      <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-600 text-white flex-shrink-0">
                        {unreadCount} new
                      </span>
                    )}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Notices, study files, exam dates &amp; admin alerts
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-shrink-0">
                {permState === 'default' && (
                  <button
                    type="button"
                    onClick={handleEnableAlerts}
                    className="px-2.5 py-1.5 rounded-xl bg-[#8048A8]/10 hover:bg-[#8048A8]/20 text-[#8048A8] dark:text-[#D1A7FF] text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                    title="Enable device alert popups"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Alerts</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleRefresh}
                  disabled={isRefreshing}
                  className="p-2 rounded-xl border border-slate-200 dark:border-[#262632] hover:bg-slate-100 dark:hover:bg-[#1A1A24] text-slate-600 dark:text-slate-300 transition-colors cursor-pointer disabled:opacity-50"
                  title="Refresh notifications"
                >
                  <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-[#8048A8]' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1A1A24] transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Filter Tabs + Mark All Read */}
            <div className="flex items-center justify-between gap-2 flex-shrink-0">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {(
                  [
                    { id: 'ALL', label: 'All' },
                    { id: 'NOTICE', label: 'Notices' },
                    { id: 'SEMESTER_DATA', label: 'Sem Data' },
                    { id: 'EXAM', label: 'Exams' },
                    { id: 'CUSTOM', label: 'Admin' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterType(tab.id)}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                      filterType === tab.id
                        ? 'bg-[#8048A8] text-white shadow-xs'
                        : 'bg-slate-100 dark:bg-[#1A1A24] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#242432]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    notificationService.markAllAsRead(studentNotifications, user?.usn);
                    setReadTick((t) => t + 1);
                  }}
                  className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-[#8048A8] dark:text-[#D1A7FF] hover:bg-purple-50 dark:hover:bg-purple-950/30 flex items-center gap-1 whitespace-nowrap cursor-pointer flex-shrink-0"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>Mark read</span>
                </button>
              )}
            </div>

            {/* Notification List */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-2 pr-0.5">
              {filteredList.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-[#181822] flex items-center justify-center text-slate-400">
                    <Bell className="w-6 h-6" />
                  </div>
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    You&apos;re all caught up
                  </p>
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 max-w-xs">
                    Updates for new notices, semester uploads, exam schedules, and admin announcements will appear here live.
                  </p>
                </div>
              ) : (
                filteredList.map((notif) => {
                  const isUnread = !notificationService.isRead(notif, user?.usn);
                  const meta = getTypeMeta(notif.type);

                  return (
                    <button
                      key={notif.id}
                      type="button"
                      onClick={() => handleNotificationClick(notif)}
                      className={`w-full text-left p-3.5 rounded-2xl border transition-colors flex items-start gap-3 cursor-pointer group ${
                        isUnread
                          ? 'bg-purple-50/50 dark:bg-[#171323] border-purple-200/90 dark:border-[#34264E]'
                          : 'bg-slate-50/60 dark:bg-[#13131B] border-slate-200/80 dark:border-[#22222E] hover:bg-white dark:hover:bg-[#181822]'
                      }`}
                    >
                      <div className="w-9 h-9 rounded-xl bg-white dark:bg-[#1B1B26] border border-slate-200 dark:border-[#2A2A38] flex items-center justify-center flex-shrink-0 mt-0.5">
                        {meta.icon}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${meta.badge}`}>
                              {meta.label}
                            </span>
                            {notif.targetSemester && notif.targetSemester !== 'ALL' && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-white dark:bg-[#1D1D29] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#2B2B3A]">
                                Sem {notif.targetSemester}
                              </span>
                            )}
                            {isUnread && (
                              <span className="w-2 h-2 rounded-full bg-rose-500 flex-shrink-0" title="Unread" />
                            )}
                          </div>

                          <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium whitespace-nowrap">
                            {formatRelativeTime(notif.timestamp)}
                          </span>
                        </div>

                        <p className="text-xs sm:text-[13px] font-bold text-slate-900 dark:text-white leading-snug">
                          {notif.title}
                        </p>

                        {notif.message && (
                          <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-2">
                            {notif.message}
                          </p>
                        )}
                      </div>

                      <ChevronRight className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-[#8048A8] dark:group-hover:text-[#D1A7FF] flex-shrink-0 self-center transition-colors" />
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
