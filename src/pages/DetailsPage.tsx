import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Clock,
  Download,
  Film,
  Layers,
  Loader2,
  Play,
  Star,
  Trash2,
} from 'lucide-react';
import * as api from '../api/tauri';
import { MediaCard } from '../components/MediaCard';
import { ProxiedImage } from '../components/ProxiedImage';
import { StreamExtractorModal } from '../components/StreamExtractorModal';
import { useApp } from '../context/AppContext';
import type { Episode, LibraryStatus, MediaDetails } from '../types/cloudstream';
import {
  extractErrorMessage,
  formatDuration,
  LIBRARY_STATUS_LABELS,
} from '../utils/format';

interface DetailsPageProps {
  apiName: string;
  url: string;
}

const BOOKMARK_STATUSES: LibraryStatus[] = [
  'watching',
  'plan_to_watch',
  'completed',
  'on_hold',
  'dropped',
];

export function DetailsPage({ apiName, url }: DetailsPageProps) {
  const {
    closeMediaDetails,
    openMediaDetails,
    library,
    refreshLibrary,
    watchHistory,
    notify,
  } = useApp();

  const [details, setDetails] = useState<MediaDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [bookmarkBusy, setBookmarkBusy] = useState(false);

  const [extractorTarget, setExtractorTarget] = useState<{
    episodeData: string;
    episodeName?: string | null;
    season?: number | null;
    episode?: number | null;
    currentEpisodeIndex?: number;
    startSecs?: number;
    autoPlayIfBuiltin?: boolean;
  } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    api
      .getMediaDetails(apiName, url)
      .then((res) => {
        if (!active) return;
        setDetails(res);
        const firstSeason = res.episodes.find((e) => e.season != null)?.season ?? 1;
        setSelectedSeason(firstSeason);
      })
      .catch((err) => {
        if (!active) return;
        setError(extractErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [apiName, url]);

  const libraryEntry = useMemo(
    () => library.find((item) => item.apiName === apiName && item.url === url),
    [library, apiName, url],
  );

  const seasons = useMemo(() => {
    if (!details) return [];
    const set = new Set<number>();
    for (const ep of details.episodes) {
      set.add(ep.season ?? 1);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [details]);

  const seasonEpisodes = useMemo(() => {
    if (!details) return [];
    if (seasons.length <= 1) return details.episodes;
    return details.episodes.filter((ep) => (ep.season ?? 1) === selectedSeason);
  }, [details, seasons, selectedSeason]);

  const progressMap = useMemo(() => {
    const map = new Map<string, { positionSecs: number; durationSecs: number }>();
    for (const wp of watchHistory) {
      if (wp.apiName === apiName && wp.mediaUrl === url) {
        map.set(wp.episodeData, {
          positionSecs: wp.positionSecs,
          durationSecs: wp.durationSecs,
        });
      }
    }
    return map;
  }, [watchHistory, apiName, url]);

  const handleBookmarkChange = async (status: LibraryStatus) => {
    if (!details) return;
    setBookmarkBusy(true);
    try {
      const id = libraryEntry?.id ?? `${details.apiName}::${details.url}`;
      await api.upsertLibraryItem({
        id,
        apiName: details.apiName,
        url: details.url,
        name: details.name,
        posterUrl: details.posterUrl ?? null,
        tvType: details.tvType,
        status,
        updatedAt: Math.floor(Date.now() / 1000),
      });
      await refreshLibrary();
      notify(`Saved to ${LIBRARY_STATUS_LABELS[status]}`, 'success');
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setBookmarkBusy(false);
    }
  };

  const handleRemoveBookmark = async () => {
    if (!libraryEntry) return;
    setBookmarkBusy(true);
    try {
      await api.removeLibraryItem(libraryEntry.id);
      await refreshLibrary();
      notify('Removed from library', 'info');
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setBookmarkBusy(false);
    }
  };

  const openEpisodeExtractor = (
    ep: Episode,
    idxInAll: number,
    autoPlayIfBuiltin = true,
  ) => {
    const prog = progressMap.get(ep.data);
    setExtractorTarget({
      episodeData: ep.data,
      episodeName:
        ep.name ||
        `S${ep.season ?? 1}E${ep.episode ?? idxInAll + 1}`,
      season: ep.season ?? null,
      episode: ep.episode ?? null,
      currentEpisodeIndex: idxInAll,
      startSecs: prog?.positionSecs ?? 0,
      autoPlayIfBuiltin,
    });
  };

  if (loading) {
    return (
      <div className="flex h-full flex-col items-center justify-center text-slate-400">
        <Loader2 className="mb-3 h-7 w-7 animate-spin text-blue-400" />
        <p className="text-sm">Loading details from {apiName}...</p>
      </div>
    );
  }

  if (error || !details) {
    return (
      <div className="p-6">
        <button
          type="button"
          onClick={closeMediaDetails}
          className="mb-4 inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#11141D] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#181C28]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back
        </button>
        <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-5 text-sm text-red-200">
          {error ?? 'Could not load media details.'}
        </div>
      </div>
    );
  }

  const movieData = details.movieData || (details.episodes.length === 1 ? details.episodes[0].data : null);
  const movieProg = movieData ? progressMap.get(movieData) : undefined;

  return (
    <div className="relative h-full overflow-y-auto">
      {/* Full-bleed blurred backdrop */}
      <div className="relative min-h-[340px] border-b border-white/[0.07]">
        <div className="absolute inset-0 overflow-hidden">
          <ProxiedImage
            src={details.backgroundPosterUrl ?? details.posterUrl}
            alt={details.name}
            className="h-full w-full object-cover opacity-30 blur-md scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[var(--bg-stage)] via-[var(--bg-stage)]/80 to-[var(--bg-stage)]/55" />
        </div>

        <div className="relative mx-auto max-w-6xl px-6 pt-5 pb-8">
          <button
            type="button"
            onClick={closeMediaDetails}
            className="mb-6 inline-flex items-center gap-2 rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-xs font-medium text-slate-200 backdrop-blur-md transition-colors hover:bg-black/60"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back
          </button>

          <div className="flex flex-col gap-6 md:flex-row">
            {/* Crisp Poster */}
            <div className="h-72 w-48 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-[var(--bg-card)] shadow-2xl">
              <ProxiedImage
                src={details.posterUrl}
                alt={details.name}
                className="h-full w-full object-cover"
              />
            </div>

            {/* Metadata */}
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-[var(--accent-brand-soft)] px-3 py-0.5 font-semibold text-[var(--accent-brand)]">
                  {details.apiName}
                </span>
                <span className="rounded-md bg-white/10 px-2.5 py-0.5 text-slate-200">
                  {details.tvType}
                </span>
                {details.year && (
                  <span className="rounded-md bg-white/[0.06] px-2.5 py-0.5 text-slate-300">
                    {details.year}
                  </span>
                )}
                {details.rating != null && details.rating > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2.5 py-0.5 font-medium text-amber-300">
                    <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                    {details.rating.toFixed(1)}
                  </span>
                )}
                {details.durationMinutes != null && details.durationMinutes > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-2.5 py-0.5 text-slate-300">
                    <Clock className="h-3 w-3" />
                    {details.durationMinutes} min
                  </span>
                )}
              </div>

              <h1 className="mt-3 text-2xl font-bold tracking-tight text-white md:text-3xl">
                {details.name}
              </h1>

              {details.tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {details.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-0.5 text-[11px] text-slate-300"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {details.plot && (
                <p className="mt-4 max-w-3xl text-sm leading-relaxed text-slate-300">
                  {details.plot}
                </p>
              )}

              {details.actors.length > 0 && (
                <p className="mt-3 text-xs text-slate-400">
                  <span className="font-medium text-slate-300">Cast: </span>
                  {details.actors.slice(0, 8).join(', ')}
                </p>
              )}

              {/* Actions */}
              <div className="mt-6 flex flex-wrap items-center gap-3">
                {movieData ? (
                  <button
                    type="button"
                    onClick={() =>
                      setExtractorTarget({
                        episodeData: movieData,
                        episodeName: null,
                        startSecs: movieProg?.positionSecs ?? 0,
                      })
                    }
                    className="inline-flex items-center gap-2 rounded-full bg-[var(--accent-brand)] px-6 py-2.5 text-sm font-semibold text-[#14171C] shadow-lg transition-colors hover:bg-[var(--accent-brand-hover)]"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    {movieProg && movieProg.positionSecs > 10
                      ? `Resume (${formatDuration(movieProg.positionSecs)})`
                      : 'Play Movie'}
                  </button>
                ) : details.episodes.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => openEpisodeExtractor(details.episodes[0], 0)}
                    className="inline-flex items-center gap-2 rounded-full bg-[var(--accent-brand)] px-6 py-2.5 text-sm font-semibold text-[#14171C] shadow-lg transition-colors hover:bg-[var(--accent-brand-hover)]"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    Play Episode 1
                  </button>
                ) : null}

                {(movieData || details.episodes.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (movieData) {
                        setExtractorTarget({
                          episodeData: movieData,
                          episodeName: null,
                          startSecs: movieProg?.positionSecs ?? 0,
                          autoPlayIfBuiltin: false,
                        });
                      } else if (details.episodes.length > 0) {
                        openEpisodeExtractor(details.episodes[0], 0, false);
                      }
                    }}
                    className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-[var(--bg-control)] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--bg-control-hover)]"
                  >
                    <Layers className="h-4 w-4" />
                    Sources
                  </button>
                )}

                {/* Library Status Selector */}
                <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-[var(--bg-control)] px-3.5 py-2">
                  <Bookmark
                    className={`h-4 w-4 ${
                      libraryEntry ? 'fill-[#F5B82E] text-[#F5B82E]' : 'text-[var(--text-secondary)]'
                    }`}
                  />
                  <select
                    aria-label="Library status"
                    disabled={bookmarkBusy}
                    value={libraryEntry?.status ?? ''}
                    onChange={(e) => {
                      const val = e.target.value as LibraryStatus;
                      if (val) handleBookmarkChange(val);
                    }}
                    className="bg-transparent text-xs font-medium text-slate-200 focus:outline-none"
                  >
                    <option value="" className="bg-[#11141D]">
                      Add to Library...
                    </option>
                    {BOOKMARK_STATUSES.map((st) => (
                      <option key={st} value={st} className="bg-[#11141D]">
                        {LIBRARY_STATUS_LABELS[st]}
                      </option>
                    ))}
                  </select>
                  {libraryEntry && (
                    <button
                      type="button"
                      disabled={bookmarkBusy}
                      onClick={handleRemoveBookmark}
                      title="Remove from Library"
                      className="ml-1 rounded p-1 text-slate-400 hover:bg-white/[0.06] hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Episodes & Recommendations */}
      <div className="mx-auto max-w-6xl px-6 py-7 space-y-10">
        {details.episodes.length > 0 && (
          <section>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-white">
                Episodes ({seasonEpisodes.length})
              </h2>
              {seasons.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {seasons.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSelectedSeason(s)}
                      className={`rounded-full px-3.5 py-1.5 text-xs transition-colors ${
                        selectedSeason === s
                          ? 'bg-[var(--pill-active-bg)] font-semibold text-[var(--pill-active-text)]'
                          : 'bg-[var(--bg-control)] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-control-hover)] hover:text-white'
                      }`}
                    >
                      Season {s}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {seasonEpisodes.map((ep, idx) => {
                const idxInAll = details.episodes.indexOf(ep);
                const prog = progressMap.get(ep.data);
                const pct =
                  prog && prog.durationSecs > 0
                    ? Math.min(100, (prog.positionSecs / prog.durationSecs) * 100)
                    : 0;

                return (
                  <div
                    key={`${ep.data}-${idx}`}
                    className="group flex items-center gap-3.5 overflow-hidden rounded-2xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-3 transition-colors hover:border-white/20"
                  >
                    {/* Episode thumbnail */}
                    <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-control)]">
                      <ProxiedImage
                        src={ep.posterUrl ?? details.posterUrl}
                        alt={ep.name}
                        fallback={<Film className="h-5 w-5 opacity-30" />}
                        className="h-full w-full object-cover"
                      />
                      {pct > 0 && (
                        <div className="absolute inset-x-0 bottom-0 h-1 bg-white/15">
                          <div
                            className="h-full bg-[var(--accent-brand)]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs font-medium text-[var(--accent-brand)]">
                        <span>
                          {ep.season != null ? `S${ep.season} ` : ''}
                          E{ep.episode ?? idx + 1}
                        </span>
                        {ep.runtimeMinutes ? (
                          <span className="text-slate-500">
                            · {ep.runtimeMinutes}m
                          </span>
                        ) : null}
                      </div>
                      <p className="truncate text-sm font-medium text-slate-100">
                        {ep.name || `Episode ${ep.episode ?? idx + 1}`}
                      </p>
                      {ep.description && (
                        <p className="mt-0.5 line-clamp-1 text-xs text-slate-400">
                          {ep.description}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEpisodeExtractor(ep, idxInAll, true)}
                        title="Play Episode"
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent-brand)] text-[#14171C] transition-colors hover:bg-[var(--accent-brand-hover)]"
                      >
                        <Play className="h-4 w-4 fill-current pl-0.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEpisodeExtractor(ep, idxInAll, false)}
                        title="Sources & Download"
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-control)] text-white transition-colors hover:bg-[var(--bg-control-hover)]"
                      >
                        <Download className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {details.recommendations.length > 0 && (
          <section>
            <h2 className="mb-3 text-lg font-semibold text-white">
              Recommended
            </h2>
            <div className="flex gap-4 overflow-x-auto pb-2">
              {details.recommendations.map((rec, idx) => (
                <MediaCard
                  key={`${rec.url}-${idx}`}
                  item={rec}
                  compact
                  onSelect={(it) => openMediaDetails(it.apiName, it.url, it)}
                />
              ))}
            </div>
          </section>
        )}
      </div>

      {extractorTarget && (
        <StreamExtractorModal
          apiName={details.apiName}
          mediaUrl={details.url}
          title={details.name}
          posterUrl={details.posterUrl}
          episodeData={extractorTarget.episodeData}
          episodeName={extractorTarget.episodeName}
          season={extractorTarget.season}
          episode={extractorTarget.episode}
          episodes={details.episodes}
          currentEpisodeIndex={extractorTarget.currentEpisodeIndex}
          startSecs={extractorTarget.startSecs}
          autoPlayIfBuiltin={extractorTarget.autoPlayIfBuiltin}
          onClose={() => setExtractorTarget(null)}
        />
      )}
    </div>
  );
}
