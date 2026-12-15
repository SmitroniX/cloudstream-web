import { useCallback, useEffect, useMemo, useState } from 'react';
import { Globe, Layers, Loader2, Search as SearchIcon } from 'lucide-react';
import * as api from '../api/tauri';
import { MediaCard } from '../components/MediaCard';
import { useApp } from '../context/AppContext';
import type { SearchItem } from '../types/cloudstream';
import { extractErrorMessage } from '../utils/format';

const MEDIA_TYPES = [
  { id: 'All', label: 'All' },
  { id: 'Movie', label: 'Movies' },
  { id: 'TvSeries', label: 'TV Series' },
  { id: 'Anime', label: 'Anime' },
  { id: 'AsianDrama', label: 'Asian Dramas' },
  { id: 'Cartoon', label: 'Cartoons' },
  { id: 'Live', label: 'Live' },
  { id: 'Others', label: 'Others' },
] as const;

type MediaTypeFilter = (typeof MEDIA_TYPES)[number]['id'];

function matchesMediaType(tvType: string, filter: MediaTypeFilter): boolean {
  if (filter === 'All') return true;
  const n = tvType.toLowerCase();
  const isAsianDrama =
    n.includes('asian') ||
    n.includes('drama') ||
    n.includes('kdrama') ||
    n.includes('cdrama') ||
    n.includes('jdrama');
  const isCartoon =
    n.includes('cartoon') || n.includes('animation') || n.includes('toons');
  const isAnime = !isCartoon && (n.includes('anime') || n.includes('ova'));
  const isLive = n.includes('live') || n.includes('iptv') || n.includes('channel');
  const isMovie = n.includes('movie');
  const isTvSeries =
    !isAsianDrama && (n.includes('tv') || n.includes('series'));

  switch (filter) {
    case 'Movie':
      return isMovie;
    case 'TvSeries':
      return isTvSeries;
    case 'Anime':
      return isAnime;
    case 'AsianDrama':
      return isAsianDrama;
    case 'Cartoon':
      return isCartoon;
    case 'Live':
      return isLive;
    case 'Others':
      return (
        n.includes('other') ||
        n.includes('documentary') ||
        n.includes('audiobook') ||
        n.includes('podcast') ||
        n.includes('torrent') ||
        n.includes('music') ||
        n.includes('nsfw') ||
        n.includes('custom') ||
        (!isMovie && !isTvSeries && !isAnime && !isAsianDrama && !isCartoon && !isLive)
      );
  }
}

