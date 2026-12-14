import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Cpu, Globe, Search, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function TopBar() {
  const {
    providers,
    activeProvider,
    setActiveProvider,
    runtimeStatus,
    setActiveTab,
    closeMediaDetails,
    globalSearchQuery,
    triggerGlobalSearch,
  } = useApp();

  const [draft, setDraft] = useState(globalSearchQuery);
  const inputRef = useRef<HTMLInputElement>(null);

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    triggerGlobalSearch(draft.trim());
  };

  const isRunning = runtimeStatus?.running ?? false;

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-white/[0.07] bg-[#0B0D14]/90 px-5 backdrop-blur-md">
      {/* Left: Active Provider Switcher */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="relative flex items-center">
          <Globe className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-blue-400" />
          <select
            aria-label="Active Provider"
            value={activeProvider}
            onChange={(e) => {
              setActiveProvider(e.target.value);
              closeMediaDetails();
            }}
            disabled={providers.length === 0}
            className="h-9 appearance-none rounded-lg border border-white/[0.08] bg-[#11141D] pl-8 pr-8 text-xs font-medium text-slate-200 transition-colors hover:border-white/20 focus:border-blue-500/60 focus:outline-none disabled:opacity-50"
          >
            {providers.length === 0 ? (
              <option value="">No providers loaded</option>
            ) : (
              providers.map((p) => (
                <option key={p.name} value={p.name} className="bg-[#11141D]">
                  {p.name} ({p.lang.toUpperCase()})
                </option>
              ))
            )}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-slate-400" />
        </div>
      </div>

      {/* Center: Global Search Bar (Ctrl+K) */}
      <form onSubmit={handleSubmit} className="relative flex-1 max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Search movies, shows, anime across providers..."
          className="h-9 w-full rounded-lg border border-white/[0.08] bg-[#11141D] pl-9 pr-16 text-xs text-slate-100 placeholder:text-slate-500 transition-colors focus:border-blue-500/60 focus:bg-[#141824] focus:outline-none"
        />
        {draft ? (
          <button
            type="button"
            onClick={() => {
              setDraft('');
              inputRef.current?.focus();
            }}
            className="absolute right-12 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
        <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
          Ctrl+K
        </kbd>
      </form>

      {/* Right: Runtime Status Indicator Pill */}
      <button
        type="button"
        onClick={() => {
          closeMediaDetails();
          setActiveTab('extensions');
        }}
        title={
          runtimeStatus?.lastError ??
          (isRunning
            ? `Java ${runtimeStatus?.javaVersion ?? ''} · ${runtimeStatus?.loadedPlugins ?? 0} plugins`
            : 'JVM .cs3 Runtime Offline')
        }
        className="flex shrink-0 items-center gap-2 rounded-full border border-white/[0.08] bg-[#11141D] px-3 py-1.5 text-xs transition-colors hover:border-white/20 hover:bg-[#181C28]"
      >
        <span
          className={`h-2 w-2 rounded-full ${
            isRunning
              ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]'
              : 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.6)]'
          }`}
        />
        <Cpu className="h-3.5 w-3.5 text-slate-400" />
        <span className="font-medium text-slate-200">
          {isRunning
            ? `${runtimeStatus?.providerCount ?? 0} Providers`
            : 'Runtime Offline'}
        </span>
      </button>
    </header>
  );
}
