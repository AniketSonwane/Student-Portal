import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  Clock,
  ExternalLink,
  Mail,
  Phone,
  RefreshCw,
  Search,
  Trophy,
  X,
} from 'lucide-react';
import { ThemeToggle } from '../../components/common/ThemeToggle';
import { NotificationBell } from '../../components/common/NotificationBell';
import { Button } from '../../components/ui/Button';
import { LoadingState } from '../../components/common/LoadingState';
import { ROUTES } from '../../utils/constants';
import { activityService } from '../../services/activityService';
import { eventsService } from '../../services/eventsService';
import { PortalEventItem } from '../../types/events';
import { usePageScrollLock } from '../../utils/scrollLock';

type EventFilter = 'ALL' | 'UPCOMING' | 'PAST';

const parseLinks = (raw?: string): string[] => {
  if (!raw) return [];
  return raw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((url) => (/^https?:\/\//i.test(url) ? url : `https://${url}`));
};

const getContactHref = (raw: string): { href?: string; kind: 'email' | 'phone' | 'text' } => {
  const trimmed = raw.trim();
  const emailMatch = trimmed.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if (emailMatch) {
    return { href: `mailto:${emailMatch[0]}`, kind: 'email' };
  }
  const digits = trimmed.replace(/[^\d+]/g, '');
  if (digits.length >= 7) {
    return { href: `tel:${digits}`, kind: 'phone' };
  }
  return { kind: 'text' };
};

const getEventTimingBadge = (isoDate: string): { label: string; tone: string; isPast: boolean } => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return {
      label: 'Scheduled',
      tone: 'bg-purple-500/10 text-[#8048A8] dark:text-[#D1A7FF] border-purple-500/25',
      isPast: false,
    };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [y, m, d] = isoDate.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  target.setHours(0, 0, 0, 0);
  const diffDays = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays === 0) {
    return {
      label: 'Today',
      tone: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
      isPast: false,
    };
  }
  if (diffDays === 1) {
    return {
      label: 'Tomorrow',
      tone: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
      isPast: false,
    };
  }
  if (diffDays > 1) {
    return {
      label: `In ${diffDays}d`,
      tone: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/25',
      isPast: false,
    };
  }
  return {
    label: 'Ended',
    tone: 'bg-slate-200/70 dark:bg-[#1E202E] text-slate-500 dark:text-slate-400 border-slate-300/60 dark:border-[#2C2E40]',
    isPast: true,
  };
};

