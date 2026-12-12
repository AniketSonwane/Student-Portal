import React from 'react';
import { Sun, Moon } from 'lucide-react';
import { useTheme } from '../../hooks/useTheme';

export const ThemeToggle: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={(e) => toggleTheme(e)}
      id="theme-toggle-btn"
      aria-label={`Switch to ${isDark ? 'light' : 'dark'} mode`}
      className={`group relative p-2.5 rounded-lg border transition-all duration-500 ease-out active:scale-90
        bg-white/90 dark:bg-[#121216]/90 hover:bg-slate-100 dark:hover:bg-[#1A1A22] 
        border-slate-200 dark:border-[#26262E] text-slate-700 dark:text-slate-200 
        shadow-sm focus:outline-none focus:ring-2 focus:ring-[#8048A8]/60 touch-manipulation ${className}`}
      title={`Switch to ${isDark ? 'light' : 'dark'} mode`}
    >
      <span className="relative block w-4 h-4">
        <Sun
          className={`w-4 h-4 text-[#F8D299] absolute inset-0 transition-all duration-500 ease-out ${
            isDark
              ? 'opacity-100 rotate-0 scale-100 group-hover:rotate-45'
              : 'opacity-0 -rotate-90 scale-50 pointer-events-none'
          }`}
        />
        <Moon
          className={`w-4 h-4 text-[#8048A8] absolute inset-0 transition-all duration-500 ease-out ${
            !isDark
              ? 'opacity-100 rotate-0 scale-100 group-hover:-rotate-12'
              : 'opacity-0 rotate-90 scale-50 pointer-events-none'
          }`}
        />
      </span>
    </button>
  );
};
