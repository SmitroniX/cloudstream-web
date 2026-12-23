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
  Play,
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
  { id: 'home', label: 'Browse', icon: Home },
  { id: 'library', label: 'Library', icon: Heart },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'watch_together', label: 'Party', icon: Users },
  { id: 'extensions', label: 'Extensions', icon: Puzzle },
  { id: 'downloads', label: 'Downloads', icon: Download },
  { id: 'guide', label: 'Guide', icon: BookOpen },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const LAYOUT_OPTIONS: Array<{ id: UiLayout; label: string; desc: string }> = [
  { id: 'serivia', label: 'Sidebar', desc: 'Left rail + editorial hero' },
  { id: 'topbar', label: 'Top Bar', desc: 'Horizontal nav + shelves' },
  { id: 'dock', label: 'Icon Rail', desc: 'Compact icon rail + grid' },
  { id: 'bento', label: 'Split Hero', desc: 'Top nav + split spotlight' },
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
    LAYOUT_OPTIONS.find((opt) => opt.id === uiLayout) ?? LAYOUT_OPTIONS[0];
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
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-stage)] px-5">
      {/* Left: Toggle / Brand + Back + Provider Selector */}
      <div className="flex shrink-0 items-center gap-2">
        {isTopNavMode ? (
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            title="CloudStream"
            className="flex h-8 items-center gap-2 rounded-lg px-1.5 text-sm font-semibold tracking-tight text-[var(--text-primary)]"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-md border border-white/15 bg-white/[0.06] text-[var(--accent-brand)]">
              <Play className="h-3 w-3 fill-current pl-0.5" />
            </span>
            <span className="hidden sm:inline">CloudStream</span>
          </button>
        ) : uiLayout === 'serivia' ? (
          <button
            type="button"
            onClick={cycleSidebarMode}
            title={
              sidebarMode === 'expanded'
                ? 'Compact sidebar'
                : sidebarMode === 'compact'
                ? 'Hide sidebar'
                : 'Show sidebar'
            }
            aria-label="Toggle sidebar"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-control)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-control-hover)] hover:text-[var(--text-primary)]"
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
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-control)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-control-hover)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
        )}

        <div ref={dropdownRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setProviderMenuOpen((o) => !o)}
            aria-label="Active Provider"
            aria-expanded={providerMenuOpen}
            className="flex h-8 items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-control)] px-3 text-[12px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-control-hover)]"
          >
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                activeProvObj ? 'bg-emerald-400' : 'bg-[var(--text-muted)]'
              }`}
            />
            <span
              className={`truncate ${
                isTopNavMode ? 'max-w-[100px] xl:max-w-[130px]' : 'max-w-[160px]'
              }`}
            >
              {activeProvObj
                ? activeProvObj.name
                : providers.length === 0
                ? 'No provider'
                : 'Select provider'}
            </span>
            {activeProvObj?.lang && !isTopNavMode && (
              <span className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                {activeProvObj.lang}
              </span>
            )}
            <ChevronDown
              className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform ${
                providerMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {providerMenuOpen && (
            <div className="absolute left-0 top-10 z-40 max-h-80 w-64 overflow-y-auto rounded-xl border border-white/10 bg-[var(--bg-elevated)] p-1 shadow-xl">
              {providers.length === 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setProviderMenuOpen(false);
                    closeMediaDetails();
                    setActiveTab('extensions');
                  }}
                  className="w-full rounded-lg px-3 py-2 text-left text-xs text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
                >
                  No extensions installed — open Extensions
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
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                        selected
                          ? 'bg-white/[0.08] font-medium text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate">{p.name}</p>
                        <p className="font-mono text-[10px] text-[var(--text-muted)]">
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

      {/* Inline Top-Nav Tabs (Top Bar & Split Hero layouts only) */}
      {isTopNavMode && (
        <nav
          aria-label="Primary navigation"
          className="no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto"
        >
          {TOP_NAV_ITEMS.map(({ id, label }) => {
            const isActive = activeTab === id && !selectedMedia;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`relative flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[12px] transition-colors ${
                  isActive
                    ? 'bg-white/[0.08] font-medium text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-white/[0.04] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>{label}</span>
                {id === 'watch_together' && partyConnected && (
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                )}
              </button>
            );
          })}
        </nav>
      )}

      {/* Search Input */}
      <form
        onSubmit={handleSubmit}
        className={`relative ${
          isTopNavMode ? 'w-44 shrink-0 lg:w-52' : 'flex-1 max-w-md'
        }`}
      >
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={isTopNavMode ? 'Search...' : 'Search titles, series, anime...'}
          aria-label="Search titles"
          className={`h-8 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-control)] pl-8.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-white/25 focus:bg-[var(--bg-control-hover)] focus:outline-none ${
            isTopNavMode ? 'pr-8' : 'pr-20'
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
            aria-label="Clear search"
            className={`absolute top-1/2 -translate-y-1/2 rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] ${
              isTopNavMode ? 'right-7' : 'right-9'
            }`}
          >
            <X className="h-3 w-3" />
          </button>
        ) : (
          !isTopNavMode && (
            <kbd className="pointer-events-none absolute right-9 top-1/2 hidden -translate-y-1/2 rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9px] text-[var(--text-muted)] sm:inline-block">
              ⌘K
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
          title="Search filters"
          aria-label="Open search filters"
          className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
        </button>
      </form>

      {/* Right: Layout & Theme Controls */}
      <div className="flex shrink-0 items-center gap-1.5">
        <div ref={layoutMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setLayoutMenuOpen((o) => !o)}
            title={`Layout: ${currentLayoutObj.label}`}
            aria-label="Switch layout"
            aria-expanded={layoutMenuOpen}
            className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
              layoutMenuOpen
                ? 'border-white/25 bg-[var(--bg-control-hover)] text-[var(--text-primary)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-control)] text-[var(--text-secondary)] hover:bg-[var(--bg-control-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </button>

          {layoutMenuOpen && (
            <div className="absolute right-0 top-10 z-50 w-56 rounded-xl border border-white/10 bg-[var(--bg-elevated)] p-1 shadow-xl">
              <div className="px-2.5 py-1.5 font-mono text-[10px] font-medium tracking-wider text-[var(--text-muted)] uppercase">
                Layout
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
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors ${
                      selected
                        ? 'bg-white/[0.08] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">{opt.label}</p>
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
          title={`Theme: ${themeLabel}`}
          aria-label={`Theme: ${themeLabel}`}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-control)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-control-hover)] hover:text-[var(--text-primary)]"
        >
          {settings.theme === 'light' ? (
            <Sun className="h-3.5 w-3.5" />
          ) : themeLabel === 'Dark' ? (
            <Moon className="h-3.5 w-3.5" />
          ) : (
            <Monitor className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
    </header>
  );
}
