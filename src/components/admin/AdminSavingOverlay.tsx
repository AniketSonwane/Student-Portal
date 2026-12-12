import React from 'react';
import { RefreshCw } from 'lucide-react';

interface AdminSavingOverlayProps {
  isVisible: boolean;
  message?: string;
  subtext?: string;
}

export const AdminSavingOverlay: React.FC<AdminSavingOverlayProps> = ({
  isVisible,
  message = 'Saving changes...',
  subtext = 'Please wait while updates are applied.',
}) => {
  if (!isVisible) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/45 dark:bg-black/65 backdrop-blur-[2px]">
      <div className="bg-white dark:bg-[#12121A] border border-slate-200 dark:border-[#2B2B3B] rounded-2xl shadow-2xl px-6 py-5 flex items-center gap-3.5 max-w-xs w-full">
        <div className="w-10 h-10 rounded-xl bg-purple-50 dark:bg-purple-950/50 border border-purple-200 dark:border-purple-800/40 flex items-center justify-center flex-shrink-0">
          <RefreshCw className="w-5 h-5 animate-spin text-[#8048A8] dark:text-[#D1A7FF]" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-black text-slate-900 dark:text-white truncate">{message}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{subtext}</p>
        </div>
      </div>
    </div>
  );
};
