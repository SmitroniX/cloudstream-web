import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Captions,
  ChevronRight,
  ExternalLink,
  Gauge,
  Layers,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import * as api from '../api/tauri';
import { useApp, type PlaybackSession } from '../context/AppContext';
import { extractErrorMessage, formatDuration, qualityLabel } from '../utils/format';

interface VideoPlayerProps {
  session: PlaybackSession;
  onClose: () => void;
  onSessionChange: (next: PlaybackSession) => void;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export function VideoPlayer({
  session,
  onClose,
  onSessionChange,
}: VideoPlayerProps) {
  const { settings, notify } = useApp();
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const [streamSrc, setStreamSrc] = useState<string | null>(null);
  const [subtitleUrls, setSubtitleUrls] = useState<
    Array<{ lang: string; src: string }>
  >([]);
  const [selectedSubIndex, setSelectedSubIndex] = useState<number>(
    session.subtitles.length > 0 ? 0 : -1,
  );
  const [loadingStream, setLoadingStream] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(session.startSecs ?? 0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [activeDrawer, setActiveDrawer] = useState<
    'sources' | 'subtitles' | 'speed' | null
  >(null);
  const [nextEpBusy, setNextEpBusy] = useState(false);

  const activeLink = session.links[session.selectedLinkIndex] ?? session.links[0];

  const persistProgress = useCallback(
    (pos?: number, dur?: number) => {
      const video = videoRef.current;
      const positionSecs = pos ?? video?.currentTime ?? 0;
      const durationSecs = dur ?? video?.duration ?? 0;
      if (!Number.isFinite(positionSecs) || positionSecs <= 0) return;

      api
        .saveWatchProgress({
          id: `${session.apiName}::${session.mediaUrl}::${session.episodeData}`,
          apiName: session.apiName,
          mediaUrl: session.mediaUrl,
          episodeData: session.episodeData,
          title: session.title,
          episodeName: session.episodeName ?? null,
          season: session.season ?? null,
          episode: session.episode ?? null,
          posterUrl: session.posterUrl ?? null,
          positionSecs,
          durationSecs: Number.isFinite(durationSecs) ? durationSecs : 0,
          updatedAt: Math.floor(Date.now() / 1000),
        })
        .catch(() => {});
    },
    [session],
  );

  const revealHud = useCallback(() => {
    setHudVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      setHudVisible(false);
      setActiveDrawer(null);
    }, 3200);
  }, []);

