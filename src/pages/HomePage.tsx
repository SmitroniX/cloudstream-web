import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronRight,
  Loader2,
  Play,
  Puzzle,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import * as api from '../api/tauri';
import { MediaCard } from '../components/MediaCard';
import { ProxiedImage } from '../components/ProxiedImage';
import { StreamExtractorModal } from '../components/StreamExtractorModal';
import { useApp } from '../context/AppContext';
import type { HomePageSection, SearchItem, WatchProgress } from '../types/cloudstream';
import { extractErrorMessage, formatDuration } from '../utils/format';

export function HomePage() {
  const {
    activeProvider,
    providers,
    watchHistory,
    openMediaDetails,
    setActiveTab,
    notify,
  } = useApp();

  const [sections, setSections] = useState<HomePageSection[]>([]);
  const [page, setPage] = useState(1);
  const [hasNext, setHasNext] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [heroBusy, setHeroBusy] = useState(false);

  const [resumeTarget, setResumeTarget] = useState<{
    apiName: string;
    mediaUrl: string;
    title: string;
    posterUrl?: string | null;
    episodeData: string;
    episodeName?: string | null;
    season?: number | null;
    episode?: number | null;
    startSecs: number;
  } | null>(null);

  const loadHomePage = useCallback(
    async (providerName: string, pageNum: number, append: boolean) => {
      if (!providerName) {
        setSections([]);
        setHasNext(false);
        return;
      }
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const res = await api.getHomePage(providerName, pageNum);
        setSections((prev) => {
          if (!append) return res.sections;
          const merged = [...prev];
          for (const incoming of res.sections) {
            const existingIdx = merged.findIndex(
              (s) => s.name === incoming.name,
            );
            if (existingIdx >= 0) {
              merged[existingIdx] = {
                ...merged[existingIdx],
                items: [...merged[existingIdx].items, ...incoming.items],
              };
            } else {
              merged.push(incoming);
            }
          }
          return merged;
        });
        setPage(pageNum);
        setHasNext(res.hasNext);
      } catch (err) {
        setError(extractErrorMessage(err));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [],
  );

  useEffect(() => {
    loadHomePage(activeProvider, 1, false);
  }, [activeProvider, loadHomePage]);

  const heroItem: SearchItem | undefined = sections
    .flatMap((s) => s.items)
    .find((item) => item.posterUrl);

  const handleHeroPlay = async (item: SearchItem) => {
    setHeroBusy(true);
    try {
      const details = await api.getMediaDetails(item.apiName, item.url);
      const data = details.movieData || details.episodes[0]?.data;
      if (data) {
        const ep = details.episodes[0];
        setResumeTarget({
          apiName: details.apiName,
          mediaUrl: details.url,
          title: details.name,
          posterUrl: details.posterUrl,
          episodeData: data,
          episodeName: ep?.name ?? null,
          season: ep?.season ?? null,
          episode: ep?.episode ?? null,
          startSecs: 0,
        });
      } else {
        openMediaDetails(item.apiName, item.url, item);
      }
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
      openMediaDetails(item.apiName, item.url, item);
    } finally {
      setHeroBusy(false);
    }
  };

  const handleResumeProgress = (wp: WatchProgress) => {
    setResumeTarget({
      apiName: wp.apiName,
      mediaUrl: wp.mediaUrl,
      title: wp.title,
      posterUrl: wp.posterUrl,
      episodeData: wp.episodeData,
      episodeName: wp.episodeName,
      season: wp.season,
      episode: wp.episode,
      startSecs: wp.positionSecs,
    });
  };

  if (providers.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="max-w-lg rounded-2xl border border-white/[0.08] bg-[#11141D] p-8 text-center shadow-2xl">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-500/15 text-blue-400 border border-blue-400/20">
            <Puzzle className="h-7 w-7" />
          </div>
          <h1 className="text-xl font-semibold text-white">
            No CloudStream Extensions Loaded
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-slate-400">
            Add a CloudStream repository URL (<code className="text-blue-300">repo.json</code>) or import a local{' '}
            <code className="text-blue-300">.cs3</code> extension file to start browsing movies, series, and anime.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setActiveTab('extensions')}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-500/25 transition-colors hover:bg-blue-400"
            >
              Open Extensions Manager
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto px-6 py-5 space-y-8">
      {/* Hero Banner */}
      {heroItem && (
        <section className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#11141D]">
          <div className="absolute inset-0">
            <ProxiedImage
              src={heroItem.posterUrl}
              referer={heroItem.posterHeaders?.Referer ?? heroItem.posterHeaders?.referer}
              alt={heroItem.name}
              className="h-full w-full object-cover opacity-35 blur-sm scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#090B10] via-[#090B10]/85 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#090B10] via-transparent to-transparent" />
          </div>

          <div className="relative flex flex-col gap-6 p-6 md:flex-row md:items-end md:p-8 min-h-[260px]">
            <div className="hidden sm:block h-44 w-28 shrink-0 overflow-hidden rounded-xl border border-white/15 shadow-2xl">
              <ProxiedImage
                src={heroItem.posterUrl}
                referer={heroItem.posterHeaders?.Referer ?? heroItem.posterHeaders?.referer}
                alt={heroItem.name}
                className="h-full w-full object-cover"
              />
            </div>

            <div className="flex-1 max-w-2xl">
              <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-blue-400/25 bg-blue-500/15 px-2.5 py-0.5 text-[11px] font-medium text-blue-300">
                <Sparkles className="h-3 w-3" />
                Featured on {activeProvider}
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-white md:text-3xl">
                {heroItem.name}
              </h1>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-300">
                <span className="rounded-md bg-white/10 px-2 py-0.5">
                  {heroItem.tvType}
                </span>
                {heroItem.year && <span>{heroItem.year}</span>}
                {heroItem.quality && (
                  <span className="rounded-md bg-blue-500/20 px-2 py-0.5 text-blue-300">
                    {heroItem.quality}
                  </span>
                )}
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={heroBusy}
                  onClick={() => handleHeroPlay(heroItem)}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-500/30 transition-colors hover:bg-blue-400 disabled:opacity-60"
                >
                  {heroBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4 fill-current" />
                  )}
                  Play Now
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openMediaDetails(heroItem.apiName, heroItem.url, heroItem)
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2.5 text-sm font-medium text-slate-100 backdrop-blur-md transition-colors hover:bg-white/[0.12]"
                >
                  View Details
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Continue Watching Shelf */}
      {watchHistory.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold tracking-tight text-white">
              Continue Watching
            </h2>
            <button
              type="button"
              onClick={() => setActiveTab('library')}
              className="text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              View History
            </button>
          </div>
          <div className="flex gap-4 overflow-x-auto pb-2">
            {watchHistory.slice(0, 12).map((wp) => {
              const pct =
                wp.durationSecs > 0
                  ? Math.min(100, Math.max(3, (wp.positionSecs / wp.durationSecs) * 100))
                  : 0;
              return (
                <div
                  key={wp.id}
                  className="group relative w-[235px] shrink-0 overflow-hidden rounded-xl border border-white/[0.07] bg-[#11141D] transition-all hover:border-blue-400/40"
                >
                  <button
                    type="button"
                    onClick={() => handleResumeProgress(wp)}
                    className="relative block h-32 w-full overflow-hidden text-left"
                  >
                    <ProxiedImage
                      src={wp.posterUrl}
                      alt={wp.title}
                      className="h-full w-full object-cover opacity-80 transition-transform duration-300 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#11141D] via-black/30 to-transparent" />
                    <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-500 text-white shadow-lg">
                        <Play className="h-4 w-4 fill-current pl-0.5" />
                      </div>
                    </div>
                    <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-[11px] font-medium text-slate-200">
                      <span>{formatDuration(wp.positionSecs)}</span>
                      {wp.durationSecs > 0 && (
                        <span className="text-slate-400">
                          {formatDuration(wp.durationSecs)}
                        </span>
                      )}
                    </div>
                    <div className="absolute inset-x-0 bottom-0 h-1 bg-white/10">
                      <div
                        className="h-full bg-blue-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => openMediaDetails(wp.apiName, wp.mediaUrl)}
                    className="block w-full px-3 py-2.5 text-left"
                  >
                    <p className="truncate text-xs font-semibold text-slate-100 group-hover:text-blue-300">
                      {wp.title}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-slate-400">
                      {wp.episodeName ?? wp.apiName}
                    </p>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Provider Sections */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 text-slate-400">
          <Loader2 className="mb-3 h-7 w-7 animate-spin text-blue-400" />
          <p className="text-sm">Loading home feed from {activeProvider}...</p>
        </div>
      ) : error ? (
        <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-5 text-sm text-red-200">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-semibold">Failed to load {activeProvider}</p>
              <p className="mt-1 text-xs text-red-300/80">{error}</p>
            </div>
            <button
              type="button"
              onClick={() => loadHomePage(activeProvider, 1, false)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-red-500/20 px-3 py-1.5 text-xs font-medium text-red-100 hover:bg-red-500/30"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          {sections.map((section) => (
            <section key={section.name}>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-semibold tracking-tight text-white">
                  {section.name}
                </h2>
                <span className="text-xs text-slate-500">
                  {section.items.length} items
                </span>
              </div>
              {section.isHorizontal ? (
                <div className="flex gap-4 overflow-x-auto pb-2">
                  {section.items.map((item, idx) => (
                    <MediaCard
                      key={`${item.url}-${idx}`}
                      item={item}
                      compact
                      onSelect={(it) => openMediaDetails(it.apiName, it.url, it)}
                    />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
                  {section.items.map((item, idx) => (
                    <MediaCard
                      key={`${item.url}-${idx}`}
                      item={item}
                      onSelect={(it) => openMediaDetails(it.apiName, it.url, it)}
                    />
                  ))}
                </div>
              )}
            </section>
          ))}

          {hasNext && (
            <div className="flex justify-center pt-2 pb-6">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => loadHomePage(activeProvider, page + 1, true)}
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-[#11141D] px-6 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-blue-400/40 hover:bg-[#181C28] disabled:opacity-50"
              >
                {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
                Load More
              </button>
            </div>
          )}
        </div>
      )}

      {resumeTarget && (
        <StreamExtractorModal
          apiName={resumeTarget.apiName}
          mediaUrl={resumeTarget.mediaUrl}
          title={resumeTarget.title}
          posterUrl={resumeTarget.posterUrl}
          episodeData={resumeTarget.episodeData}
          episodeName={resumeTarget.episodeName}
          season={resumeTarget.season}
          episode={resumeTarget.episode}
          startSecs={resumeTarget.startSecs}
          onClose={() => setResumeTarget(null)}
        />
      )}
    </div>
  );
}
