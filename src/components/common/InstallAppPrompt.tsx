import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Download, Share, X } from 'lucide-react';
import { pwaService } from '../../services/pwaService';
import { ROUTES } from '../../utils/constants';

export const InstallAppPrompt: React.FC = () => {
  const location = useLocation();
  const [, setTick] = useState(0);
  const [showIosGuide, setShowIosGuide] = useState(false);

  useEffect(() => {
    return pwaService.subscribe(() => setTick((t) => t + 1));
  }, []);

  if (location.pathname === ROUTES.STATEMENT || location.pathname === ROUTES.TERMS) {
    return null;
  }

  if (pwaService.isStandalone() || pwaService.isDismissedRecently()) {
    return null;
  }

  const canNativeInstall = pwaService.canPromptNativeInstall();
  const isIOS = pwaService.isIOS();

  if (!canNativeInstall && !isIOS) {
    return null;
  }

  const handleInstallClick = async () => {
    const res = await pwaService.triggerInstall();
    if (res === 'ios-guide') {
      setShowIosGuide(true);
    }
  };

  return (
    <div
      role="region"
      aria-label="Install Student Portal App"
      className="fixed bottom-[76px] md:bottom-5 left-3 right-3 md:left-auto md:right-5 md:w-[360px] z-40 no-print animate-fade-in"
    >
      <div className="rounded-2xl bg-white/95 dark:bg-[#111118]/95 border border-slate-200 dark:border-[#2A2A38] shadow-xl p-3.5 flex flex-col gap-2.5">
        <div className="flex items-center gap-3">
          <img
            src="/icon-192.png"
            alt="Student Portal Icon"
            className="w-10 h-10 rounded-xl shadow-sm flex-shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
              Install Student Portal
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {isIOS
                ? 'Add to Home Screen for full-screen app mode'
                : 'Open fast from your home screen like an app'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => pwaService.dismissPrompt()}
            aria-label="Dismiss install banner"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1E1E28] transition-colors flex-shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {showIosGuide || (isIOS && !canNativeInstall) ? (
          <div className="px-3 py-2 rounded-xl bg-purple-50 dark:bg-purple-950/30 border border-purple-200/80 dark:border-purple-800/40 text-[11px] text-slate-700 dark:text-slate-300 flex items-center gap-2">
            <Share className="w-3.5 h-3.5 text-[#8048A8] dark:text-[#D1A7FF] flex-shrink-0" />
            <span>
              Tap <strong>Share</strong> in Safari, then choose <strong>Add to Home Screen</strong>.
            </span>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => pwaService.dismissPrompt()}
              className="px-3 py-1.5 rounded-xl text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white transition-colors cursor-pointer"
            >
              Not now
            </button>
            <button
              type="button"
              onClick={handleInstallClick}
              className="px-3.5 py-1.5 rounded-xl bg-[#8048A8] hover:bg-[#6c3990] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Install App</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