  // Resolve local proxy URLs for stream & subtitles
  useEffect(() => {
    let cancelled = false;
    if (!activeLink) {
      setStreamError('No stream link selected.');
      setLoadingStream(false);
      return;
    }

    setLoadingStream(true);
    setStreamError(null);

    Promise.all([
      api.createStreamSession(
        activeLink.url,
        activeLink.referer,
        activeLink.headers,
        activeLink.linkType,
      ),
      Promise.all(
        session.subtitles.map(async (sub) => {
          try {
            const src = await api.createSubtitleUrl(sub.url, sub.headers);
            return { lang: sub.lang, src };
          } catch {
            return null;
          }
        }),
      ),
    ])
      .then(([resolvedStream, resolvedSubs]) => {
        if (cancelled) return;
        setStreamSrc(resolvedStream);
        const validSubs = resolvedSubs.filter(
          (s): s is { lang: string; src: string } => s !== null,
        );
        setSubtitleUrls(validSubs);
        if (validSubs.length > 0) {
          const prefIdx = validSubs.findIndex((s) =>
            s.lang
              .toLowerCase()
              .includes(settings.preferredLanguage.toLowerCase()),
          );
          setSelectedSubIndex(prefIdx >= 0 ? prefIdx : 0);
        } else {
          setSelectedSubIndex(-1);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setStreamError(extractErrorMessage(err));
        setLoadingStream(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeLink, session.subtitles, settings.preferredLanguage]);

  // Attach hls.js or native <video> source
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !streamSrc || !activeLink) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const isHls =
      activeLink.linkType === 'M3u8' ||
      activeLink.url.toLowerCase().includes('.m3u8');

    const applyInitialSeek = () => {
      const target = session.startSecs ?? currentTime;
      if (target > 1 && Number.isFinite(target)) {
        video.currentTime = target;
      }
      video.playbackRate = playbackRate;
      video.play().catch(() => {});
      setLoadingStream(false);
    };

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
      });
      hlsRef.current = hls;
      hls.loadSource(streamSrc);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, applyInitialSeek);
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          setStreamError(`HLS playback error: ${data.details}`);
          setLoadingStream(false);
        }
      });
    } else {
      video.src = streamSrc;
      const onLoaded = () => applyInitialSeek();
      video.addEventListener('loadedmetadata', onLoaded, { once: true });
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streamSrc]);

  // Apply subtitle track active mode
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const tracks = video.textTracks;
    for (let i = 0; i < tracks.length; i += 1) {
      tracks[i].mode = i === selectedSubIndex ? 'showing' : 'hidden';
    }
  }, [selectedSubIndex, subtitleUrls]);

  // Periodic watch progress save every 5 seconds while playing
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      persistProgress();
    }, 5000);
    return () => window.clearInterval(id);
  }, [playing, persistProgress]);

  // Save on unmount
  useEffect(() => {
    return () => {
      persistProgress();
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [persistProgress]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
    revealHud();
  }, [revealHud]);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
    revealHud();
  }, [revealHud]);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
    revealHud();
  }, [revealHud]);

  const handleClose = useCallback(() => {
    persistProgress();
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    onClose();
  }, [onClose, persistProgress]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const video = videoRef.current;
      if (!video) return;
      switch (e.key) {
        case ' ':
          e.preventDefault();
          togglePlay();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          video.currentTime = Math.max(0, video.currentTime - 10);
          revealHud();
          break;
        case 'ArrowRight':
          e.preventDefault();
          video.currentTime = Math.min(
            video.duration || video.currentTime + 10,
            video.currentTime + 10,
          );
          revealHud();
          break;
        case 'ArrowUp': {
          e.preventDefault();
          const nextVol = Math.min(1, video.volume + 0.1);
          video.volume = nextVol;
          video.muted = false;
          setVolume(nextVol);
          setMuted(false);
          revealHud();
          break;
        }
        case 'ArrowDown': {
          e.preventDefault();
          const nextVol = Math.max(0, video.volume - 0.1);
          video.volume = nextVol;
          setVolume(nextVol);
          revealHud();
          break;
        }
        case 'm':
        case 'M':
          e.preventDefault();
          toggleMute();
          break;
        case 'f':
        case 'F':
          e.preventDefault();
          toggleFullscreen();
          break;
        case 'Escape':
          e.preventDefault();
          if (activeDrawer) {
            setActiveDrawer(null);
          } else if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          } else {
            handleClose();
          }
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeDrawer, handleClose, revealHud, toggleFullscreen, toggleMute, togglePlay]);

  const hasNextEpisode =
    session.episodes &&
    session.currentEpisodeIndex != null &&
    session.currentEpisodeIndex < session.episodes.length - 1;

  const handleNextEpisode = async () => {
    if (!session.episodes || session.currentEpisodeIndex == null) return;
    const nextIdx = session.currentEpisodeIndex + 1;
    const nextEp = session.episodes[nextIdx];
    if (!nextEp) return;
    setNextEpBusy(true);
    persistProgress();
    try {
      const res = await api.getStreamLinks(session.apiName, nextEp.data);
      const sortedLinks = [...res.links].sort(
        (a, b) => (b.quality || 0) - (a.quality || 0),
      );
      if (sortedLinks.length === 0) {
        notify('No stream links found for next episode', 'error');
        return;
      }
      onSessionChange({
        ...session,
        episodeData: nextEp.data,
        episodeName:
          nextEp.name || `S${nextEp.season ?? 1}E${nextEp.episode ?? nextIdx + 1}`,
        season: nextEp.season ?? null,
        episode: nextEp.episode ?? null,
        links: sortedLinks,
        subtitles: res.subtitles ?? [],
        selectedLinkIndex: 0,
        startSecs: 0,
        currentEpisodeIndex: nextIdx,
      });
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    } finally {
      setNextEpBusy(false);
    }
  };

  const handleOpenExternal = async () => {
    if (!activeLink) return;
    const playerId =
      settings.playerMode === 'mpv' ||
      settings.playerMode === 'vlc' ||
      settings.playerMode === 'custom'
        ? settings.playerMode
        : 'mpv';

    try {
      const subUrl =
        selectedSubIndex >= 0 && subtitleUrls[selectedSubIndex]
          ? subtitleUrls[selectedSubIndex].src
          : null;
      await api.launchExternalPlayer({
        playerId,
        url: activeLink.url,
        referer: activeLink.referer,
        headers: activeLink.headers,
        subtitleUrl: subUrl,
        title: session.episodeName
          ? `${session.title} - ${session.episodeName}`
          : session.title,
        startSecs: videoRef.current?.currentTime ?? currentTime,
      });
      videoRef.current?.pause();
      notify(`Opened in ${playerId.toUpperCase()}`, 'success');
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    }
  };

  const cueStyleCss = useMemo(() => {
    const bgAlpha = Math.min(1, Math.max(0, settings.subtitleBgOpacity));
    return `
      .cs-theater-video::cue {
        font-size: ${settings.subtitleFontSize}px;
        color: ${settings.subtitleColor};
        background-color: rgba(0, 0, 0, ${bgAlpha});
      }
    `;
  }, [settings.subtitleBgOpacity, settings.subtitleColor, settings.subtitleFontSize]);

  return (
    <div
      ref={containerRef}
      onMouseMove={revealHud}
      className="fixed inset-0 z-[60] flex flex-col bg-black select-none"
    >
      <style>{cueStyleCss}</style>

      {/* Video Surface */}
      <div
        onClick={togglePlay}
        className="relative flex flex-1 items-center justify-center overflow-hidden"
      >
        <video
          ref={videoRef}
          crossOrigin="anonymous"
          playsInline
          onPlay={() => setPlaying(true)}
          onPause={() => {
            setPlaying(false);
            persistProgress();
          }}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onDurationChange={(e) => setDuration(e.currentTarget.duration)}
          onWaiting={() => setLoadingStream(true)}
          onPlaying={() => setLoadingStream(false)}
          className="cs-theater-video h-full w-full object-contain"
        >
          {subtitleUrls.map((sub, idx) => (
            <track
              key={`${sub.src}-${idx}`}
              kind="subtitles"
              label={sub.lang}
              src={sub.src}
              default={idx === selectedSubIndex}
            />
          ))}
        </video>

        {loadingStream && !streamError && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30">
            <Loader2 className="h-10 w-10 animate-spin text-blue-400" />
          </div>
        )}

        {streamError && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute max-w-md rounded-2xl border border-red-500/30 bg-[#11141D]/95 p-6 text-center shadow-2xl"
          >
            <p className="text-sm font-semibold text-red-300">Playback Error</p>
            <p className="mt-1.5 text-xs text-slate-300">{streamError}</p>
            <div className="mt-4 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => setActiveDrawer('sources')}
                className="rounded-lg bg-blue-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-400"
              >
                Switch Source
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="rounded-lg border border-white/10 px-3.5 py-1.5 text-xs text-slate-200 hover:bg-white/10"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Top HUD */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/85 via-black/40 to-transparent px-6 py-4 transition-opacity duration-300 ${
          hudVisible || !playing ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div className="pointer-events-auto flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={handleClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-white backdrop-blur-md hover:bg-white/20"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-white">
              {session.title}
            </h2>
            <p className="truncate text-xs text-slate-300">
              {session.episodeName ? `${session.episodeName} · ` : ''}
              {activeLink?.source} ({qualityLabel(activeLink?.quality)})
            </p>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={handleOpenExternal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/50 px-3 py-1.5 text-xs font-medium text-slate-100 backdrop-blur-md hover:bg-white/15"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            External Player
          </button>
        </div>
      </div>

      {/* Bottom HUD */}
      <div
        className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-6 pt-8 pb-5 transition-opacity duration-300 ${
          hudVisible || !playing || activeDrawer ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Seek Bar */}
        <div className="mb-3 flex items-center gap-3">
          <span className="w-12 text-right text-xs font-mono text-slate-200">
            {formatDuration(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={duration > 0 ? duration : 100}
            step={0.5}
            value={Math.min(currentTime, duration || 100)}
            onChange={(e) => {
              const next = Number(e.target.value);
              if (videoRef.current) videoRef.current.currentTime = next;
              setCurrentTime(next);
            }}
            className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-white/20 accent-blue-500"
          />
          <span className="w-12 text-xs font-mono text-slate-400">
            {formatDuration(duration)}
          </span>
        </div>

        {/* Control Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={togglePlay}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500 text-white hover:bg-blue-400"
            >
              {playing ? (
                <Pause className="h-5 w-5 fill-current" />
              ) : (
                <Play className="h-5 w-5 fill-current pl-0.5" />
              )}
            </button>

            {hasNextEpisode && (
              <button
                type="button"
                disabled={nextEpBusy}
                onClick={handleNextEpisode}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-medium text-white hover:bg-white/20 disabled:opacity-50"
              >
                {nextEpBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <SkipForward className="h-3.5 w-3.5" />
                )}
                Next Ep
              </button>
            )}

            <div className="ml-2 flex items-center gap-2">
              <button
                type="button"
                onClick={toggleMute}
                className="rounded-lg p-2 text-slate-200 hover:bg-white/10"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="h-4 w-4" />
                ) : (
                  <Volume2 className="h-4 w-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (videoRef.current) {
                    videoRef.current.volume = val;
                    videoRef.current.muted = val === 0;
                  }
                  setVolume(val);
                  setMuted(val === 0);
                }}
                className="h-1 w-20 cursor-pointer accent-blue-400"
              />
            </div>
          </div>

          <div className="relative flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setActiveDrawer((d) => (d === 'speed' ? null : 'speed'))
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:bg-white/20"
            >
              <Gauge className="h-3.5 w-3.5" />
              {playbackRate}x
            </button>

            <button
              type="button"
              onClick={() =>
                setActiveDrawer((d) => (d === 'subtitles' ? null : 'subtitles'))
              }
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                selectedSubIndex >= 0
                  ? 'bg-blue-500/25 text-blue-200 border border-blue-400/30'
                  : 'bg-white/10 text-slate-100 hover:bg-white/20'
              }`}
            >
              <Captions className="h-3.5 w-3.5" />
              Subtitles
            </button>

            <button
              type="button"
              onClick={() =>
                setActiveDrawer((d) => (d === 'sources' ? null : 'sources'))
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:bg-white/20"
            >
              <Layers className="h-3.5 w-3.5" />
              {qualityLabel(activeLink?.quality)}
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              className="rounded-lg bg-white/10 p-2 text-slate-100 hover:bg-white/20"
            >
              {isFullscreen ? (
                <Minimize className="h-4 w-4" />
              ) : (
                <Maximize className="h-4 w-4" />
              )}
            </button>

            {/* Popover Drawers */}
            {activeDrawer === 'speed' && (
              <div className="absolute right-0 bottom-12 w-36 rounded-xl border border-white/10 bg-[#11141D]/95 p-1.5 shadow-2xl backdrop-blur-md">
                {SPEEDS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => {
                      setPlaybackRate(spd);
                      if (videoRef.current) videoRef.current.playbackRate = spd;
                      setActiveDrawer(null);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-xs ${
                      playbackRate === spd
                        ? 'bg-blue-500/20 text-blue-300 font-semibold'
                        : 'text-slate-200 hover:bg-white/[0.06]'
                    }`}
                  >
                    <span>{spd}x</span>
                    {playbackRate === spd && <ChevronRight className="h-3 w-3" />}
                  </button>
                ))}
              </div>
            )}

            {activeDrawer === 'subtitles' && (
              <div className="absolute right-0 bottom-12 max-h-60 w-56 overflow-y-auto rounded-xl border border-white/10 bg-[#11141D]/95 p-1.5 shadow-2xl backdrop-blur-md">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSubIndex(-1);
                    setActiveDrawer(null);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-xs ${
                    selectedSubIndex === -1
                      ? 'bg-blue-500/20 text-blue-300 font-semibold'
                      : 'text-slate-200 hover:bg-white/[0.06]'
                  }`}
                >
                  Off
                </button>
                {subtitleUrls.map((sub, idx) => (
                  <button
                    key={`${sub.src}-${idx}`}
                    type="button"
                    onClick={() => {
                      setSelectedSubIndex(idx);
                      setActiveDrawer(null);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-xs ${
                      selectedSubIndex === idx
                        ? 'bg-blue-500/20 text-blue-300 font-semibold'
                        : 'text-slate-200 hover:bg-white/[0.06]'
                    }`}
                  >
                    <span className="truncate">{sub.lang}</span>
                  </button>
                ))}
              </div>
            )}

            {activeDrawer === 'sources' && (
              <div className="absolute right-0 bottom-12 max-h-64 w-72 overflow-y-auto rounded-xl border border-white/10 bg-[#11141D]/95 p-1.5 shadow-2xl backdrop-blur-md">
                {session.links.map((link, idx) => (
                  <button
                    key={`${link.url}-${idx}`}
                    type="button"
                    onClick={() => {
                      const pos = videoRef.current?.currentTime ?? currentTime;
                      onSessionChange({
                        ...session,
                        selectedLinkIndex: idx,
                        startSecs: pos,
                      });
                      setActiveDrawer(null);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs ${
                      idx === session.selectedLinkIndex
                        ? 'bg-blue-500/20 text-blue-300 font-semibold'
                        : 'text-slate-200 hover:bg-white/[0.06]'
                    }`}
                  >
                    <span className="truncate">{link.name || link.source}</span>
                    <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px]">
                      {qualityLabel(link.quality)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