export function SearchPage() {
  const {
    providers,
    activeProvider,
    globalSearchQuery,
    setGlobalSearchQuery,
    openMediaDetails,
    notify,
  } = useApp();

  const [query, setQuery] = useState(globalSearchQuery);
  const [scope, setScope] = useState<'active' | 'all'>('active');
  const [selectedType, setSelectedType] = useState<MediaTypeFilter>('All');
  const [selectedProviderFilter, setSelectedProviderFilter] = useState<string>('All');
  const [results, setResults] = useState<SearchItem[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  const runSearch = useCallback(
    async (q: string, searchScope: 'active' | 'all', pageNum = 1, append = false) => {
      const trimmed = q.trim();
      if (!trimmed) return;
      if (searchScope === 'active' && !activeProvider) {
        notify('Select or install a provider first', 'error');
        return;
      }

      if (append) setLoadingMore(true);
      else setLoading(true);
      setHasSearched(true);

      try {
        const items =
          searchScope === 'all'
            ? await api.searchAllProviders(trimmed)
            : await api.searchProvider(activeProvider, trimmed, pageNum);
        setResults((prev) => (append ? [...prev, ...items] : items));
        setPage(pageNum);
        if (!append) setSelectedProviderFilter('All');
      } catch (err) {
        notify(extractErrorMessage(err), 'error');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [activeProvider, notify],
  );

  useEffect(() => {
    if (globalSearchQuery && globalSearchQuery !== query) {
      setQuery(globalSearchQuery);
    }
    if (globalSearchQuery.trim()) {
      runSearch(globalSearchQuery, scope, 1, false);
    }
    // Only auto-trigger when globalSearchQuery changes from TopBar Ctrl+K
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [globalSearchQuery]);

  const resultProviders = useMemo(() => {
    const names = Array.from(new Set(results.map((r) => r.apiName).filter(Boolean)));
    return ['All', ...names];
  }, [results]);

  const filteredResults = useMemo(() => {
    return results.filter((item) => {
      if (!matchesMediaType(item.tvType, selectedType)) {
        return false;
      }
      if (
        selectedProviderFilter !== 'All' &&
        item.apiName !== selectedProviderFilter
      ) {
        return false;
      }
      return true;
    });
  }, [results, selectedType, selectedProviderFilter]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setGlobalSearchQuery(query);
    runSearch(query, scope, 1, false);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Search Controls Header */}
      <div className="border-b border-white/[0.06] bg-[var(--bg-stage)] px-6 py-4 space-y-3">
        <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles..."
              className="h-10 w-full rounded-full bg-[var(--bg-control)] pl-10 pr-4 text-sm text-white placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-control-hover)] focus:outline-none"
            />
          </div>

          {/* Scope Toggle */}
          <div className="flex rounded-full bg-[var(--bg-control)] p-1">
            <button
              type="button"
              onClick={() => {
                setScope('active');
                if (query.trim()) runSearch(query, 'active', 1, false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs transition-colors ${
                scope === 'active'
                  ? 'bg-[var(--pill-active-bg)] font-semibold text-[var(--pill-active-text)]'
                  : 'font-medium text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              {activeProvider || 'Active Provider'}
            </button>
            <button
              type="button"
              onClick={() => {
                setScope('all');
                if (query.trim()) runSearch(query, 'all', 1, false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs transition-colors ${
                scope === 'all'
                  ? 'bg-[var(--pill-active-bg)] font-semibold text-[var(--pill-active-text)]'
                  : 'font-medium text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              All Providers ({providers.length})
            </button>
          </div>

          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="h-10 rounded-full bg-[var(--accent-brand)] px-6 text-xs font-semibold text-[#14171C] transition-colors hover:bg-[var(--accent-brand-hover)] disabled:opacity-50"
          >
            Search
          </button>
        </form>

        {/* Filter Chips */}
        <div className="flex flex-wrap items-center gap-2">
          {MEDIA_TYPES.map((type) => (
            <button
              key={type.id}
              type="button"
              onClick={() => setSelectedType(type.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs transition-colors ${
                selectedType === type.id
                  ? 'bg-[var(--pill-active-bg)] font-semibold text-[var(--pill-active-text)]'
                  : 'bg-[var(--bg-control)] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-control-hover)] hover:text-white'
              }`}
            >
              {type.label}
            </button>
          ))}

          {scope === 'all' && resultProviders.length > 2 && (
            <>
              <span className="mx-1 h-4 w-px bg-white/10" />
              {resultProviders.map((prov) => (
                <button
                  key={prov}
                  type="button"
                  onClick={() => setSelectedProviderFilter(prov)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    selectedProviderFilter === prov
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                      : 'bg-[#11141D] text-slate-400 border border-white/[0.07] hover:text-slate-200'
                  }`}
                >
                  {prov}
                </button>
              ))}
            </>
          )}
        </div>
      </div>

      {/* Results Area */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-400">
            <Loader2 className="mb-3 h-7 w-7 animate-spin text-[var(--accent-brand)]" />
            <p className="text-sm">
              Searching {scope === 'all' ? 'all active providers' : activeProvider}...
            </p>
          </div>
        ) : !hasSearched ? (
          <div className="flex flex-col items-center justify-center py-24 text-center text-slate-500">
            <SearchIcon className="mb-3 h-10 w-10 opacity-30" />
            <p className="text-sm font-medium text-slate-300">
              Search across your installed extensions
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Press <kbd className="rounded border border-white/10 px-1.5 py-0.5">Ctrl+K</kbd> anytime to jump straight to search.
            </p>
          </div>
        ) : filteredResults.length === 0 ? (
          <div className="py-20 text-center text-sm text-slate-400">
            No matching results found.
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
              {filteredResults.map((item, idx) => (
                <MediaCard
                  key={`${item.apiName}-${item.url}-${idx}`}
                  item={item}
                  showProviderBadge={scope === 'all'}
                  onSelect={(it) => openMediaDetails(it.apiName, it.url, it)}
                />
              ))}
            </div>

            {scope === 'active' && results.length >= 12 && (
              <div className="flex justify-center pb-4">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => runSearch(query, 'active', page + 1, true)}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-[#11141D] px-5 py-2 text-xs font-medium text-slate-200 hover:border-blue-400/40 hover:bg-[#181C28]"
                >
                  {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Load More Results
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
