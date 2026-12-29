import React from 'react';
import { BrowserRouter, useLocation, Routes, Route, Navigate, Link } from 'react-router-dom';
import { EyeOff, ArrowLeft, Wrench } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { PortalSectionKey } from './types/admin';
import { ThemeProvider } from './context/ThemeContext';
import { BlockedAccountModal } from './components/common/BlockedAccountModal';
const LoginPage = React.lazy(() => import('./pages/Login/LoginPage').then(module => ({ default: module.LoginPage })));
const DashboardPage = React.lazy(() => import('./pages/Dashboard/DashboardPage').then(module => ({ default: module.DashboardPage })));
const MarksPage = React.lazy(() => import('./pages/Marks/MarksPage').then(module => ({ default: module.MarksPage })));
const StatementPage = React.lazy(() => import('./pages/Statement/StatementPage').then(module => ({ default: module.StatementPage })));
const ProfilePage = React.lazy(() => import('./pages/Profile/ProfilePage').then(module => ({ default: module.ProfilePage })));
const AttendancePage = React.lazy(() => import('./pages/Attendance/AttendancePage').then(module => ({ default: module.AttendancePage })));
const ExamDatesPage = React.lazy(() => import('./pages/ExamDates/ExamDatesPage').then(module => ({ default: module.ExamDatesPage })));
const TimetablePage = React.lazy(() => import('./pages/Timetable/TimetablePage').then(module => ({ default: module.TimetablePage })));
const SemesterDataPage = React.lazy(() => import('./pages/SemesterData/SemesterDataPage').then(module => ({ default: module.SemesterDataPage })));
const StudyMaterialPage = React.lazy(() => import('./pages/StudyMaterial/StudyMaterialPage').then(module => ({ default: module.StudyMaterialPage })));
const AcademicCalendarPage = React.lazy(() => import('./pages/AcademicCalendar/AcademicCalendarPage').then(module => ({ default: module.AcademicCalendarPage })));
const EventsPage = React.lazy(() => import('./pages/Events/EventsPage').then(module => ({ default: module.EventsPage })));
const FacultyDirectoryPage = React.lazy(() => import('./pages/FacultyDirectory/FacultyDirectoryPage').then(module => ({ default: module.FacultyDirectoryPage })));
const ExamSeatingPage = React.lazy(() => import('./pages/Seating/ExamSeatingPage').then(module => ({ default: module.ExamSeatingPage })));
const AssignmentsPage = React.lazy(() => import('./pages/Assignments/AssignmentsPage').then(module => ({ default: module.AssignmentsPage })));
const FormsPage = React.lazy(() => import('./pages/Forms/FormsPage').then(module => ({ default: module.FormsPage })));
const NoticesPage = React.lazy(() => import('./pages/Notices/NoticesPage').then(module => ({ default: module.NoticesPage })));
const SettingsPage = React.lazy(() => import('./pages/Settings/SettingsPage').then(module => ({ default: module.SettingsPage })));
const TermsPage = React.lazy(() => import('./pages/Terms/TermsPage').then(module => ({ default: module.TermsPage })));
const AdminPortalPage = React.lazy(() => import('./pages/Admin/AdminPortalPage').then(module => ({ default: module.AdminPortalPage })));
import { LoadingState } from './components/common/LoadingState';
import { InteractiveGridBackground } from './components/common/InteractiveGridBackground';
import { BottomNav } from './components/layout/BottomNav';
import { Footer } from './components/layout/Footer';
import { AdminInspectionBanner } from './components/layout/AdminInspectionBanner';
import { ScrollToTop } from './components/common/ScrollToTop';
import { ActivityTracker } from './components/common/ActivityTracker';
import { GlobalNotificationHost } from './components/common/NotificationModal';
import { InstallAppPrompt } from './components/common/InstallAppPrompt';
import { adminSheetService } from './services/adminSheetService';
import {
  getSafeRedirectPath,
  peekPostLoginRedirect,
  ROUTES,
  savePostLoginRedirect,
} from './utils/constants';

