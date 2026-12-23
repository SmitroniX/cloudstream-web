import {
  BookOpen,
  Download,
  Heart,
  Home,
  LogOut,
  Play,
  Puzzle,
  Search,
  Settings,
  Users,
} from 'lucide-react';
import * as api from '../api/tauri';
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
  { id: 'home', label: 'Browse', icon: Home },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'library', label: 'Library', icon: Heart },
  { id: 'watch_together', label: 'Watch Party', icon: Users },
  { id: 'extensions', label: 'Extensions', icon: Puzzle },
  { id: 'downloads', label: 'Downloads', icon: Download },
];

const SECONDARY_NAV: NavItem[] = [
  { id: 'guide', label: 'Guide', icon: BookOpen },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function BrandMark() {
  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/15 bg-white/[0.06] text-[var(--accent-brand)]">
      <Play className="h-3 w-3 fill-current pl-0.5" />
    </span>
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
        aria-label="Navigation rail"
        className="flex w-[60px] shrink-0 flex-col items-center justify-between border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)] py-3.5 select-none"
      >
        <div className="flex w-full flex-col items-center gap-4">
          <button
            type="button"
            onClick={() => handleNav('home')}
            title="CloudStream"
            className="flex h-9 w-9 items-center justify-center rounded-lg focus:outline-none"
          >
            <BrandMark />
          </button>

          <nav className="flex w-full flex-col items-center gap-1 px-2">
            {PRIMARY_NAV.map(({ id, label, icon: Icon }) => {
              const isActive = activeTab === id && !selectedMedia;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleNav(id)}
                  title={label}
                  aria-label={label}
                  className={`group relative flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                    isActive
                      ? 'bg-white/[0.09] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute -left-2 top-2 bottom-2 w-[2px] rounded-r bg-[var(--accent-brand)]"
                    />
                  )}
                  <Icon className="h-[17px] w-[17px] shrink-0" />
                  {id === 'watch_together' && partyConnected && (
                    <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  )}
                </button>
              );
            })}

            <div className="my-1.5 w-6 border-t border-[var(--border-hairline)]" />

            {SECONDARY_NAV.map(({ id, label, icon: Icon }) => {
              const isActive = activeTab === id && !selectedMedia;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleNav(id)}
                  title={label}
                  aria-label={label}
                  className={`group relative flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                    isActive
                      ? 'bg-white/[0.09] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="h-[17px] w-[17px] shrink-0" />
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex flex-col items-center gap-2">
          {latestResume && (
            <button
              type="button"
              onClick={() => openResumeModal(latestResume)}
              title={`Resume ${latestResume.title}`}
              className="keep-dark-overlay relative h-9 w-9 overflow-hidden rounded-md border border-white/15 bg-[var(--bg-control)]"
            >
              <ProxiedImage
                src={latestResume.posterUrl}
                alt={latestResume.title}
                className="h-full w-full object-cover opacity-80"
              />
              <span className="absolute inset-0 flex items-center justify-center bg-black/35">
                <Play className="h-3 w-3 fill-current text-white" />
              </span>
            </button>
          )}
          {api.isWebEnv() && (
            <button
              type="button"
              onClick={() => void api.logoutWebSession()}
              title="Sign out"
              aria-label="Sign out"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </aside>
    );
  }

  if (sidebarMode === 'hidden') return null;
  const compact = sidebarMode === 'compact';
  const showContinue = settings.showContinueWatchingInSidebar && !compact;

  return (
    <aside
      aria-label="Primary navigation"
      className={`flex shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)] select-none transition-all duration-150 ${
        compact ? 'w-[60px] items-center px-2 py-3.5' : 'w-[224px] px-3 py-3.5'
      }`}
    >
      {/* Brand Header */}
      <button
        type="button"
        onClick={() => handleNav('home')}
        title="CloudStream"
        className={`mb-5 flex h-8 items-center gap-2.5 text-left focus:outline-none ${
          compact ? 'justify-center' : 'px-2'
        }`}
      >
        <BrandMark />
        {!compact && (
          <div className="flex items-center gap-2">
            <span className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)]">
              CloudStream
            </span>
            {api.isWebEnv() && (
              <span className="rounded border border-white/10 px-1 py-0.5 font-mono text-[9px] font-medium tracking-wider text-[var(--text-muted)] uppercase">
                Web
              </span>
            )}
          </div>
        )}
      </button>

      {/* Primary Navigation */}
      <nav className="flex flex-col gap-0.5">
        {PRIMARY_NAV.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id && !selectedMedia;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleNav(id)}
              title={label}
              className={`group relative flex items-center rounded-lg transition-colors ${
                compact ? 'h-9 w-9 justify-center' : 'gap-2.5 px-2.5 py-2 text-[13px]'
              } ${
                isActive
                  ? 'bg-white/[0.07] font-medium text-[var(--text-primary)]'
                  : 'font-normal text-[var(--text-secondary)] hover:bg-white/[0.04] hover:text-[var(--text-primary)]'
              }`}
            >
              {isActive && !compact && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-[var(--accent-brand)]"
                />
              )}
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  isActive
                    ? 'text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]'
                }`}
              />
              {!compact && <span className="flex-1 truncate text-left">{label}</span>}
              {!compact && id === 'watch_together' && partyConnected && (
                <span className="inline-flex items-center gap-1 rounded border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  {participants.length}
                </span>
              )}
            </button>
          );
        })}

        <div className="my-2.5 border-t border-[var(--border-hairline)]" />

        {SECONDARY_NAV.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id && !selectedMedia;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleNav(id)}
              title={label}
              className={`group relative flex items-center rounded-lg transition-colors ${
                compact ? 'h-9 w-9 justify-center' : 'gap-2.5 px-2.5 py-2 text-[13px]'
              } ${
                isActive
                  ? 'bg-white/[0.07] font-medium text-[var(--text-primary)]'
                  : 'font-normal text-[var(--text-secondary)] hover:bg-white/[0.04] hover:text-[var(--text-primary)]'
              }`}
            >
              {isActive && !compact && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-[var(--accent-brand)]"
                />
              )}
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  isActive
                    ? 'text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] group-hover:text-[var(--text-secondary)]'
                }`}
              />
              {!compact && <span className="truncate">{label}</span>}
            </button>
          );
        })}
      </nav>

      {/* Continue Watching Compact List */}
      {showContinue && (
        <div className="mt-6 flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="mb-2 flex items-center justify-between px-2">
            <span className="font-mono text-[10px] font-medium tracking-wider text-[var(--text-muted)] uppercase">
              Continue Watching
            </span>
          </div>

          {watchHistory.length === 0 ? (
            <p className="px-2 text-[11px] leading-relaxed text-[var(--text-muted)]">
              No recent playback yet.
            </p>
          ) : (
            <div className="no-scrollbar flex-1 space-y-1 overflow-y-auto pr-0.5 pb-1">
              {watchHistory.slice(0, 5).map((wp) => {
                const pct =
                  wp.durationSecs > 0
                    ? Math.min(
                        100,
                        Math.max(2, Math.round((wp.positionSecs / wp.durationSecs) * 100)),
                      )
                    : 0;
                const episodeTag =
                  wp.season != null && wp.episode != null
                    ? `S${wp.season}·E${wp.episode}`
                    : wp.durationSecs > 0
                    ? `${formatDuration(Math.max(0, wp.durationSecs - wp.positionSecs))} left`
                    : formatDuration(wp.positionSecs);

                return (
                  <button
                    key={wp.id}
                    type="button"
                    onClick={() => openResumeModal(wp)}
                    title={`Resume ${wp.title}${wp.episodeName ? ` · ${wp.episodeName}` : ''}`}
                    className="group flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-white/[0.05]"
                  >
                    <div className="keep-dark-overlay relative h-9 w-14 shrink-0 overflow-hidden rounded border border-white/[0.08] bg-[var(--bg-control)]">
                      <ProxiedImage
                        src={wp.posterUrl}
                        alt={wp.title}
                        className="h-full w-full object-cover opacity-85 transition-opacity group-hover:opacity-100"
                      />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition-opacity group-hover:opacity-100">
                        <Play className="h-3 w-3 fill-current text-white" />
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px] font-medium text-[var(--text-primary)]">
                        {wp.title}
                      </p>
                      <div className="mt-0.5 flex items-center justify-between font-mono text-[10px] text-[var(--text-muted)]">
                        <span className="truncate">{episodeTag}</span>
                        {pct > 0 && <span>{pct}%</span>}
                      </div>
                      {pct > 0 && (
                        <div className="mt-1 h-[2px] w-full overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full bg-[var(--accent-brand)]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Subtle Web Sign Out */}
      {api.isWebEnv() && (
        <div className="mt-auto border-t border-[var(--border-hairline)] pt-2.5">
          <button
            type="button"
            onClick={() => void api.logoutWebSession()}
            title="Sign out"
            className={`flex w-full items-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-white/[0.04] hover:text-[var(--text-primary)] ${
              compact ? 'h-9 justify-center' : 'gap-2.5 px-2.5 py-2 text-[12px]'
            }`}
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            {!compact && <span>Sign out</span>}
          </button>
        </div>
      )}
    </aside>
  );
}
