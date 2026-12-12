import React from 'react';

export interface SemesterSelectorProps {
  currentSemester: number;
  availableSemesters?: number[];
  onSelectSemester: (sem: number) => void;
  badgeText?: string;
  label?: string;
  className?: string;
}

export const SemesterSelector: React.FC<SemesterSelectorProps> = ({
  currentSemester,
  availableSemesters = [1, 2, 3, 4, 5, 6, 7, 8],
  onSelectSemester,
  badgeText,
  label = 'Select Semester',
  className = '',
}) => {
  // Display all configured semesters (defaults to Sem 1–8)
  const displaySemesters =
    availableSemesters && availableSemesters.length > 0
      ? availableSemesters
      : [1, 2, 3, 4, 5, 6, 7, 8];

  const compactLabels = displaySemesters.length > 4;

  return (
    <div
      className={`rounded-2xl border border-slate-200 dark:border-[#2A2B3C] bg-white dark:bg-[#151621] p-3.5 sm:p-5 shadow-[0_4px_20px_rgba(0,0,0,0.08),0_1px_3px_rgba(0,0,0,0.05)] dark:shadow-[0_8px_30px_rgba(0,0,0,0.6)] dark:ring-1 dark:ring-white/[0.07] transition-all ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
        {/* Left: Label + Optional Badge */}
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {label}
          </span>
          {badgeText && (
            <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-[#1E202E] text-slate-600 dark:text-slate-300 font-medium whitespace-nowrap">
              {badgeText}
            </span>
          )}
        </div>

        {/* Right: Semester Pills (Sem 1 .. Sem 8) */}
        <div className="w-full sm:w-auto min-w-0 flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar p-1 rounded-xl bg-slate-100/90 dark:bg-[#1A1B28] border border-slate-200/80 dark:border-[#2C2E40]">
          {displaySemesters.map((sem) => {
            const isSelected = currentSemester === sem;
            return (
              <button
                key={sem}
                type="button"
                onClick={() => onSelectSemester(sem)}
                className={`flex-shrink-0 px-2.5 sm:px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold transition-all duration-200 ease-out touch-manipulation whitespace-nowrap active:scale-95 ${
                  isSelected
                     ? 'bg-slate-900 text-white dark:bg-white dark:text-black shadow-sm ring-1 ring-slate-400 dark:ring-white/20 scale-[1.02]'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white dark:hover:bg-[#222436] hover:shadow-xs'
                }`}
                title={`Semester ${sem}`}
              >
                {compactLabels ? `Sem ${sem}` : `Semester ${sem}`}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