export const EventsPage: React.FC = () => {
  const navigate = useNavigate();

  const [events, setEvents] = useState<PortalEventItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<EventFilter>('ALL');
  const [selectedEvent, setSelectedEvent] = useState<PortalEventItem | null>(null);

  usePageScrollLock(Boolean(selectedEvent));

  useEffect(() => {
    activityService.trackPageOpen('Events & Competitions');
  }, []);

  const loadEvents = async (forceRefresh = false) => {
    if (forceRefresh) setIsRefreshing(true);
    else setIsLoading(true);
    try {
      const res = await eventsService.fetchEvents(forceRefresh);
      setEvents(res.success && res.data ? res.data : []);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadEvents(false);
  }, []);

  useEffect(() => {
    if (!selectedEvent) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedEvent(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedEvent]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((ev) => {
      const status = getEventTimingBadge(ev.date);
      if (filter === 'UPCOMING' && status.isPast) return false;
      if (filter === 'PAST' && !status.isPast) return false;
      if (!q) return true;
      return (
        ev.title.toLowerCase().includes(q) ||
        ev.description.toLowerCase().includes(q) ||
        ev.timing.toLowerCase().includes(q) ||
        ev.formattedDate.toLowerCase().includes(q) ||
        (ev.contact || '').toLowerCase().includes(q) ||
        (ev.link || '').toLowerCase().includes(q)
      );
    });
  }, [events, filter, searchQuery]);

  const upcomingCount = useMemo(
    () => events.filter((ev) => !getEventTimingBadge(ev.date).isPast).length,
    [events]
  );

  return (
    <div className="min-h-screen bg-transparent text-slate-900 dark:text-slate-100 flex flex-col justify-between transition-colors duration-200">
      {/* Top Navbar matching SemesterDataPage */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#000000]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#222228] px-3 sm:px-6 transition-colors duration-200">
        <div className="max-w-6xl mx-auto h-14 sm:h-[60px] flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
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
                <Trophy className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#F8D299]" />
              </div>
              <h1 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-tight truncate">
                Events &amp; Competitions
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => loadEvents(true)}
              disabled={isRefreshing}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-[#222228] hover:bg-slate-100 dark:hover:bg-[#16161B] text-slate-700 dark:text-slate-300 transition-colors flex items-center justify-center cursor-pointer disabled:opacity-60"
              title="Refresh Events"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#8048A8]' : ''}`} />
            </button>
            <NotificationBell />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto w-full px-3 sm:px-6 py-4 sm:py-6 pb-24 sm:pb-8 flex-1 space-y-5">
        {/* Search & Filter Toolbar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 sm:p-4 rounded-2xl border border-slate-200/90 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] shadow-[0_4px_20px_rgba(0,0,0,0.06)] dark:shadow-[0_8px_30px_rgba(0,0,0,0.5)]">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title, date, timing, description, contact..."
              className="w-full pl-8 pr-8 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2C2E40] bg-slate-50 dark:bg-[#1A1B28] text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#8048A8] transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            {(
              [
                { id: 'ALL', label: `All (${events.length})` },
                { id: 'UPCOMING', label: `Upcoming (${upcomingCount})` },
                { id: 'PAST', label: `Ended (${Math.max(0, events.length - upcomingCount)})` },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilter(chip.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  filter === chip.id
                    ? 'bg-[#8048A8] text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-[#1E202E] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#26293B]'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>

        {/* Loading */}
        {isLoading ? (
          <div className="py-12">
            <LoadingState message="Loading events & competitions..." />
          </div>
        ) : filteredEvents.length === 0 ? (
          <div className="p-8 sm:p-12 rounded-2xl border border-dashed border-slate-300 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] text-center max-w-xl mx-auto">
            <Trophy className="w-10 h-10 text-[#8048A8] dark:text-[#D1A7FF] mx-auto mb-3" />
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
              {searchQuery.trim() || filter !== 'ALL'
                ? 'No matching events or competitions'
                : 'No events or competitions listed yet'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {searchQuery.trim() || filter !== 'ALL'
                ? 'Try adjusting your search or filter.'
                : 'Upcoming college events, hackathons, and competitions will appear here.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4 animate-fade-in">
            {filteredEvents.map((ev) => {
              const badge = getEventTimingBadge(ev.date);
              const links = parseLinks(ev.link);
              const contactInfo = ev.contact ? getContactHref(ev.contact) : null;
              const isIso = /^\d{4}-\d{2}-\d{2}$/.test(ev.date);
              let monthShort = '';
              let dayNum = '';
              if (isIso) {
                const [y, m, d] = ev.date.split('-').map(Number);
                monthShort = new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short' });
                dayNum = String(d);
              }

              return (
                <article
                  key={ev.id}
                  onClick={() => {
                    activityService.trackItemOpen('Events & Competitions', `Opened: ${ev.title}`);
                    setSelectedEvent(ev);
                  }}
                  className="min-w-0 rounded-2xl border border-slate-200/90 dark:border-[#2A2B3D] bg-white dark:bg-[#151621] p-4 sm:p-5 shadow-[0_4px_20px_rgba(0,0,0,0.07),0_1px_3px_rgba(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgba(0,0,0,0.55)] dark:ring-1 dark:ring-white/[0.06] flex flex-col justify-between gap-3.5 hover:border-[#8048A8]/60 dark:hover:border-[#9D5BD2]/60 hover:-translate-y-0.5 transition-all cursor-pointer"
                >
                  <div className="space-y-3 min-w-0">
                    {/* Top Row: Date Tile + Title + Status */}
                    <div className="flex items-start gap-3">
                      <div className="w-12 h-12 rounded-xl bg-slate-900 dark:bg-[#1E202E] border border-slate-700/60 dark:border-[#2C2E40] flex flex-col items-center justify-center flex-shrink-0">
                        {isIso ? (
                          <>
                            <span className="text-[9px] font-bold uppercase tracking-wider text-[#F8D299]">
                              {monthShort}
                            </span>
                            <span className="text-base font-black text-white leading-none mt-0.5">
                              {dayNum}
                            </span>
                          </>
                        ) : (
                          <Calendar className="w-4 h-4 text-[#F8D299]" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-1.5 flex-wrap">
                          <span
                            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${badge.tone}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                        <h3 className="text-sm sm:text-[15px] font-bold text-slate-900 dark:text-white leading-snug break-words">
                          {ev.title}
                        </h3>
                      </div>
                    </div>

                    {/* Date & Timing Meta */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                        <Calendar className="w-3 h-3 text-[#8048A8] dark:text-[#D1A7FF]" />
                        {ev.formattedDate}
                        {ev.dayOfWeek ? ` (${ev.dayOfWeek})` : ''}
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium">
                        <Clock className="w-3 h-3 text-amber-500" />
                        {ev.timing}
                      </span>
                    </div>

                    {/* Description */}
                    {ev.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3 whitespace-pre-line">
                        {ev.description}
                      </p>
                    )}
                  </div>

                  {/* Optional Links & Contact Footer */}
                  {(links.length > 0 || ev.contact) && (
                    <div
                      className="pt-3 border-t border-slate-100 dark:border-[#222434] flex flex-wrap items-center justify-between gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        {links.map((href, idx) => (
                          <a
                            key={href + idx}
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#8048A8] hover:bg-[#6e3796] text-white text-[11px] font-bold transition-colors"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>{links.length > 1 ? `Link ${idx + 1}` : 'Open Link'}</span>
                          </a>
                        ))}
                      </div>

                      {ev.contact && contactInfo && (
                        contactInfo.href ? (
                          <a
                            href={contactInfo.href}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-[#8048A8] dark:hover:text-[#D1A7FF] truncate max-w-full"
                          >
                            {contactInfo.kind === 'email' ? (
                              <Mail className="w-3 h-3 flex-shrink-0 text-[#8048A8] dark:text-[#D1A7FF]" />
                            ) : (
                              <Phone className="w-3 h-3 flex-shrink-0 text-emerald-500" />
                            )}
                            <span className="truncate">{ev.contact}</span>
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate max-w-full">
                            <Phone className="w-3 h-3 flex-shrink-0 text-emerald-500" />
                            <span className="truncate">{ev.contact}</span>
                          </span>
                        )
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Event Detail Modal */}
      {selectedEvent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/55 dark:bg-black/75 backdrop-blur-[3px]"
          onClick={() => setSelectedEvent(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[86dvh] bg-white dark:bg-[#0E0E14] border border-slate-200 dark:border-[#262632] rounded-2xl sm:rounded-3xl shadow-2xl p-5 sm:p-6 flex flex-col gap-4 overflow-hidden animate-modal-in"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <span
                  className={`inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${getEventTimingBadge(selectedEvent.date).tone}`}
                >
                  {getEventTimingBadge(selectedEvent.date).label}
                </span>
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
                  {selectedEvent.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="p-1.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1E1E28] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#161620] border border-slate-200/80 dark:border-[#242432] rounded-xl p-3">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Calendar className="w-3.5 h-3.5 text-[#8048A8] dark:text-[#D1A7FF]" />
                {selectedEvent.formattedDate}
                {selectedEvent.dayOfWeek ? ` (${selectedEvent.dayOfWeek})` : ''}
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Clock className="w-3.5 h-3.5 text-amber-500" />
                {selectedEvent.timing}
              </span>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 pr-1">
              {selectedEvent.description ? (
                <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                  {selectedEvent.description}
                </p>
              ) : (
                <p className="text-xs text-slate-400 dark:text-zinc-500 italic">
                  No additional description provided.
                </p>
              )}

              {selectedEvent.contact && (
                <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/40 text-xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 block mb-0.5">
                    Contact
                  </span>
                  {(() => {
                    const info = getContactHref(selectedEvent.contact);
                    return info.href ? (
                      <a
                        href={info.href}
                        className="font-semibold text-slate-800 dark:text-emerald-200 hover:underline break-all"
                      >
                        {selectedEvent.contact}
                      </a>
                    ) : (
                      <span className="font-semibold text-slate-800 dark:text-emerald-200 break-words">
                        {selectedEvent.contact}
                      </span>
                    );
                  })()}
                </div>
              )}

              {parseLinks(selectedEvent.link).length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {parseLinks(selectedEvent.link).map((href, idx) => (
                    <a
                      key={href + idx}
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#8048A8] hover:bg-[#6e3796] text-white text-xs font-bold shadow-xs transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>
                        {parseLinks(selectedEvent.link).length > 1
                          ? `Open Link ${idx + 1}`
                          : 'Open Registration / Info Link'}
                      </span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default EventsPage;
