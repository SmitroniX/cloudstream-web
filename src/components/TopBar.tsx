import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  Download,
  Heart,
  Home,
  LayoutGrid,
  Monitor,
  Moon,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Puzzle,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useWatchTogether } from '../context/WatchTogetherContext';
import type { NavTab, UiLayout } from '../types/cloudstream';

const TOP_NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'library', label: 'Favorites', icon: Heart },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'watch_together', label: 'Party', icon: Users },
  { id: 'extensions', label: 'Extensions', icon: Puzzle },
  { id: 'downloads', label: 'Downloads', icon: Download },
  { id: 'guide', label: 'Guide', icon: BookOpen },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const LAYOUT_OPTIONS: Array<{ id: UiLayout; label: string; desc: string }> = [
  { id: 'serivia', label: 'Classic Cinema', desc: 'Sidebar + peeking hero' },
  { id: 'topbar', label: 'Streamline Top-Nav', desc: 'Top nav + widescreen shelves' },
  { id: 'dock', label: 'Floating Dock', desc: 'Icon rail + split hero grid' },
  { id: 'bento', label: 'Editorial Bento', desc: 'Top nav + 2/3 hero & up-next' },
];

export function TopBar() {
  const {
    activeTab,
    selectedMedia,
    providers,
    activeProvider,
    setActiveProvider,
    settings,
    uiLayout,
    setUiLayout,
    cycleThemeMode,
    sidebarMode,
    cycleSidebarMode,
    setActiveTab,
    canGoBack,
    goBack,
    closeMediaDetails,
    globalSearchQuery,
    triggerGlobalSearch,
  } = useApp();
  const { connected: partyConnected } = useWatchTogether();

  const [draft, setDraft] = useState(globalSearchQuery);
  const [providerMenuOpen, setProviderMenuOpen] = useState(false);
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const layoutMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraft(globalSearchQuery);
  }, [globalSearchQuery]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      } else if (e.key === 'Escape') {
        setProviderMenuOpen(false);
        setLayoutMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (dropdownRef.current && !dropdownRef.current.contains(target)) {
        setProviderMenuOpen(false);
      }
      if (layoutMenuRef.current && !layoutMenuRef.current.contains(target)) {
        setLayoutMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    triggerGlobalSearch(draft.trim());
  };

  const isTopNavMode = uiLayout === 'topbar' || uiLayout === 'bento';
  const showBackButton = canGoBack && !(activeTab === 'home' && !selectedMedia);
  const activeProvObj = providers.find((p) => p.name === activeProvider);
  const currentLayoutObj =
    LAYOUT_OPTIONS.find((opt) => opt.id === uiLayout) ?? LAYOUT_OPTIONS[3];
  const themeLabel =
    settings.theme === 'light'
      ? 'Light'
      : settings.theme === 'dark' ||
        settings.theme === 'serivia' ||
        settings.theme === 'amoled' ||
        settings.theme === 'slate'
      ? 'Dark'
      : 'System';

  return (
    <header className="flex h-[70px] shrink-0 items-center justify-between gap-3 bg-[var(--bg-stage)] px-6">
      {/* Left: Brand (top-nav modes) or Sidebar Toggle (serivia) + Back + Provider Pill */}
      <div className="flex shrink-0 items-center gap-2">
        {isTopNavMode ? (
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            title="CloudStream Desktop"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-control)] text-[var(--accent-brand)] transition-transform hover:scale-105"
          >
            <svg viewBox="0 0 28 24" className="h-5 w-5" fill="currentColor">
              <rect x="2" y="2" width="11" height="20" rx="3.2" />
              <circle cx="5.2" cy="6.2" r="1.1" fill="#14171C" />
              <circle cx="5.2" cy="12" r="1.1" fill="#14171C" />
              <circle cx="5.2" cy="17.8" r="1.1" fill="#14171C" />
              <circle cx="9.8" cy="6.2" r="1.1" fill="#14171C" />
              <circle cx="9.8" cy="17.8" r="1.1" fill="#14171C" />
              <rect x="15" y="4.5" width="11" height="15" rx="3" opacity="0.92" />
              <polygon points="18.8,9.2 23.2,12 18.8,14.8" fill="#14171C" />
            </svg>
          </button>
        ) : uiLayout === 'serivia' ? (
          <button
            type="button"
            onClick={cycleSidebarMode}
            title={
              sidebarMode === 'expanded'
                ? 'Shrink sidebar'
                : sidebarMode === 'compact'
                ? 'Hide sidebar'
                : 'Show sidebar'
            }
            aria-label="Toggle sidebar size"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-control)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-control-hover)] hover:text-white"
          >
            {sidebarMode === 'expanded' ? (
              <PanelLeftClose className="h-4 w-4" />
            ) : sidebarMode === 'compact' ? (
              <PanelLeft className="h-4 w-4" />
            ) : (
              <PanelLeftOpen className="h-4 w-4" />
            )}
          </button>
        ) : null}

        {showBackButton && (
          <button
            type="button"
            onClick={goBack}
            title="Back (Alt+Left)"
            aria-label="Go back"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-control)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-control-hover)] hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
        )}

        <div ref={dropdownRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setProviderMenuOpen((o) => !o)}
            aria-label="Active Provider"
            className="flex h-10 items-center gap-2.5 rounded-full bg-[var(--bg-control)] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[var(--bg-control-hover)]"
          >
            <span
              className={`truncate ${
                isTopNavMode ? 'max-w-[110px] xl:max-w-[140px]' : 'max-w-[160px]'
              }`}
            >
              {activeProvObj
                ? activeProvObj.name
                : providers.length === 0
                ? 'No providers'
                : 'Select provider'}
            </span>
            {activeProvObj?.lang && !isTopNavMode && (
              <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-secondary)]">
                {activeProvObj.lang}
              </span>
            )}
            <ChevronDown
              className={`h-3.5 w-3.5 text-[var(--text-secondary)] transition-transform ${
                providerMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {providerMenuOpen && (
            <div className="absolute left-0 top-12 z-40 max-h-80 w-64 overflow-y-auto rounded-2xl border border-white/10 bg-[var(--bg-control)] p-1.5 shadow-2xl backdrop-blur-md">
              {providers.length === 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setProviderMenuOpen(false);
                    closeMediaDetails();
                    setActiveTab('extensions');
                  }}
                  className="w-full rounded-xl px-3 py-2.5 text-left text-xs text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-white"
                >
                  No providers loaded — open Extensions
                </button>
              ) : (
                providers.map((p) => {
                  const selected = p.name === activeProvider;
                  return (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => {
                        setActiveProvider(p.name);
                        closeMediaDetails();
                        setProviderMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                        selected
                          ? 'bg-white/[0.12] font-semibold text-white'
                          : 'text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate">{p.name}</p>
                        <p className="text-[10px] text-[var(--text-muted)]">
                          {p.lang.toUpperCase()} · {p.supportedTypes.slice(0, 2).join(', ')}
                        </p>
                      </div>
                      {selected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent-brand)]" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* Inline Top-Nav Pills (Streamline Top-Nav & Editorial Bento) */}
      {isTopNavMode && (
        <nav
          aria-label="Primary navigation"
          className="no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-full border border-white/[0.06] bg-[var(--bg-control)]/70 p-1"
        >
          {TOP_NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id && !selectedMedia;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                title={label}
                className={`relative flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[12px] transition-all ${
                  isActive
                    ? 'bg-[var(--pill-active-bg)] font-semibold text-[var(--pill-active-text)] shadow-sm'
                    : 'font-medium text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{label}</span>
                {id === 'watch_together' && partyConnected && (
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                )}
              </button>
            );
          })}
        </nav>
      )}

      {/* Search Pill */}
      <form
        onSubmit={handleSubmit}
        className={`relative ${
          isTopNavMode ? 'w-40 shrink-0 lg:w-48 xl:w-56' : 'flex-1 max-w-xl'
        }`}
      >
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={isTopNavMode ? 'Search...' : 'Movies, series, shows...'}
          className={`h-10 w-full rounded-full bg-[var(--bg-control)] pl-10 text-[13px] text-white placeholder:text-[var(--text-muted)] transition-colors focus:bg-[var(--bg-control-hover)] focus:outline-none focus:ring-1 focus:ring-white/20 ${
            isTopNavMode ? 'pr-10' : 'pr-24'
          }`}
        />
        {draft ? (
          <button
            type="button"
            onClick={() => {
              setDraft('');
              inputRef.current?.focus();
            }}
            title="Clear search"
            className={`absolute top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--text-secondary)] hover:text-white ${
              isTopNavMode ? 'right-8' : 'right-12'
            }`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          !isTopNavMode && (
            <kbd className="pointer-events-none absolute right-12 top-1/2 -translate-y-1/2 hidden rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)] sm:inline-block">
              Ctrl+K
            </kbd>
          )
        )}

        <button
          type="button"
          onClick={() => {
            closeMediaDetails();
            if (draft.trim()) {
              triggerGlobalSearch(draft.trim());
            } else {
              setActiveTab('search');
            }
          }}
          title="Search & Filters"
          className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-white/[0.08] hover:text-white"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
        </button>
      </form>

      {/* Right: Quick Layout Switcher + Theme Switcher */}
      <div className="flex shrink-0 items-center gap-2">
        <div ref={layoutMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setLayoutMenuOpen((o) => !o)}
            title={`Layout: ${currentLayoutObj.label}`}
            aria-label="Switch UI layout"
            aria-expanded={layoutMenuOpen}
            className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
              layoutMenuOpen
                ? 'bg-[var(--accent-brand-soft)] text-[var(--accent-brand)] ring-1 ring-[var(--accent-brand)]/40'
                : 'bg-[var(--bg-control)] text-[var(--text-secondary)] hover:bg-[var(--bg-control-hover)] hover:text-white'
            }`}
          >
            <LayoutGrid className="h-4 w-4" />
          </button>

          {layoutMenuOpen && (
            <div className="absolute right-0 top-12 z-50 w-64 rounded-2xl border border-white/10 bg-[var(--bg-control)] p-1.5 shadow-2xl backdrop-blur-md">
              <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Interface Layout
              </div>
              {LAYOUT_OPTIONS.map((opt) => {
                const selected = opt.id === uiLayout;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setUiLayout(opt.id);
                      setLayoutMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left transition-colors ${
                      selected
                        ? 'bg-white/[0.12] text-white'
                        : 'text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold">{opt.label}</p>
                      <p className="truncate text-[10px] text-[var(--text-muted)]">
                        {opt.desc}
                      </p>
                    </div>
                    {selected && (
                      <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent-brand)]" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={cycleThemeMode}
          title={`Theme: ${themeLabel} (click to switch)`}
          aria-label="Switch theme"
          className="flex h-10 items-center gap-2 rounded-full bg-[var(--bg-control)] px-3.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-control-hover)] hover:text-white"
        >
          {settings.theme === 'light' ? (
            <Sun className="h-4 w-4 text-[var(--accent-brand)]" />
          ) : settings.theme === 'system' ? (
            <Monitor className="h-4 w-4 text-[var(--accent-brand)]" />
          ) : (
            <Moon className="h-4 w-4 text-[var(--accent-brand)]" />
          )}
          <span className="hidden sm:inline">{themeLabel}</span>
        </button>
      </div>
    </header>
  );
}