// Protected Route Guard
function PortalBackground() {
  const {pathname} = useLocation();
  return pathname === ROUTES.ADMIN ? null : <InteractiveGridBackground />;
}

function ConnectionStatus() {
  const [offline, setOffline] = React.useState(!navigator.onLine);
  React.useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener('offline', update);
    window.addEventListener('online', update);
    return () => {
      window.removeEventListener('offline', update);
      window.removeEventListener('online', update);
    };
  }, []);
  return offline ? <div role="status" className="fixed top-0 inset-x-0 z-[9999] bg-amber-100 text-amber-950 text-center text-sm py-2">Offline. Reconnect to refresh records or save changes.</div> : null;
}

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading, isPortalLocked, blockedInfo } = useAuth();
  const location = useLocation();

  if (isLoading) {
    const isFormLink = location.pathname === ROUTES.FORMS && new URLSearchParams(location.search).has('form');
    return (
      <div className="min-h-screen flex items-center justify-center bg-transparent">
        <LoadingState message={isFormLink ? 'Opening your form...' : 'Verifying student authorization...'} />
      </div>
    );
  }

  const isInspecting = localStorage.getItem('student_portal_admin_inspecting') === 'true';
  const isAdmin = adminSheetService.isAdminAuthenticated();

  const intendedPath = `${location.pathname}${location.search}${location.hash}`;
  const safeRedirect = getSafeRedirectPath(intendedPath);
  const loginRedirectTo =
    safeRedirect && location.pathname !== ROUTES.DASHBOARD
      ? `${ROUTES.LOGIN}?redirect=${encodeURIComponent(safeRedirect)}`
      : ROUTES.LOGIN;

  // If portal is locked and user is not an administrator / inspecting, redirect to login
  if (isPortalLocked && !isInspecting && !isAdmin) {
    if (safeRedirect && location.pathname !== ROUTES.DASHBOARD) {
      savePostLoginRedirect(safeRedirect);
    }
    return <Navigate to={loginRedirectTo} replace />;
  }

  if (!isAuthenticated && !blockedInfo) {
    if (safeRedirect && location.pathname !== ROUTES.DASHBOARD) {
      savePostLoginRedirect(safeRedirect);
    }
    return <Navigate to={loginRedirectTo} replace />;
  }

  return <>{children}</>;
};

// Section Visibility Guard (enforces Admin PortalSections live visibility)
const SectionRouteGuard: React.FC<{
  sectionKey: PortalSectionKey;
  title: string;
  children: React.ReactNode;
}> = ({ sectionKey, title, children }) => {
  const { getSectionStatus } = useAuth();
  const status = getSectionStatus(sectionKey);

  if (status !== 'enabled') {
    const isMaintenance = status === 'maintenance';
    return (
      <div className="flex-1 flex items-center justify-center p-4 pb-24">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-[#282A3A] bg-white/95 dark:bg-[#151621]/95 backdrop-blur-md p-6 sm:p-8 text-center shadow-card dark:shadow-card-dark space-y-4">
          <div
            className={`w-12 h-12 rounded-2xl border flex items-center justify-center mx-auto ${
              isMaintenance
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/40 text-amber-600 dark:text-amber-400'
                : 'bg-slate-100 dark:bg-[#1E202E] border-slate-200 dark:border-[#2C2E40] text-[#8048A8] dark:text-[#D1A7FF]'
            }`}
          >
            {isMaintenance ? <Wrench className="w-6 h-6" /> : <EyeOff className="w-6 h-6" />}
          </div>
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              {isMaintenance ? `${title} Under Maintenance` : `${title} is Unavailable`}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              {isMaintenance
                ? 'This section is currently under maintenance and temporarily locked by the administrator.'
                : 'This section has been temporarily hidden or disabled by the administrator.'}
            </p>
          </div>
          <Link
            to={ROUTES.DASHBOARD}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] text-white text-xs font-semibold shadow-sm transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Dashboard</span>
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

// Public Route Guard (prevents logged in users from seeing login again)
const PublicRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading, isPortalLocked } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-transparent">
        <LoadingState message="Loading portal..." />
      </div>
    );
  }

  const isInspecting = localStorage.getItem('student_portal_admin_inspecting') === 'true';
  const isAdmin = adminSheetService.isAdminAuthenticated();

  if (isAuthenticated && (!isPortalLocked || isInspecting || isAdmin)) {
    const queryRedirect = getSafeRedirectPath(new URLSearchParams(location.search).get('redirect'));
    const storedRedirect = peekPostLoginRedirect();
    return <Navigate to={queryRedirect || storedRedirect || ROUTES.DASHBOARD} replace />;
  }

  return <>{children}</>;
};

