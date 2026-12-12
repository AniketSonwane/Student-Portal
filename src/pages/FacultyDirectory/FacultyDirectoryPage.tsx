import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Copy,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { SemesterSelector } from '../../components/marks/SemesterSelector';
import { ALL_SEMESTERS } from '../../config/sheetsConfig';
import { ThemeToggle } from '../../components/common/ThemeToggle';
import { NotificationBell } from '../../components/common/NotificationBell';
import { Button } from '../../components/ui/Button';
import { LoadingState } from '../../components/common/LoadingState';
import { ROUTES } from '../../utils/constants';
import { activityService } from '../../services/activityService';
import { facultyService } from '../../services/facultyService';
import { FacultyMember } from '../../types/faculty';

const getInitials = (name: string): string => {
  const parts = String(name || '')
    .replace(/^(prof\.|dr\.|mr\.|ms\.|mrs\.)\s+/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'F';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

export const FacultyDirectoryPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [selectedSemester, setSelectedSemester] = useState<number>(() => {
    return user?.current_semester || 3;
  });

  const availableSemesters = ALL_SEMESTERS;

  const [faculty, setFaculty] = useState<FacultyMember[]>(() =>
    facultyService.getCachedFaculty(selectedSemester) || []
  );
  const [isLoading, setIsLoading] = useState<boolean>(
    () => !facultyService.hasCachedFaculty(selectedSemester)
  );
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedBatch, setSelectedBatch] = useState<string>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadFaculty = async (sem: number, forceRefresh: boolean = false) => {
    if (!forceRefresh) {
      const cached = facultyService.getCachedFaculty(sem);
      if (cached) {
        setFaculty(cached);
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }
    }

    if (forceRefresh) setIsRefreshing(true);
    else if (faculty.length === 0) setIsLoading(true);

    try {
      const res = await facultyService.fetchSemesterFaculty(sem, forceRefresh);
      setFaculty(res.success && res.data ? res.data : []);
    } catch (err) {
      console.warn('Failed to load faculty directory:', err);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    setSelectedBatch('ALL');
    void loadFaculty(selectedSemester, false);
  }, [selectedSemester]);

  useEffect(() => {
    if (searchQuery.trim()) {
      activityService.trackSearch('Faculty Directory', searchQuery);
    }
  }, [searchQuery]);

  const batchOptions = useMemo(() => {
    const set = new Set<string>();
    faculty.forEach((f) => {
      const b = f.batch.trim();
      if (b) set.add(b);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [faculty]);

  const filteredFaculty = useMemo(() => {
    let list = faculty;
    if (selectedBatch !== 'ALL') {
      list = list.filter((f) => f.batch.trim().toLowerCase() === selectedBatch.toLowerCase());
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;

    return list.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.subject.toLowerCase().includes(q) ||
        f.contactNumber.toLowerCase().includes(q) ||
        f.seatingRoom.toLowerCase().includes(q) ||
        f.batch.toLowerCase().includes(q)
    );
  }, [faculty, selectedBatch, searchQuery]);

  const handleCopyContact = async (member: FacultyMember) => {
    if (!member.contactNumber) return;
    try {
      await navigator.clipboard.writeText(member.contactNumber);
      setCopiedId(member.id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === member.id ? null : prev));
      }, 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <div className="min-h-screen bg-transparent text-slate-900 dark:text-slate-100 flex flex-col justify-between transition-colors duration-200">
      {/* Top Sticky Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#000000]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#222228] px-3 sm:px-6 transition-colors duration-200">
        <div className="max-w-6xl mx-auto h-14 sm:h-[60px] flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-1.5 sm:gap-3 flex-shrink-0 min-w-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate(ROUTES.DASHBOARD)}
              leftIcon={<ArrowLeft className="w-4 h-4" />}
              className="hidden sm:inline-flex px-2 sm:px-3 text-xs flex-shrink-0 min-h-[36px]"
            >
              <span>Dashboard</span>
            </Button>
            <div className="hidden sm:block h-4 w-px bg-slate-200 dark:bg-zinc-800 flex-shrink-0" />

            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-slate-900 dark:bg-[#16161B] border border-slate-700/50 dark:border-[#8048A8]/40 flex items-center justify-center text-[#F8D299] shadow-sm flex-shrink-0">
                <UserCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#F8D299]" />
              </div>
              <div>
                <h1 className="hidden lg:block text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-tight truncate">
                  Faculty Directory
                </h1>
              </div>
            </div>
          </div>

          {/* Search Bar */}
          <div className="relative flex-1 min-w-0 max-w-xs sm:max-w-md mx-1 sm:mx-3">
            <div className="relative flex items-center min-w-0">
              <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400 dark:text-zinc-400 absolute left-3 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, subject, room, batch..."
                className="w-full min-w-0 pl-8 sm:pl-9 pr-8 py-1.5 sm:py-2 text-xs sm:text-sm rounded-full bg-slate-50 dark:bg-[#151621] border border-slate-200 dark:border-[#282A3A] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#8048A8]/40 focus:border-[#8048A8] transition-all shadow-sm"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 p-0.5 rounded-full hover:bg-slate-200 dark:hover:bg-zinc-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => void loadFaculty(selectedSemester, true)}
              disabled={isRefreshing}
              className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl border border-slate-200 dark:border-[#282A3A] hover:bg-slate-100 dark:hover:bg-[#1E202E] text-slate-700 dark:text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
              title="Refresh faculty directory"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#8048A8]' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <NotificationBell />
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto w-full px-3 sm:px-6 py-4 sm:py-6 pb-24 sm:pb-8 flex-1 space-y-4 sm:space-y-5">
        <SemesterSelector
          currentSemester={selectedSemester}
          availableSemesters={availableSemesters}
          onSelectSemester={(sem) => {
            if (sem !== selectedSemester) {
              activityService.trackItemOpen('Faculty Directory', `Switched to Semester ${sem}`);
            }
            setSelectedSemester(sem);
          }}
          label="SELECT SEMESTER"
          badgeText={`${faculty.length} Faculty in Sem ${selectedSemester}`}
        />

        {/* Batch Filter Pills (shown when batches exist in the sheet) */}
        {batchOptions.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            <button
              type="button"
              onClick={() => setSelectedBatch('ALL')}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                selectedBatch === 'ALL'
                  ? 'bg-[#8048A8] text-white border-[#8048A8] shadow-xs'
                  : 'bg-white dark:bg-[#151621] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#282A3A] hover:border-[#8048A8]/50'
              }`}
            >
              All Batches ({faculty.length})
            </button>
            {batchOptions.map((b) => {
              const active = selectedBatch.toLowerCase() === b.toLowerCase();
              const count = faculty.filter((f) => f.batch.trim().toLowerCase() === b.toLowerCase()).length;
              return (
                <button
                  key={b}
                  type="button"
                  onClick={() => setSelectedBatch(b)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#8048A8] text-white border-[#8048A8] shadow-xs'
                      : 'bg-white dark:bg-[#151621] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#282A3A] hover:border-[#8048A8]/50'
                  }`}
                >
                  {b} ({count})
                </button>
              );
            })}
          </div>
        )}

        {isLoading ? (
          <div className="py-20 flex justify-center">
            <LoadingState message={`Loading Semester ${selectedSemester} faculty directory...`} />
          </div>
        ) : faculty.length === 0 ? (
          <div className="p-8 sm:p-12 rounded-2xl border border-dashed border-slate-300 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] shadow-[0_4px_20px_rgba(0,0,0,0.08)] dark:shadow-[0_8px_30px_rgba(0,0,0,0.6)] dark:ring-1 dark:ring-white/[0.07] text-center max-w-xl mx-auto">
            <div className="w-14 h-14 rounded-2xl bg-slate-100 dark:bg-[#1E202E] border border-slate-200 dark:border-[#2C2E40] flex items-center justify-center mx-auto mb-3">
              <UserCheck className="w-7 h-7 text-[#8048A8] dark:text-[#D1A7FF]" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1">
              No faculty listed for Semester {selectedSemester}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Faculty contacts and seating rooms for Semester {selectedSemester} will appear here once added.
            </p>
          </div>
        ) : filteredFaculty.length === 0 ? (
          <div className="p-8 sm:p-12 rounded-2xl border border-dashed border-slate-300 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] shadow-[0_4px_20px_rgba(0,0,0,0.08)] dark:shadow-[0_8px_30px_rgba(0,0,0,0.6)] dark:ring-1 dark:ring-white/[0.07] text-center max-w-xl mx-auto">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-[#1E202E] border border-slate-200 dark:border-[#2C2E40] flex items-center justify-center mx-auto mb-3">
              <Search className="w-6 h-6 text-[#8048A8] dark:text-[#D1A7FF]" />
            </div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1">
              No matching faculty found
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mb-4">
              No faculty entries matched &ldquo;{searchQuery || selectedBatch}&rdquo; in Semester {selectedSemester}.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedBatch('ALL');
              }}
              className="px-4 py-2 rounded-xl bg-[#8048A8] hover:bg-[#6c3990] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shadow-sm cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Reset Filters</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
            {filteredFaculty.map((member) => {
              const telHref = member.contactNumber
                ? `tel:${member.contactNumber.replace(/[^+\d]/g, '')}`
                : '';

              return (
                <div
                  key={member.id}
                  className="bg-white/95 dark:bg-[#0D0D12]/95 border border-slate-200/90 dark:border-[#22222B] rounded-2xl p-4 sm:p-5 shadow-card dark:shadow-card-dark hover:border-[#8048A8]/50 dark:hover:border-[#8048A8]/60 transition-all flex flex-col justify-between gap-3.5"
                >
                  {/* Top: Avatar + Name + Batch Pill */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-purple-50 dark:bg-purple-950/50 border border-purple-200/80 dark:border-purple-800/40 text-[#8048A8] dark:text-[#D1A7FF] font-extrabold text-xs flex items-center justify-center flex-shrink-0">
                        {getInitials(member.name)}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-[15px] font-bold text-slate-900 dark:text-white leading-snug break-words">
                          {member.name || 'Faculty Member'}
                        </h3>
                        {member.subject && (
                          <div className="flex items-center gap-1.5 mt-0.5 text-xs font-semibold text-[#8048A8] dark:text-[#D1A7FF]">
                            <BookOpen className="w-3.5 h-3.5 flex-shrink-0" />
                            <span className="break-words">{member.subject}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {member.batch && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/40 whitespace-nowrap flex-shrink-0">
                        <Users className="w-2.5 h-2.5" />
                        <span>{member.batch}</span>
                      </span>
                    )}
                  </div>

                  {/* Details: Seating Room & Contact */}
                  <div className="pt-3 border-t border-slate-100 dark:border-[#1D1D26] space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-emerald-500 flex-shrink-0" />
                        <span>Seating Room</span>
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200 text-right">
                        {member.seatingRoom || '—'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-blue-500 flex-shrink-0" />
                        <span>Contact</span>
                      </span>

                      {member.contactNumber ? (
                        <div className="flex items-center gap-1.5">
                          <a
                            href={telHref}
                            onClick={() =>
                              activityService.trackItemOpen(
                                'Faculty Directory',
                                `Called ${member.name} (${member.subject})`
                              )
                            }
                            className="font-mono font-semibold text-slate-800 dark:text-slate-100 hover:text-[#8048A8] dark:hover:text-[#D1A7FF] underline-offset-2 hover:underline"
                          >
                            {member.contactNumber}
                          </a>
                          <button
                            type="button"
                            onClick={() => void handleCopyContact(member)}
                            className="p-1 rounded-lg border border-slate-200 dark:border-[#2A2A36] hover:bg-slate-100 dark:hover:bg-[#1C1C28] text-slate-500 dark:text-slate-400 transition-colors cursor-pointer"
                            title="Copy contact number"
                          >
                            {copiedId === member.id ? (
                              <Check className="w-3 h-3 text-emerald-500" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      ) : (
                        <span className="font-semibold text-slate-400">—</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
};

export default FacultyDirectoryPage;
