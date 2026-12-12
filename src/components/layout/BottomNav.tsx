import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { User, Clock, LayoutDashboard, Bell, Settings } from 'lucide-react';
import { ROUTES } from '../../utils/constants';
import { useAuth } from '../../hooks/useAuth';

export const BottomNav: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, getSectionStatus } = useAuth();

  // Hide on Admin Portal and printable Statement view
  if (!isAuthenticated || location.pathname === ROUTES.ADMIN || location.pathname === ROUTES.STATEMENT) return null;

  const isProfile = location.pathname === ROUTES.PROFILE;
  const isTimetable = location.pathname === ROUTES.TIMETABLE;
  const isDashboard = location.pathname === ROUTES.DASHBOARD;
  const isNotices = location.pathname === ROUTES.NOTICES;
  const isSettings = location.pathname === ROUTES.SETTINGS;

  const profileStatus = getSectionStatus('profile');
  const timetableStatus = getSectionStatus('timetable');
  const noticesStatus = getSectionStatus('notices');
  const settingsStatus = getSectionStatus('settings');

  return (
    <nav
      aria-label="Mobile Navigation"
      className="fixed bottom-0 inset-x-0 z-40 md:hidden bg-white/95 dark:bg-[#09090D]/95 backdrop-blur-xl border-t border-slate-200/90 dark:border-[#202028] px-2 pt-2 pb-[max(0.6rem,env(safe-area-inset-bottom))] shadow-lg transition-colors duration-200"
    >
      <div className="flex items-center justify-around max-w-md mx-auto">
        {/* 1. Profile Tab */}
        {profileStatus !== 'disabled' && (
          <button
            type="button"
            disabled={profileStatus === 'maintenance'}
            onClick={profileStatus === 'enabled' ? () => navigate(ROUTES.PROFILE) : undefined}
            title={profileStatus === 'maintenance' ? 'Profile is under maintenance' : undefined}
            className={`flex flex-col items-center justify-center py-1 px-2.5 rounded-xl transition-all duration-150 touch-manipulation ${
              profileStatus === 'maintenance'
                ? 'text-amber-600/60 dark:text-amber-400/60 opacity-60 cursor-not-allowed'
                : isProfile
                ? 'text-[#8048A8] dark:text-[#D1A7FF] font-semibold active:scale-95'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white active:scale-95'
            }`}
          >
            <div className="relative">
              <User className="w-5 h-5" />
              {profileStatus === 'maintenance' ? (
                <span className="absolute -top-0.5 -right-1 w-1.5 h-1.5 rounded-full bg-amber-500" />
              ) : isProfile ? (
                <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[#8048A8] dark:bg-[#D1A7FF]" />
              ) : null}
            </div>
            <span className="text-[10px] mt-1 tracking-tight">Profile</span>
          </button>
        )}

        {/* 2. Timetable Tab */}
        {timetableStatus !== 'disabled' && (
          <button
            type="button"
            disabled={timetableStatus === 'maintenance'}
            onClick={timetableStatus === 'enabled' ? () => navigate(ROUTES.TIMETABLE) : undefined}
            title={timetableStatus === 'maintenance' ? 'Timetable is under maintenance' : undefined}
            className={`flex flex-col items-center justify-center py-1 px-2 rounded-xl transition-all duration-150 touch-manipulation ${
              timetableStatus === 'maintenance'
                ? 'text-amber-600/60 dark:text-amber-400/60 opacity-60 cursor-not-allowed'
                : isTimetable
                ? 'text-[#8048A8] dark:text-[#D1A7FF] font-semibold active:scale-95'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white active:scale-95'
            }`}
          >
            <div className="relative">
              <Clock className="w-5 h-5" />
              {timetableStatus === 'maintenance' ? (
                <span className="absolute -top-0.5 -right-1 w-1.5 h-1.5 rounded-full bg-amber-500" />
              ) : isTimetable ? (
                <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[#8048A8] dark:bg-[#D1A7FF]" />
              ) : null}
            </div>
            <span className="text-[10px] mt-1 tracking-tight">Timetable</span>
          </button>
        )}

        {/* 3. Home (Dashboard) Tab */}
        <button
          type="button"
          onClick={() => navigate(ROUTES.DASHBOARD)}
          className={`flex flex-col items-center justify-center py-1 px-2 rounded-xl transition-all duration-150 touch-manipulation active:scale-95 ${
            isDashboard
              ? 'text-[#8048A8] dark:text-[#D1A7FF] font-semibold'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <div className="relative">
            <LayoutDashboard className="w-5 h-5" />
            {isDashboard && (
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[#8048A8] dark:bg-[#D1A7FF]" />
            )}
          </div>
          <span className="text-[10px] mt-1 tracking-tight">Home</span>
        </button>

        {/* 4. Notices Tab */}
        {noticesStatus !== 'disabled' && (
          <button
            type="button"
            disabled={noticesStatus === 'maintenance'}
            onClick={noticesStatus === 'enabled' ? () => navigate(ROUTES.NOTICES) : undefined}
            title={noticesStatus === 'maintenance' ? 'Notices is under maintenance' : undefined}
            className={`flex flex-col items-center justify-center py-1 px-2 rounded-xl transition-all duration-150 touch-manipulation ${
              noticesStatus === 'maintenance'
                ? 'text-amber-600/60 dark:text-amber-400/60 opacity-60 cursor-not-allowed'
                : isNotices
                ? 'text-[#8048A8] dark:text-[#D1A7FF] font-semibold active:scale-95'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white active:scale-95'
            }`}
          >
            <div className="relative">
              <Bell className="w-5 h-5" />
              {noticesStatus === 'maintenance' ? (
                <span className="absolute -top-0.5 -right-1 w-1.5 h-1.5 rounded-full bg-amber-500" />
              ) : isNotices ? (
                <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[#8048A8] dark:bg-[#D1A7FF]" />
              ) : null}
            </div>
            <span className="text-[10px] mt-1 tracking-tight">Notices</span>
          </button>
        )}

        {/* 5. Settings Tab */}
        {settingsStatus !== 'disabled' && (
          <button
            type="button"
            disabled={settingsStatus === 'maintenance'}
            onClick={settingsStatus === 'enabled' ? () => navigate(ROUTES.SETTINGS) : undefined}
            title={settingsStatus === 'maintenance' ? 'Settings is under maintenance' : undefined}
            className={`flex flex-col items-center justify-center py-1 px-2.5 rounded-xl transition-all duration-150 touch-manipulation ${
              settingsStatus === 'maintenance'
                ? 'text-amber-600/60 dark:text-amber-400/60 opacity-60 cursor-not-allowed'
                : isSettings
                ? 'text-[#8048A8] dark:text-[#D1A7FF] font-semibold active:scale-95'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white active:scale-95'
            }`}
          >
            <div className="relative">
              <Settings className="w-5 h-5" />
              {settingsStatus === 'maintenance' ? (
                <span className="absolute -top-0.5 -right-1 w-1.5 h-1.5 rounded-full bg-amber-500" />
              ) : isSettings ? (
                <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[#8048A8] dark:bg-[#D1A7FF]" />
              ) : null}
            </div>
            <span className="text-[10px] mt-1 tracking-tight">Settings</span>
          </button>
        )}
      </div>
    </nav>
  );
};
