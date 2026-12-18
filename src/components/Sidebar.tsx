import {
  BookOpen,
  Clapperboard,
  Download,
  Heart,
  Home,
  Play,
  Puzzle,
  Search,
  Settings,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useWatchTogether } from '../context/WatchTogetherContext';
import type { NavTab } from '../types/cloudstream';
import { formatDuration } from '../utils/format';
import { ProxiedImage } from './ProxiedImage';

interface NavItem {
  id: NavTab;
  label: string;
  icon: typeof Home;
}

const PRIMARY_NAV: NavItem[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'library', label: 'Favorites', icon: Heart },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'watch_together', label: 'Watch Together', icon: Users },
  { id: 'extensions', label: 'Extensions', icon: Puzzle },
  { id: 'downloads', label: 'Downloads', icon: Download },
];

const SECONDARY_NAV: NavItem[] = [
  { id: 'guide', label: 'Guide & Help', icon: BookOpen },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function BrandEmblem() {
  return (
    <svg viewBox="0 0 28 24" className="h-7 w-7" fill="currentColor">
      <rect x="2" y="2" width="11" height="20" rx="3.2" />
      <circle cx="5.2" cy="6.2" r="1.1" fill="#14171C" />
      <circle cx="5.2" cy="12" r="1.1" fill="#14171C" />
      <circle cx="5.2" cy="17.8" r="1.1" fill="#14171C" />
      <circle cx="9.8" cy="6.2" r="1.1" fill="#14171C" />
      <circle cx="9.8" cy="17.8" r="1.1" fill="#14171C" />
      <rect x="15" y="4.5" width="11" height="15" rx="3" opacity="0.92" />
      <polygon points="18.8,9.2 23.2,12 18.8,14.8" fill="#14171C" />
    </svg>
  );
}

export function Sidebar() {
  const {
    activeTab,
    setActiveTab,
    selectedMedia,
    settings,
    sidebarMode,
    uiLayout,
    watchHistory,
    openResumeModal,
  } = useApp();
  const { connected: partyConnected, participants } = useWatchTogether();

  if (uiLayout === 'topbar' || uiLayout === 'bento') {
    return null;
  }

  const handleNav = (id: NavTab) => {
    setActiveTab(id);
  };

  if (uiLayout === 'dock') {
    const latestResume = watchHistory[0];

    return (
      <aside
        aria-label="Floating navigation dock"
        className="my-3 ml-3 flex w-[68px] shrink-0 flex-col items-center justify-between rounded-3xl border border-white/[0.08] bg-[var(--bg-sidebar)] py-4 shadow-2xl select-none"
      >
        <div className="flex w-full flex-col items-center gap-4">
          <button
            type="button"
            onClick={() => handleNav('home')}
            title="CloudStream Desktop"
            className="group flex h-10 w-10 items-center justify-center rounded-2xl text-[var(--accent-brand)] transition-transform hover:scale-105 focus:outline-none"
          >
            <BrandEmblem />
          </button>

          <nav className="flex w-full flex-col items-center gap-1.5 px-2">
            {PRIMARY_NAV.map(({ id, label, icon: Icon }) => {
              const isActive = activeTab === id && !selectedMedia;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleNav(id)}
                  title={label}
                  aria-label={label}
                  className={`group relative flex h-11 w-11 items-center justify-center rounded-2xl transition-all ${
                    isActive
                      ? 'bg-[var(--accent-brand-soft)] text-[var(--accent-brand)]'
                      : 'text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute -left-2 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-[var(--accent-brand)]"
                    />
                  )}
                  <Icon className="h-[19px] w-[19px] shrink-0" />
                  {id === 'watch_together' && partyConnected && (
                    <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-emerald-400 ring-2 ring-[var(--bg-sidebar)]" />
                  )}
                  <span className="pointer-events-none absolute left-[calc(100%+12px)] z-50 whitespace-nowrap rounded-xl border border-white/10 bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] opacity-0 shadow-xl transition-opacity group-hover:opacity-100">
                    {label}
                  </span>
                </button>
              );
            })}

            <div className="my-1.5 w-8 border-t border-white/[0.07]" />

            {SECONDARY_NAV.map(({ id, label, icon: Icon }) => {
              const isActive = activeTab === id && !selectedMedia;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleNav(id)}
                  title={label}
                  aria-label={label}
                  className={`group relative flex h-11 w-11 items-center justify-center rounded-2xl transition-all ${
                    isActive
                      ? 'bg-[var(--accent-brand-soft)] text-[var(--accent-brand)]'
                      : 'text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute -left-2 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-[var(--accent-brand)]"
                    />
                  )}
                  <Icon className="h-[19px] w-[19px] shrink-0" />
                  <span className="pointer-events-none absolute left-[calc(100%+12px)] z-50 whitespace-nowrap rounded-xl border border-white/10 bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] opacity-0 shadow-xl transition-opacity group-hover:opacity-100">
                    {label}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {latestResume ? (
          <button
            type="button"
            onClick={() => openResumeModal(latestResume)}
            title={`Resume ${latestResume.title}`}
            className="keep-dark-overlay group relative h-11 w-11 overflow-hidden rounded-2xl border border-white/15 bg-[var(--bg-control)] shadow-lg transition-transform hover:scale-105"
          >
            <ProxiedImage
              src={latestResume.posterUrl}
              alt={latestResume.title}
              className="h-full w-full object-cover opacity-85"
            />
            <span className="absolute inset-0 flex items-center justify-center bg-black/40">
              <Play className="h-3.5 w-3.5 fill-current text-white" />
            </span>
          </button>
        ) : (
          <div className="h-2" />
        )}
      </aside>
    );
  }

  if (sidebarMode === 'hidden') return null;
  const compact = sidebarMode === 'compact';
  const showContinue = settings.showContinueWatchingInSidebar && !compact;

  return (
    <aside
      className={`flex shrink-0 flex-col border-r border-white/[0.05] bg-[var(--bg-sidebar)] select-none transition-all duration-200 ${
        compact ? 'w-[76px] items-center px-2 py-5' : 'w-[244px] px-5 py-6'
      }`}
    >
      {/* Brand Header: Warm amber twin-reel emblem + CloudStream wordmark */}
      <button
        type="button"
        onClick={() => handleNav('home')}
        title="CloudStream Desktop"
        className={`group mb-7 flex items-center gap-3 text-left focus:outline-none ${
          compact ? 'justify-center' : 'px-1'
        }`}
      >
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--accent-brand)] transition-transform group-hover:scale-105">
          <BrandEmblem />
        </div>
        {!compact && (
          <span className="text-[18px] font-bold tracking-tight text-white">
            CloudStream
          </span>
        )}
      </button>

      {/* Primary Navigation */}
      <nav className="flex flex-col gap-1">
        {PRIMARY_NAV.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id && !selectedMedia;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleNav(id)}
              title={label}
              className={`group flex items-center rounded-xl transition-all ${
                compact
                  ? 'justify-center p-3'
                  : 'gap-3.5 px-3 py-2.5 text-[14px]'
              } ${
                isActive
                  ? 'bg-white/[0.08] font-semibold text-white'
                  : 'font-medium text-[var(--text-secondary)] hover:bg-white/[0.04] hover:text-white'
              }`}
            >
              <Icon
                className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                  isActive
                    ? 'text-white'
                    : 'text-[var(--text-secondary)] group-hover:text-white'
                }`}
              />
              {!compact && <span className="flex-1 truncate">{label}</span>}
              {!compact && id === 'watch_together' && partyConnected && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  {participants.length}
                </span>
              )}
            </button>
          );
        })}

        <div className="my-3 border-t border-white/[0.06]" />

        <button
          type="button"
          onClick={() => handleNav('guide')}
          title="Guide & ISP Bypass"
          className={`group flex items-center rounded-xl transition-all ${
            compact
              ? 'justify-center p-3'
              : 'gap-3.5 px-3 py-2.5 text-[14px]'
          } ${
            activeTab === 'guide' && !selectedMedia
              ? 'bg-white/[0.08] font-semibold text-white'
              : 'font-medium text-[var(--text-secondary)] hover:bg-white/[0.04] hover:text-white'
          }`}
        >
          <BookOpen
            className={`h-[18px] w-[18px] shrink-0 ${
              activeTab === 'guide' && !selectedMedia
                ? 'text-white'
                : 'text-[var(--text-secondary)] group-hover:text-white'
            }`}
          />
          {!compact && <span className="truncate">Guide &amp; Help</span>}
        </button>

        <button
          type="button"
          onClick={() => handleNav('settings')}
          title="Settings"
          className={`group flex items-center rounded-xl transition-all ${
            compact
              ? 'justify-center p-3'
              : 'gap-3.5 px-3 py-2.5 text-[14px]'
          } ${
            activeTab === 'settings' && !selectedMedia
              ? 'bg-white/[0.08] font-semibold text-white'
              : 'font-medium text-[var(--text-secondary)] hover:bg-white/[0.04] hover:text-white'
          }`}
        >
          <Settings
            className={`h-[18px] w-[18px] shrink-0 ${
              activeTab === 'settings' && !selectedMedia
                ? 'text-white'
                : 'text-[var(--text-secondary)] group-hover:text-white'
            }`}
          />
          {!compact && <span className="truncate">Settings</span>}
        </button>
      </nav>

      {/* Continue Watching Sidebar Stack */}
      {showContinue && (
        <div className="mt-6 flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="mb-3 flex items-center gap-2 px-1 text-[13px] font-medium text-[var(--text-secondary)]">
            <Clapperboard className="h-4 w-4 text-[var(--text-secondary)]" />
            <span>Continue Watching</span>
          </div>

          {watchHistory.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/[0.07] bg-white/[0.02] px-3.5 py-5 text-center text-[11px] text-[var(--text-muted)]">
              Recent playback progress will appear here.
            </div>
          ) : (
            <div className="no-scrollbar flex-1 space-y-3 overflow-y-auto pr-0.5 pb-1">
              {watchHistory.slice(0, 4).map((wp) => {
                const pct =
                  wp.durationSecs > 0
                    ? Math.min(
                        100,
                        Math.max(1, Math.round((wp.positionSecs / wp.durationSecs) * 100)),
                      )
                    : 0;
                const episodeTag =
                  wp.season != null && wp.episode != null
                    ? `S${wp.season}.E${wp.episode}`
                    : wp.durationSecs > 0
                    ? formatDuration(Math.max(0, wp.durationSecs - wp.positionSecs))
                    : formatDuration(wp.positionSecs);

                return (
                  <button
                    key={wp.id}
                    type="button"
                    onClick={() => openResumeModal(wp)}
                    title={`Resume ${wp.title}${wp.episodeName ? ` · ${wp.episodeName}` : ''}`}
                    className="keep-dark-overlay group relative block aspect-video w-full overflow-hidden rounded-2xl bg-[var(--bg-control)] text-left shadow-md ring-1 ring-white/[0.07] transition-transform duration-200 hover:scale-[1.015] hover:ring-white/25"
                  >
                    <ProxiedImage
                      src={wp.posterUrl}
                      alt={wp.title}
                      className="h-full w-full object-cover opacity-85 transition-transform duration-300 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-black/55" />

                    {/* Top-left title */}
                    <div className="absolute inset-x-2.5 top-2">
                      <p className="truncate text-[11px] font-semibold text-white drop-shadow">
                        {wp.title}
                      </p>
                    </div>

                    {/* Bottom-left frosted Play button + Bottom-right pills */}
                    <div className="absolute inset-x-2.5 bottom-2 flex items-center justify-between gap-2">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/25 text-white backdrop-blur-md transition-colors group-hover:bg-white/40">
                        <Play className="h-3 w-3 fill-current pl-0.5" />
                      </span>

                      <div className="flex items-center gap-1 text-[10px] font-medium text-white/95">
                        <span className="rounded-full bg-black/45 px-2 py-0.5 backdrop-blur-md">
                          {episodeTag}
                        </span>
                        {pct > 0 && (
                          <span className="rounded-full bg-black/45 px-2 py-0.5 backdrop-blur-md">
                            {pct}%
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
