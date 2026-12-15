import { useMemo, useState } from 'react';
import { Bookmark, Heart, History, Play, Trash2 } from 'lucide-react';
import * as api from '../api/tauri';
import { MediaCard } from '../components/MediaCard';
import { ProxiedImage } from '../components/ProxiedImage';
import { useApp } from '../context/AppContext';
import type { LibraryStatus, SearchItem } from '../types/cloudstream';
import {
  extractErrorMessage,
  formatDuration,
  formatRelativeTime,
  LIBRARY_STATUS_LABELS,
} from '../utils/format';

type LibraryTab = 'all' | LibraryStatus | 'history';

const TABS: Array<{ id: LibraryTab; label: string }> = [
  { id: 'favorite', label: 'Favorites' },
  { id: 'all', label: 'All Saved' },
  { id: 'watching', label: 'Watching' },
  { id: 'plan_to_watch', label: 'Plan to Watch' },
  { id: 'completed', label: 'Completed' },
  { id: 'on_hold', label: 'On Hold' },
  { id: 'dropped', label: 'Dropped' },
  { id: 'history', label: 'Watch History' },
];

export function LibraryPage() {
  const {
    library,
    watchHistory,
    refreshWatchHistory,
    openMediaDetails,
    notify,
  } = useApp();

  const [tab, setTab] = useState<LibraryTab>('favorite');
  const [clearing, setClearing] = useState(false);

  const filteredLibrary = useMemo(() => {
    if (tab === 'history') return [];
    if (tab === 'all') return library;
    return library.filter((item) => item.status === tab);
  }, [library, tab]);

  const handleClearHistory = async () => {
    setClearing(true);
    try {
      await api.clearWatchHistory();
      await refreshWatchHistory();
      notify('Watch history cleared', 'info');
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Header & Tabs */}
      <div className="border-b border-white/[0.06] bg-[var(--bg-stage)] px-6 py-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-bold text-white">
              {tab === 'favorite' && (
                <Heart className="h-5 w-5 fill-[#EF4444] text-[#EF4444]" />
              )}
              Favorites & Library
            </h1>
            <p className="mt-0.5 text-xs text-slate-400">
              {library.length} saved titles · {watchHistory.length} history entries
            </p>
          </div>

          {tab === 'history' && watchHistory.length > 0 && (
            <button
              type="button"
              disabled={clearing}
              onClick={handleClearHistory}
              className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-2 text-xs font-medium text-red-300 hover:bg-red-500/20 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear History
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs transition-colors ${
                tab === t.id
                  ? 'bg-[var(--pill-active-bg)] font-semibold text-[var(--pill-active-text)]'
                  : 'bg-[var(--bg-control)] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-control-hover)] hover:text-white'
              }`}
            >
              {t.id === 'favorite' && <Heart className="h-3.5 w-3.5" />}
              {t.id === 'history' && <History className="h-3.5 w-3.5" />}
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        {tab === 'history' ? (
          watchHistory.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-24 text-center text-slate-500">
              <History className="mb-3 h-10 w-10 opacity-30" />
              <p className="text-sm font-medium text-slate-300">
                No watch history yet
              </p>
              <p className="mt-1 text-xs">
                Your playback progress will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {watchHistory.map((wp) => {
                const pct =
                  wp.durationSecs > 0
                    ? Math.min(100, Math.max(2, (wp.positionSecs / wp.durationSecs) * 100))
                    : 0;
                return (
                  <button
                    key={wp.id}
                    type="button"
                    onClick={() => openMediaDetails(wp.apiName, wp.mediaUrl)}
                    className="group flex items-center gap-3.5 rounded-2xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-3 text-left transition-colors hover:border-white/20"
                  >
                    <div className="relative h-20 w-14 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-control)]">
                      <ProxiedImage
                        src={wp.posterUrl}
                        alt={wp.title}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-white group-hover:text-blue-300">
                        {wp.title}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-slate-400">
                        {wp.episodeName ?? wp.apiName}
                      </p>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          {formatDuration(wp.positionSecs)}
                          {wp.durationSecs > 0
                            ? ` / ${formatDuration(wp.durationSecs)}`
                            : ''}
                        </span>
                        <span>{formatRelativeTime(wp.updatedAt)}</span>
                      </div>
                      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full bg-[var(--accent-brand)]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                    <Play className="h-4 w-4 shrink-0 text-[var(--text-secondary)] group-hover:text-[var(--accent-brand)]" />
                  </button>
                );
              })}
            </div>
          )
        ) : filteredLibrary.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 text-center text-slate-500">
            {tab === 'favorite' ? (
              <Heart className="mb-3 h-10 w-10 opacity-30" />
            ) : (
              <Bookmark className="mb-3 h-10 w-10 opacity-30" />
            )}
            <p className="text-sm font-medium text-[var(--text-secondary)]">
              No titles in {tab === 'all' ? 'your library' : LIBRARY_STATUS_LABELS[tab]}
            </p>
            <p className="mt-1 text-xs">
              {tab === 'favorite'
                ? 'Click the heart icon on any movie, series, or anime to favorite it.'
                : 'Open any movie or series and choose a bookmark status to track it here.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
            {filteredLibrary.map((item) => {
              const cardItem: SearchItem = {
                name: item.name,
                url: item.url,
                apiName: item.apiName,
                tvType: item.tvType,
                posterUrl: item.posterUrl,
                dubStatus: LIBRARY_STATUS_LABELS[item.status],
              };
              return (
                <MediaCard
                  key={item.id}
                  item={cardItem}
                  showProviderBadge
                  onSelect={() => openMediaDetails(item.apiName, item.url, cardItem)}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