// Global Blocked User Handler Component
const GlobalBlockedUserHandler: React.FC = () => {
  const { blockedInfo, dismissBlockedAndLogout } = useAuth();
  const [countdown, setCountdown] = React.useState(5);
  const dismissRef = React.useRef(dismissBlockedAndLogout);
  dismissRef.current = dismissBlockedAndLogout;

  React.useEffect(() => {
    if (!blockedInfo) {
      setCountdown(5);
      return;
    }

    setCountdown(5);

    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          dismissRef.current();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [blockedInfo?.userId]);

  return (
    <BlockedAccountModal
      isOpen={Boolean(blockedInfo)}
      blockedUser={blockedInfo?.userId}
      studentName={blockedInfo?.studentName}
      reason={blockedInfo?.reason}
      secondsRemaining={countdown}
      onAcknowledge={dismissBlockedAndLogout}
    />
  );
};

function StandaloneAwareChrome({ children }: { children: React.ReactNode }) {
  const { pathname, search } = useLocation();
  const isStandaloneForm =
    pathname === ROUTES.FORMS && new URLSearchParams(search).has('form');
  if (isStandaloneForm) return null;
  return <>{children}</>;
}

export const App: React.FC = () => {
  return (
    <ThemeProvider>
      <AuthProvider>
        {/* Global Blocked User Alert Modal */}
        <GlobalBlockedUserHandler />

        <BrowserRouter future={{ v7_startTransition:true }}>
        <PortalBackground/>


        {/* Content Layer */}
        <div className="relative z-10 min-h-screen w-full max-w-full min-w-0 overflow-x-clip flex flex-col justify-between">
          <ConnectionStatus />
            {/* Automatically scroll to top on every page / route change */}
            <ScrollToTop />

            {/* Local-first student activity logger (syncs to Drive after 2 mins idle) */}
            <ActivityTracker />

            {/* Live Notification Toast & Notification Center Modal (skipped on standalone form links) */}
            <StandaloneAwareChrome>
              <GlobalNotificationHost />
            </StandaloneAwareChrome>

            {/* Admin Inspection Banner: Displays Back to Admin Dashboard button */}
            <StandaloneAwareChrome>
              <AdminInspectionBanner />
            </StandaloneAwareChrome>

            <div className="flex-1 flex flex-col w-full min-w-0">
              <React.Suspense fallback={<LoadingState message="Loading page…" />}><Routes>
                {/* Public Routes */}
                <Route
                  path={ROUTES.LOGIN}
                  element={
                    <PublicRoute>
                      <LoginPage />
                    </PublicRoute>
                  }
                />
                <Route path={ROUTES.TERMS} element={<TermsPage />} />
                <Route path={ROUTES.ADMIN} element={<AdminPortalPage />} />

                {/* Protected Routes */}
                <Route
                  path={ROUTES.DASHBOARD}
                  element={
                    <ProtectedRoute>
                      <DashboardPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path={ROUTES.MARKS}
                  element={
                    <ProtectedRoute>
                      <SectionRouteGuard sectionKey="marks" title="Semester Marks">
                        <MarksPage />
                      </SectionRouteGuard>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path={ROUTES.PROFILE}
                  element={
                    <ProtectedRoute>
                      <SectionRouteGuard sectionKey="profile" title="Profile">
                        <ProfilePage />
                      </SectionRouteGuard>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path={ROUTES.ATTENDANCE}
                  element={
                    <ProtectedRoute>
                      <SectionRouteGuard sectionKey="attendance" title="Attendance">
                        <AttendancePage />
                      </SectionRouteGuard>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path={ROUTES.EXAM_DATES}
                  element={
                    <ProtectedRoute>
                      <SectionRouteGuard sectionKey="exam_dates" title="Exam Dates">
                        <ExamDatesPage />
                      </SectionRouteGuard>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path={ROUTES.ACADEMIC_CALENDAR}
                  element={
                    <ProtectedRoute>
                      <SectionRouteGuard sectionKey="academic_calendar" title="Academic Calendar">
                        <AcademicCalendarPage />
                      </SectionRouteGuard>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path={ROUTES.EVENTS}
                  element={
                    <ProtectedRoute>
                      <SectionRouteGuard sectionKey="events" title="Events & Competitions">
                        <EventsPage />
                      </SectionRouteGuard>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path={ROUTES.FACULTY_DIRECTORY}
                  element={
                    <ProtectedRoute>
                      <SectionRouteGuard sectionKey="faculty_directory" title="Faculty Directory">
                        <FacultyDirectoryPage />
                      </SectionRouteGuard>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path={ROUTES.SEATING}
                  element={
                    <ProtectedRoute>
                      <SectionRouteGuard sectionKey="seating" title="Exam Seating">
                        <ExamSeatingPage />
                      </SectionRouteGuard>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path={ROUTES.ASSIGNMENTS}
                  element={
                    <ProtectedRoute>
                      <SectionRouteGuard sectionKey="assignments" title="Assignments & Deadlines">
                        <AssignmentsPage />
                      </SectionRouteGuard>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path={ROUTES.FORMS}
                  element={
                    <ProtectedRoute>
                      <SectionRouteGuard sectionKey="forms" title="Forms">
                        <FormsPage />
                      </SectionRouteGuard>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path={ROUTES.TIMETABLE}
                  element={
                    <ProtectedRoute>
                      <SectionRouteGuard sectionKey="timetable" title="Timetable">
                        <TimetablePage />
                      </SectionRouteGuard>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path={ROUTES.SEMESTER_DATA}
                  element={
                    <ProtectedRoute>
                      <SectionRouteGuard sectionKey="semester_data" title="Semester Data">
                        <SemesterDataPage />
                      </SectionRouteGuard>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path={ROUTES.STUDY_MATERIAL}
                  element={
                    <ProtectedRoute>
                      <SectionRouteGuard sectionKey="study_material" title="Study Material">
                        <StudyMaterialPage />
                      </SectionRouteGuard>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path={ROUTES.NOTICES}
                  element={
                    <ProtectedRoute>
                      <SectionRouteGuard sectionKey="notices" title="Notices">
                        <NoticesPage />
                      </SectionRouteGuard>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path={ROUTES.STATEMENT}
                  element={
                    <ProtectedRoute>
                      <SectionRouteGuard sectionKey="marks" title="Academic Grade Statement">
                        <StatementPage />
                      </SectionRouteGuard>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path={ROUTES.SETTINGS}
                  element={
                    <ProtectedRoute>
                      <SectionRouteGuard sectionKey="settings" title="Settings">
                        <SettingsPage />
                      </SectionRouteGuard>
                    </ProtectedRoute>
                  }
                />

                {/* Default Redirection */}
                <Route path="/" element={<Navigate to={ROUTES.LOGIN} replace />} />
                <Route path="*" element={<Navigate to={ROUTES.LOGIN} replace />} />
              </Routes></React.Suspense>
            </div>

            {/* Global Developer Attribution Footer Centered on All Pages */}
            <Footer />

            {/* Standalone App Install Prompt & Mobile Navigation Bar (skipped on standalone form links) */}
            <StandaloneAwareChrome>
              <InstallAppPrompt />
              <BottomNav />
            </StandaloneAwareChrome>
        </div>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
};

export default App;
