import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Cast,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Film,
  Heart,
  Layers,
  Loader2,
  Play,
  Share2,
  Star,
  Trash2,
  Tv,
  Users,
  X,
} from 'lucide-react';
import * as api from '../api/tauri';
import { MediaCard } from '../components/MediaCard';
import { ProxiedImage } from '../components/ProxiedImage';
import { StreamExtractorModal } from '../components/StreamExtractorModal';
import { useApp } from '../context/AppContext';
import { useWatchTogether } from '../context/WatchTogetherContext';
import type {
  DetectedPlayer,
  Episode,
  LibraryStatus,
  MediaDetails,
  SearchItem,
  StreamLink,
} from '../types/cloudstream';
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
  'favorite',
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
    setActiveTab,
    triggerGlobalSearch,
    library,
    refreshLibrary,
    watchHistory,
    notify,
  } = useApp();
  const wt = useWatchTogether();

  const [details, setDetails] = useState<MediaDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [bookmarkBusy, setBookmarkBusy] = useState(false);
  const [fallbackRecs, setFallbackRecs] = useState<SearchItem[]>([]);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);

  // Cast To modal state
  const [castModalOpen, setCastModalOpen] = useState(false);
  const [castLoading, setCastLoading] = useState(false);
  const [castError, setCastError] = useState<string | null>(null);
  const [castLinks, setCastLinks] = useState<StreamLink[]>([]);
  const [selectedCastIdx, setSelectedCastIdx] = useState(0);
  const [castLanUrl, setCastLanUrl] = useState<string | null>(null);
  const [castCopied, setCastCopied] = useState(false);
  const [castPlayers, setCastPlayers] = useState<DetectedPlayer[]>([]);
  const [launchingPlayer, setLaunchingPlayer] = useState<string | null>(null);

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
        setFallbackRecs([]);
        const firstSeason = res.episodes.find((e) => e.season != null)?.season ?? 1;
        setSelectedSeason(firstSeason);

        if (res.recommendations.length === 0) {
          const seedTag = res.tags.find((t) => t.trim().length >= 3);
          const seedWord = res.name
            .replace(/[^a-zA-Z0-9\s]/g, ' ')
            .split(/\s+/)
            .find((w) => w.length >= 4);
          const query = seedTag || seedWord;
          if (query) {
            api
              .searchProvider(res.apiName, query, 1)
              .then((items) => {
                if (!active) return;
                setFallbackRecs(
                  items.filter((it) => it.url !== res.url).slice(0, 10),
                );
              })
              .catch(() => {
                // ignore fallback search failures
              });
          }
        }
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

  const actorCards = useMemo(() => {
    if (!details) return [];
    if (details.actorProfiles && details.actorProfiles.length > 0) {
      return details.actorProfiles;
    }
    return details.actors.map((name) => ({
      name,
      imageUrl: null,
      role: null,
    }));
  }, [details]);

  const displayedRecommendations = useMemo(() => {
    if (!details) return [];
    return details.recommendations.length > 0
      ? details.recommendations
      : fallbackRecs;
  }, [details, fallbackRecs]);

  const isFavorited = libraryEntry?.status === 'favorite';

  const handleToggleFavorite = async () => {
    if (!details || bookmarkBusy) return;
    if (isFavorited) {
      await handleRemoveBookmark();
    } else {
      await handleBookmarkChange('favorite');
    }
  };

  const handleCopyShare = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setShareCopied(true);
      notify(`${label} copied to clipboard`, 'success');
      window.setTimeout(() => setShareCopied(false), 1800);
    } catch {
      notify('Could not copy to clipboard', 'error');
    }
  };

  const openCastModal = async () => {
    if (!details) return;
    const targetData =
      details.movieData || details.episodes[0]?.data || null;
    if (!targetData) {
      notify('No playable stream data found for casting', 'info');
      return;
    }

    setCastModalOpen(true);
    setCastLoading(true);
    setCastError(null);
    setCastLinks([]);
    setCastLanUrl(null);
    setSelectedCastIdx(0);

    try {
      const [linksRes, playersRes] = await Promise.all([
        api.getStreamLinks(details.apiName, targetData),
        api.detectExternalPlayers().catch(() => [] as DetectedPlayer[]),
      ]);
      setCastPlayers(playersRes);
      if (linksRes.links.length === 0) {
        setCastError('No stream links returned by provider.');
      } else {
        setCastLinks(linksRes.links);
        const first = linksRes.links[0];
        const lanUrl = await api.getCastStreamUrl(
          first.url,
          first.referer,
          first.headers,
          first.linkType,
        );
        setCastLanUrl(lanUrl);
      }
    } catch (err) {
      setCastError(extractErrorMessage(err));
    } finally {
      setCastLoading(false);
    }
  };

  const handleSelectCastLink = async (idx: number) => {
    setSelectedCastIdx(idx);
    const link = castLinks[idx];
    if (!link) return;
    setCastLanUrl(null);
    try {
      const lanUrl = await api.getCastStreamUrl(
        link.url,
        link.referer,
        link.headers,
        link.linkType,
      );
      setCastLanUrl(lanUrl);
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    }
  };

  const handleCastToExternalPlayer = async (player: DetectedPlayer) => {
    const link = castLinks[selectedCastIdx];
    if (!details || !link) return;
    setLaunchingPlayer(player.id);
    try {
      await api.launchExternalPlayer({
        playerId: player.id,
        url: link.url,
        referer: link.referer,
        title: details.name,
      });
      notify(`Casting "${details.name}" to ${player.name}`, 'success');
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setLaunchingPlayer(null);
    }
  };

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

  const latestTitleProgress = useMemo(() => {
    let latest: (typeof watchHistory)[number] | null = null;
    for (const wp of watchHistory) {
      if (wp.apiName === apiName && wp.mediaUrl === url && wp.positionSecs > 10) {
        if (!latest || wp.updatedAt > latest.updatedAt) {
          latest = wp;
        }
      }
    }
    return latest;
  }, [watchHistory, apiName, url]);

  const resumeSeriesTarget = useMemo(() => {
    if (!details || details.episodes.length === 0 || !latestTitleProgress) return null;
    const idx = details.episodes.findIndex(
      (ep) => ep.data === latestTitleProgress.episodeData,
    );
    if (idx < 0) return null;
    return {
      ep: details.episodes[idx],
      idx,
      positionSecs: latestTitleProgress.positionSecs,
    };
  }, [details, latestTitleProgress]);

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
  const movieProg = movieData
    ? progressMap.get(movieData) ??
      (latestTitleProgress
        ? {
            positionSecs: latestTitleProgress.positionSecs,
            durationSecs: latestTitleProgress.durationSecs,
          }
        : undefined)
    : undefined;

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
            className="mb-6 inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[var(--bg-control)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] backdrop-blur-md transition-colors hover:bg-[var(--bg-control-hover)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back
          </button>

          <div className="flex flex-col gap-6 md:flex-row">
            {/* Crisp Poster */}
            <div className="keep-dark-overlay h-72 w-48 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-[var(--bg-card)] shadow-2xl">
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
                <span className="rounded-md bg-[var(--bg-control)] px-2.5 py-0.5 font-medium text-[var(--text-primary)]">
                  {details.tvType}
                </span>
                {details.year && (
                  <span className="rounded-md bg-[var(--bg-control)] px-2.5 py-0.5 text-[var(--text-secondary)]">
                    {details.year}
                  </span>
                )}
                {details.contentRating && (
                  <span className="rounded-md border border-white/15 bg-[var(--bg-control)] px-2 py-0.5 font-semibold text-[var(--text-primary)]">
                    {details.contentRating}
                  </span>
                )}
                {details.rating != null && details.rating > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2.5 py-0.5 font-medium text-amber-400">
                    <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                    {details.rating.toFixed(1)}
                  </span>
                )}
                {details.durationMinutes != null && details.durationMinutes > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-control)] px-2.5 py-0.5 text-[var(--text-secondary)]">
                    <Clock className="h-3 w-3" />
                    {details.durationMinutes} min
                  </span>
                )}
                {Object.entries(details.externalIds || {}).map(([idKey, idVal]) => (
                  <span
                    key={idKey}
                    className="rounded-md bg-[var(--bg-control)] px-2 py-0.5 font-mono text-[10px] uppercase text-[var(--text-muted)]"
                  >
                    {idKey}: {idVal}
                  </span>
                ))}
              </div>

              <h1 className="mt-3 text-2xl font-bold tracking-tight text-white md:text-3xl">
                {details.name}
              </h1>

              {details.tags.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Genres:
                  </span>
                  {details.tags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => {
                        closeMediaDetails();
                        triggerGlobalSearch(tag);
                      }}
                      title={`Search "${tag}"`}
                      className="rounded-full border border-white/[0.08] bg-[var(--bg-control)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-brand)] hover:text-[var(--accent-brand)]"
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              )}

              {details.plot && (
                <p className="mt-4 max-w-3xl text-sm leading-relaxed text-[var(--text-secondary)]">
                  {details.plot}
                </p>
              )}

              {/* Actions */}
              <div className="mt-6 flex flex-wrap items-center gap-2.5">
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
                    onClick={() => {
                      if (resumeSeriesTarget) {
                        openEpisodeExtractor(resumeSeriesTarget.ep, resumeSeriesTarget.idx);
                      } else {
                        openEpisodeExtractor(details.episodes[0], 0);
                      }
                    }}
                    className="inline-flex items-center gap-2 rounded-full bg-[var(--accent-brand)] px-6 py-2.5 text-sm font-semibold text-[#14171C] shadow-lg transition-colors hover:bg-[var(--accent-brand-hover)]"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    {resumeSeriesTarget
                      ? `Resume S${resumeSeriesTarget.ep.season ?? 1}E${
                          resumeSeriesTarget.ep.episode ?? resumeSeriesTarget.idx + 1
                        } (${formatDuration(resumeSeriesTarget.positionSecs)})`
                      : 'Play Episode 1'}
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
                    className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-[var(--bg-control)] px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-[var(--bg-control-hover)]"
                  >
                    <Layers className="h-4 w-4" />
                    Sources
                  </button>
                )}

                {/* Add to Favorites Heart Button */}
                <button
                  type="button"
                  disabled={bookmarkBusy}
                  onClick={handleToggleFavorite}
                  title={isFavorited ? 'Remove from Favorites' : 'Add to Favorites'}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2.5 text-xs font-semibold transition-colors ${
                    isFavorited
                      ? 'border-[#EF4444]/40 bg-[#EF4444]/15 text-[#EF4444] hover:bg-[#EF4444]/25'
                      : 'border-white/10 bg-[var(--bg-control)] text-[var(--text-primary)] hover:bg-[var(--bg-control-hover)]'
                  }`}
                >
                  <Heart className={`h-4 w-4 ${isFavorited ? 'fill-current' : ''}`} />
                  {isFavorited ? 'Favorited' : 'Favorite'}
                </button>

                {/* Cast To Button */}
                {(movieData || details.episodes.length > 0) && (
                  <button
                    type="button"
                    onClick={openCastModal}
                    title="Cast stream to local network device or external player"
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[var(--bg-control)] px-4 py-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-control-hover)]"
                  >
                    <Cast className="h-4 w-4 text-[var(--accent-brand)]" />
                    Cast To
                  </button>
                )}

                {/* Watch Together Button */}
                {(movieData || details.episodes.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (wt.connected) {
                        const targetData = movieData || details.episodes[0]?.data;
                        const ep = details.episodes[0];
                        if (targetData) {
                          wt.broadcastMedia({
                            apiName: details.apiName,
                            mediaUrl: details.url,
                            title: details.name,
                            posterUrl: details.posterUrl ?? null,
                            episodeData: targetData,
                            episodeName: ep?.name ?? null,
                            season: ep?.season ?? null,
                            episode: ep?.episode ?? null,
                          });
                          notify(`Synced "${details.name}" to Watch Party`, 'success');
                          return;
                        }
                      }
                      closeMediaDetails();
                      setActiveTab('watch_together');
                    }}
                    title={
                      wt.connected
                        ? 'Sync this title with your Watch Together party'
                        : 'Open Watch Together to watch with friends'
                    }
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[var(--bg-control)] px-4 py-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-control-hover)]"
                  >
                    <Users className="h-4 w-4 text-emerald-400" />
                    {wt.connected ? 'Sync to Party' : 'Watch Together'}
                  </button>
                )}

                {/* Share Dropdown Button */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShareOpen((v) => !v)}
                    title="Share title & source URL"
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[var(--bg-control)] px-4 py-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-control-hover)]"
                  >
                    <Share2 className="h-4 w-4" />
                    Share
                  </button>

                  {shareOpen && (
                    <div className="absolute left-0 top-full z-30 mt-2 w-60 rounded-2xl border border-white/10 bg-[var(--bg-sidebar)] p-2 shadow-2xl">
                      <button
                        type="button"
                        onClick={() => {
                          handleCopyShare(
                            `${details.name}${details.year ? ` (${details.year})` : ''} — ${details.url}`,
                            'Title & URL',
                          );
                          setShareOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-control)]"
                      >
                        {shareCopied ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
                        )}
                        Copy Title & Link
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleCopyShare(details.url, 'Source URL');
                          setShareOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-control)]"
                      >
                        <Copy className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                        Copy Source URL
                      </button>
                      <a
                        href={details.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setShareOpen(false)}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-control)]"
                      >
                        <ExternalLink className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                        Open Source Page
                      </a>
                    </div>
                  )}
                </div>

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
                    className="bg-transparent text-xs font-medium text-[var(--text-primary)] focus:outline-none"
                  >
                    <option value="" className="bg-[var(--bg-stage)] text-[var(--text-primary)]">
                      Save to list...
                    </option>
                    {BOOKMARK_STATUSES.map((st) => (
                      <option
                        key={st}
                        value={st}
                        className="bg-[var(--bg-stage)] text-[var(--text-primary)]"
                      >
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
                      className="ml-1 rounded p-1 text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-red-400"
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

      {/* Cast, Episodes & Recommendations */}
      <div className="mx-auto max-w-6xl px-6 py-7 space-y-10">
        {actorCards.length > 0 && (
          <section>
            <div className="mb-3 flex items-center gap-2">
              <Users className="h-4 w-4 text-[var(--accent-brand)]" />
              <h2 className="text-lg font-semibold text-white">
                Cast & Crew ({actorCards.length})
              </h2>
            </div>
            <div className="no-scrollbar flex gap-3 overflow-x-auto pb-2">
              {actorCards.map((actor, idx) => {
                const initials = actor.name
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((part) => part[0]?.toUpperCase() ?? '')
                  .join('');
                return (
                  <div
                    key={`${actor.name}-${idx}`}
                    className="flex w-36 shrink-0 flex-col items-center rounded-2xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-3 text-center"
                  >
                    <div className="mb-2 h-14 w-14 overflow-hidden rounded-full bg-[var(--bg-control)] ring-1 ring-white/10">
                      <ProxiedImage
                        src={actor.imageUrl}
                        alt={actor.name}
                        fallback={
                          <span className="flex h-full w-full items-center justify-center text-xs font-bold text-[var(--accent-brand)]">
                            {initials || '?'}
                          </span>
                        }
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <p className="line-clamp-1 w-full text-xs font-semibold text-[var(--text-primary)]">
                      {actor.name}
                    </p>
                    {actor.role && (
                      <p className="mt-0.5 line-clamp-1 w-full text-[11px] text-[var(--text-secondary)]">
                        {actor.role}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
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
                      <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                        {ep.name || `Episode ${ep.episode ?? idx + 1}`}
                      </p>
                      {ep.description && (
                        <p className="mt-0.5 line-clamp-1 text-xs text-[var(--text-secondary)]">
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

        {displayedRecommendations.length > 0 && (
          <section>
            <h2 className="mb-3 text-lg font-semibold text-white">
              {details.recommendations.length > 0 ? 'Recommended' : 'More Like This'}
            </h2>
            <div className="flex gap-4 overflow-x-auto pb-2">
              {displayedRecommendations.map((rec, idx) => (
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

      {castModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-white/10 bg-[var(--bg-sidebar)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-6 py-4">
              <div className="flex items-center gap-2.5">
                <Cast className="h-4 w-4 text-[var(--accent-brand)]" />
                <div>
                  <h2 className="text-sm font-bold text-white">Cast To Device or Player</h2>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Stream over Wi-Fi / LAN or launch a local media player
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCastModalOpen(false)}
                className="rounded-full p-1.5 text-[var(--text-secondary)] hover:bg-white/[0.08] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              {castLoading ? (
                <div className="flex flex-col items-center justify-center py-12 text-[var(--text-secondary)]">
                  <Loader2 className="mb-3 h-7 w-7 animate-spin text-[var(--accent-brand)]" />
                  <p className="text-xs">Extracting stream sources for casting...</p>
                </div>
              ) : castError ? (
                <div className="rounded-2xl border border-red-500/25 bg-red-500/10 p-4 text-xs text-red-300">
                  {castError}
                </div>
              ) : (
                <>
                  {castLinks.length > 0 && (
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                        Stream Source
                      </label>
                      <select
                        value={selectedCastIdx}
                        onChange={(e) => handleSelectCastLink(Number(e.target.value))}
                        className="h-10 w-full rounded-xl bg-[var(--bg-control)] px-3.5 text-xs text-white focus:outline-none"
                      >
                        {castLinks.map((lnk, idx) => (
                          <option
                            key={`${lnk.url}-${idx}`}
                            value={idx}
                            className="bg-[var(--bg-stage)] text-[var(--text-primary)]"
                          >
                            {lnk.name || lnk.source} ·{' '}
                            {lnk.quality > 0 ? `${lnk.quality}p` : 'Auto'} ({lnk.linkType})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {castLanUrl && (
                    <div className="space-y-2 rounded-2xl border border-white/[0.06] bg-[var(--bg-stage)] p-4">
                      <div className="flex items-center gap-2 text-xs font-semibold text-white">
                        <Tv className="h-4 w-4 text-[var(--accent-brand)]" />
                        LAN Cast Stream URL (Smart TV / Chromecast / Mobile VLC)
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Open this URL in VLC Mobile, Web Video Caster, BubbleUPnP, or Kodi on any device on the same Wi-Fi network (includes referer & custom headers):
                      </p>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          value={castLanUrl}
                          className="h-9 min-w-0 flex-1 rounded-xl bg-[var(--bg-control)] px-3 font-mono text-[11px] text-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(castLanUrl);
                              setCastCopied(true);
                              notify('Cast URL copied', 'success');
                              window.setTimeout(() => setCastCopied(false), 1800);
                            } catch {
                              notify('Copy failed', 'error');
                            }
                          }}
                          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--accent-brand)] px-3.5 text-xs font-semibold text-[#14171C]"
                        >
                          {castCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          {castCopied ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    </div>
                  )}

                  {castPlayers.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-white">
                        Desktop / DLNA-Capable Players
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {castPlayers.map((pl) => (
                          <button
                            key={pl.id}
                            type="button"
                            disabled={launchingPlayer === pl.id}
                            onClick={() => handleCastToExternalPlayer(pl)}
                            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-control)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--bg-control-hover)] disabled:opacity-50"
                          >
                            {launchingPlayer === pl.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Play className="h-3.5 w-3.5 text-[var(--accent-brand)]" />
                            )}
                            Send to {pl.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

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
