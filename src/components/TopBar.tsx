import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Check,
  ChevronDown,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import * as api from '../api/tauri';
import { useApp } from '../context/AppContext';
import { extractErrorMessage } from '../utils/format';

export function TopBar() {
  const {
    providers,
    activeProvider,
    setActiveProvider,
    runtimeStatus,
    runtimeBootState,
    setActiveTab,
    canGoBack,
    goBack,
    closeMediaDetails,
    globalSearchQuery,
    triggerGlobalSearch,
    refreshRuntimeAndProviders,
    triggerRefreshHome,
    notify,
  } = useApp();

  const [draft, setDraft] = useState(globalSearchQuery);
  const [providerMenuOpen, setProviderMenuOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraft(globalSearchQuery);
  }, [globalSearchQuery]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setProviderMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    triggerGlobalSearch(draft.trim());
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await api.refreshProviders();
      await refreshRuntimeAndProviders();
      triggerRefreshHome();
      notify('Providers & feed refreshed', 'success');
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setRefreshing(false);
    }
  };

  const isRunning = runtimeStatus?.running ?? false;
  const isStarting =
    !isRunning &&
    runtimeBootState.phase !== 'ready' &&
    runtimeBootState.phase !== 'error';
  const activeProvObj = providers.find((p) => p.name === activeProvider);

  return (
    <header className="flex h-[70px] shrink-0 items-center justify-between gap-4 bg-[var(--bg-stage)] px-6">
      {/* Left: Back Button + Rounded Provider Selector Pill */}
      <div className="flex shrink-0 items-center gap-2.5">
        {canGoBack && (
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
          className="flex h-10 items-center gap-3 rounded-full bg-[var(--bg-control)] px-4 text-[13px] font-medium text-white transition-colors hover:bg-[var(--bg-control-hover)]"
        >
          <span className="max-w-[160px] truncate">
            {activeProvObj
              ? activeProvObj.name
              : providers.length === 0
              ? 'No providers'
              : 'Select provider'}
          </span>
          {activeProvObj?.lang && (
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

      {/* Center: Wide Rounded Search Pill */}
      <form onSubmit={handleSubmit} className="relative flex-1 max-w-xl">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Movies, series, shows..."
          className="h-10 w-full rounded-full bg-[var(--bg-control)] pl-11 pr-24 text-[13px] text-white placeholder:text-[var(--text-muted)] transition-colors focus:bg-[var(--bg-control-hover)] focus:outline-none focus:ring-1 focus:ring-white/20"
        />
        {draft ? (
          <button
            type="button"
            onClick={() => {
              setDraft('');
              inputRef.current?.focus();
            }}
            title="Clear search"
            className="absolute right-12 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--text-secondary)] hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <kbd className="pointer-events-none absolute right-12 top-1/2 -translate-y-1/2 hidden rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)] sm:inline-block">
            Ctrl+K
          </kbd>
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

      {/* Right: Refresh + Bell + Compact Status Pill */}
      <div className="flex shrink-0 items-center gap-2.5">
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          title="Refresh providers & home feed"
          className="flex h-10 items-center gap-2 rounded-full bg-[var(--bg-control)] px-3.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-control-hover)] hover:text-white disabled:opacity-60"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-[var(--accent-brand)]' : ''}`}
          />
          <span className="hidden md:inline">Refresh</span>
        </button>

        <button
          type="button"
          onClick={() => {
            closeMediaDetails();
            setActiveTab('extensions');
          }}
          title={
            isStarting
              ? runtimeBootState.message
              : runtimeStatus?.lastError
              ? extractErrorMessage(runtimeStatus.lastError)
              : 'Extension Runtime Diagnostics & Updates'
          }
          className="relative flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-control)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-control-hover)] hover:text-white"
        >
          <Bell className="h-4 w-4" />
          {!isRunning && !isStarting && (
            <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-[var(--accent-brand)]" />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            closeMediaDetails();
            setActiveTab('extensions');
          }}
          title={
            isStarting
              ? runtimeBootState.message
              : runtimeStatus?.lastError
              ? extractErrorMessage(runtimeStatus.lastError)
              : isRunning
              ? `Java ${runtimeStatus?.javaVersion ?? ''} · ${runtimeStatus?.loadedPlugins ?? 0} plugins`
              : 'Extension Runtime Offline'
          }
          className="flex h-10 items-center gap-2.5 rounded-full bg-[var(--bg-control)] px-3.5 text-xs transition-colors hover:bg-[var(--bg-control-hover)]"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              isRunning
                ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]'
                : isStarting
                ? 'animate-pulse bg-[var(--accent-brand)] shadow-[0_0_8px_rgba(245,184,46,0.7)]'
                : 'bg-red-400/90 shadow-[0_0_8px_rgba(248,113,113,0.65)]'
            }`}
          />
          <div className="hidden text-left leading-tight sm:block">
            <p className="text-[12px] font-semibold text-white">
              {isRunning
                ? `${runtimeStatus?.providerCount ?? 0} Providers`
                : isStarting
                ? 'Starting...'
                : 'Runtime Offline'}
            </p>
            <p className="text-[10px] font-medium text-[var(--accent-brand)]">
              {isRunning
                ? `${runtimeStatus?.loadedPlugins ?? 0} plugins`
                : isStarting
                ? `${Math.round(runtimeBootState.percent)}% · Preparing`
                : 'Open Extensions'}
            </p>
          </div>
        </button>
      </div>
    </header>
  );
}
