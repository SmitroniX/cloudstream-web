import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { listen } from '@tauri-apps/api/event';
import * as api from '../api/tauri';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type Episode,
  type LibraryItem,
  type LoadLinksResult,
  type NavTab,
  type ProviderInfo,
  type RuntimeBootState,
  type RuntimeStatus,
  type SearchItem,
  type SidebarMode,
  type StreamLink,
  type StreamLinkFoundEvent,
  type SubtitleTrack,
  type ThemeName,
  type UiLayout,
  type WatchProgress,
} from '../types/cloudstream';
import { extractErrorMessage } from '../utils/format';

export interface SelectedMedia {
  apiName: string;
  url: string;
  preview?: SearchItem;
}

export interface ResumeTarget {
  apiName: string;
  mediaUrl: string;
  title: string;
  posterUrl?: string | null;
  episodeData: string;
  episodeName?: string | null;
  season?: number | null;
  episode?: number | null;
  episodes?: Episode[];
  currentEpisodeIndex?: number;
  startSecs: number;
  tvType?: string | null;
  externalIds?: Record<string, string> | null;
}

export interface PlaybackSession {
  apiName: string;
  mediaUrl: string;
  title: string;
  posterUrl?: string | null;
  episodeData: string;
  episodeName?: string | null;
  season?: number | null;
  episode?: number | null;
  links: StreamLink[];
  subtitles: SubtitleTrack[];
  selectedLinkIndex: number;
  startSecs?: number;
  episodes?: Episode[];
  currentEpisodeIndex?: number;
  extractionStreamId?: string | null;
  extractingMore?: boolean;
  tvType?: string | null;
  externalIds?: Record<string, string> | null;
}

export interface ToastMessage {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
}

interface AppContextValue {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  canGoBack: boolean;
  goBack: () => void;
  providers: ProviderInfo[];
  activeProvider: string;
  setActiveProvider: (name: string) => void;
  runtimeStatus: RuntimeStatus | null;
  runtimeBootState: RuntimeBootState;
  settings: AppSettings;
  settingsLoaded: boolean;
  updateSettings: (next: AppSettings) => Promise<void>;
  effectiveTheme: 'light' | 'dark' | 'amoled' | 'slate';
  setThemeMode: (mode: ThemeName) => void;
  cycleThemeMode: () => void;
  uiLayout: UiLayout;
  setUiLayout: (layout: UiLayout) => void;
  sidebarMode: SidebarMode;
  cycleSidebarMode: () => void;
  library: LibraryItem[];
  refreshLibrary: () => Promise<void>;
  toggleLibraryBookmark: (item: SearchItem) => Promise<void>;
  watchHistory: WatchProgress[];
  refreshWatchHistory: () => Promise<void>;
  refreshRuntimeAndProviders: () => Promise<void>;
  selectedMedia: SelectedMedia | null;
  openMediaDetails: (apiName: string, url: string, preview?: SearchItem) => void;
  closeMediaDetails: () => void;
  resumeTarget: ResumeTarget | null;
  openResumeModal: (target: ResumeTarget | WatchProgress) => void;
  closeResumeModal: () => void;
  activePlayback: PlaybackSession | null;
  startPlayback: (session: PlaybackSession) => void;
  registerStreamExtraction: (
    streamId: string,
    promise: Promise<LoadLinksResult>,
  ) => void;
  closePlayback: () => void;
  globalSearchQuery: string;
  setGlobalSearchQuery: (q: string) => void;
  triggerGlobalSearch: (q: string) => void;
  pendingRepoPreviewUrl: string | null;
  setPendingRepoPreviewUrl: (url: string | null) => void;
  openRepoPreview: (url: string) => void;
  homeRefreshNonce: number;
  triggerRefreshHome: () => void;
  toasts: ToastMessage[];
  notify: (message: string, tone?: 'info' | 'success' | 'error') => void;
  dismissToast: (id: number) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function isWatchProgress(
  target: ResumeTarget | WatchProgress,
): target is WatchProgress {
  return 'positionSecs' in target;
}

interface NavHistoryEntry {
  tab: NavTab;
  media: SelectedMedia | null;
}

const ACTIVE_PROVIDER_STORAGE_KEY = 'cs_active_provider';
const V026_DEFAULTS_MIGRATED_KEY = 'cs_v026_defaults_applied';

const VALID_UI_LAYOUTS: ReadonlySet<UiLayout> = new Set([
  'serivia',
  'topbar',
  'dock',
  'bento',
]);

function normalizeUiLayout(layout?: string | null): UiLayout {
  if (layout && VALID_UI_LAYOUTS.has(layout as UiLayout)) {
    return layout as UiLayout;
  }
  return 'bento';
}

function readStoredActiveProvider(): string {
  try {
    return localStorage.getItem(ACTIVE_PROVIDER_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function writeStoredActiveProvider(name: string): void {
  try {
    localStorage.setItem(ACTIVE_PROVIDER_STORAGE_KEY, name);
  } catch {
    // ignore storage errors
  }
}

function mergeUniqueLinks(
  existing: StreamLink[],
  incoming: StreamLink[],
): StreamLink[] {
  const seen = new Set(existing.map((l) => l.url));
  let added = false;
  const combined = [...existing];
  for (const link of incoming) {
    if (!link?.url || seen.has(link.url)) continue;
    seen.add(link.url);
    combined.push(link);
    added = true;
  }
  if (!added) return existing;
  return combined.sort((a, b) => (b.quality || 0) - (a.quality || 0));
}

function mergeUniqueSubtitles(
  existing: SubtitleTrack[],
  incoming: SubtitleTrack[],
): SubtitleTrack[] {
  const seen = new Set(existing.map((s) => s.url));
  let added = false;
  const combined = [...existing];
  for (const sub of incoming) {
    if (!sub?.url || seen.has(sub.url)) continue;
    seen.add(sub.url);
    combined.push(sub);
    added = true;
  }
  return added ? combined : existing;
}

function applyMergedExtraction(
  prev: PlaybackSession | null,
  streamId: string,
  incomingLinks: StreamLink[],
  incomingSubtitles: SubtitleTrack[],
  extractingMore: boolean,
): PlaybackSession | null {
  if (!prev || prev.extractionStreamId !== streamId) return prev;
  const nextLinks =
    incomingLinks.length > 0
      ? mergeUniqueLinks(prev.links, incomingLinks)
      : prev.links;
  const nextSubtitles =
    incomingSubtitles.length > 0
      ? mergeUniqueSubtitles(prev.subtitles, incomingSubtitles)
      : prev.subtitles;
  if (
    nextLinks === prev.links &&
    nextSubtitles === prev.subtitles &&
    prev.extractingMore === extractingMore
  ) {
    return prev;
  }
  const activeUrl = prev.links[prev.selectedLinkIndex]?.url;
  const nextSelectedIndex =
    activeUrl && nextLinks !== prev.links
      ? Math.max(
          0,
          nextLinks.findIndex((l) => l.url === activeUrl),
        )
      : prev.selectedLinkIndex;
  return {
    ...prev,
    links: nextLinks,
    subtitles: nextSubtitles,
    selectedLinkIndex: nextSelectedIndex,
    extractingMore,
  };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [activeTab, setActiveTabState] = useState<NavTab>('home');
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [activeProvider, setActiveProviderState] = useState<string>(
    readStoredActiveProvider,
  );
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus | null>(null);
  const [runtimeBootState, setRuntimeBootState] = useState<RuntimeBootState>({
    phase: 'starting',
    message: 'Starting CloudStream runtime...',
    percent: 10,
  });
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState<boolean>(false);
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [watchHistory, setWatchHistory] = useState<WatchProgress[]>([]);
  const [selectedMedia, setSelectedMediaState] = useState<SelectedMedia | null>(null);
  const [history, setHistory] = useState<NavHistoryEntry[]>([]);
  const [resumeTarget, setResumeTarget] = useState<ResumeTarget | null>(null);
  const [activePlayback, setActivePlayback] = useState<PlaybackSession | null>(null);
  const [globalSearchQuery, setGlobalSearchQuery] = useState<string>('');
  const [pendingRepoPreviewUrl, setPendingRepoPreviewUrl] = useState<string | null>(null);
  const [homeRefreshNonce, setHomeRefreshNonce] = useState<number>(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const startupAppliedRef = useRef(false);
  const deepLinkPendingRef = useRef(false);
  const bootVersionRef = useRef(0);
  const activeTabRef = useRef<NavTab>('home');
  activeTabRef.current = activeTab;
  const selectedMediaRef = useRef<SelectedMedia | null>(null);
  selectedMediaRef.current = selectedMedia;
  const preferredProviderRef = useRef<string>(readStoredActiveProvider());
  const userPickedProviderRef = useRef(false);
  const providersRef = useRef<ProviderInfo[]>([]);
  providersRef.current = providers;
  const activeProviderRef = useRef<string>(activeProvider);
  activeProviderRef.current = activeProvider;
  const settingsRef = useRef<AppSettings>(DEFAULT_APP_SETTINGS);
  settingsRef.current = settings;

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, tone: 'info' | 'success' | 'error' = 'info') => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev.slice(-4), { id, message, tone }]);
      window.setTimeout(() => {
        dismissToast(id);
      }, 4500);
    },
    [dismissToast],
  );

  const setActiveProvider = useCallback((name: string) => {
    userPickedProviderRef.current = true;
    preferredProviderRef.current = name;
    setActiveProviderState(name);
    writeStoredActiveProvider(name);

    const nextSettings: AppSettings = {
      ...settingsRef.current,
      lastActiveProvider: name || null,
    };
    settingsRef.current = nextSettings;
    setSettings(nextSettings);

    api
      .saveSettings(nextSettings)
      .then((saved) => {
        if (preferredProviderRef.current === name) {
          settingsRef.current = saved;
          setSettings(saved);
        }
      })
      .catch(() => {});
  }, []);

  const applyProviderList = useCallback((provs: ProviderInfo[]) => {
    providersRef.current = provs;
    setProviders(provs);
    setActiveProviderState((current) => {
      if (current && provs.some((p) => p.name === current)) {
        return current;
      }
      const preferredName =
        preferredProviderRef.current || readStoredActiveProvider();
      if (preferredName && provs.some((p) => p.name === preferredName)) {
        return preferredName;
      }
      const preferred = provs.find((p) => p.hasMainPage) ?? provs[0];
      return preferred ? preferred.name : '';
    });
  }, []);

  const refreshRuntimeAndProviders = useCallback(async () => {
    const versionAtCall = bootVersionRef.current;
    try {
      const [status, provs, boot] = await Promise.all([
        api.getRuntimeStatus(),
        api.listProviders(),
        api.getRuntimeBootState().catch(() => null),
      ]);
      setRuntimeStatus(status);
      applyProviderList(provs);
      if (status.running) {
        bootVersionRef.current += 1;
        setRuntimeBootState({ phase: 'ready', message: 'Ready', percent: 100 });
      } else if (boot && bootVersionRef.current === versionAtCall) {
        setRuntimeBootState(boot);
      }
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    }
  }, [applyProviderList, notify]);

  const triggerRefreshHome = useCallback(() => {
    setHomeRefreshNonce((n) => n + 1);
  }, []);

  const refreshLibrary = useCallback(async () => {
    try {
      const items = await api.listLibrary();
      setLibrary(items);
    } catch {
      // ignore initial load failures in preview
    }
  }, []);

  const toggleLibraryBookmark = useCallback(
    async (item: SearchItem) => {
      const existing = library.find(
        (l) => l.apiName === item.apiName && l.url === item.url,
      );
      try {
        if (existing) {
          await api.removeLibraryItem(existing.id);
          await refreshLibrary();
          notify(`Removed ${item.name} from Favorites`, 'info');
        } else {
          await api.upsertLibraryItem({
            id: `${item.apiName}::${item.url}`,
            apiName: item.apiName,
            url: item.url,
            name: item.name,
            posterUrl: item.posterUrl ?? null,
            tvType: item.tvType,
            status: 'favorite',
            updatedAt: Math.floor(Date.now() / 1000),
          });
          await refreshLibrary();
          notify(`Saved ${item.name} to Favorites`, 'success');
        }
      } catch (err) {
        notify(extractErrorMessage(err), 'error');
      }
    },
    [library, notify, refreshLibrary],
  );

  const refreshWatchHistory = useCallback(async () => {
    try {
      const items = await api.listWatchHistory();
      setWatchHistory(items);
    } catch {
      // ignore initial load failures in preview
    }
  }, []);

  const updateSettings = useCallback(async (next: AppSettings) => {
    const saved = await api.saveSettings(next);
    settingsRef.current = saved;
    setSettings(saved);
  }, []);

  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const effectiveTheme: 'light' | 'dark' | 'amoled' | 'slate' =
    settings.theme === 'system'
      ? systemPrefersDark
        ? 'dark'
        : 'light'
      : settings.theme === 'light'
      ? 'light'
      : settings.theme === 'amoled'
      ? 'amoled'
      : settings.theme === 'slate'
      ? 'slate'
      : 'dark';

  // Apply resolved theme to document root
  useEffect(() => {
    document.documentElement.dataset.theme = effectiveTheme;
  }, [effectiveTheme]);

  const uiLayout = normalizeUiLayout(settings.uiLayout);

  // Apply active UI layout to document root
  useEffect(() => {
    document.documentElement.dataset.layout = uiLayout;
  }, [uiLayout]);

  const setUiLayout = useCallback(
    (layout: UiLayout) => {
      const normalized = normalizeUiLayout(layout);
      document.documentElement.dataset.layout = normalized;
      const next: AppSettings = { ...settingsRef.current, uiLayout: normalized };
      settingsRef.current = next;
      setSettings(next);
      updateSettings(next).catch(() => {});
    },
    [updateSettings],
  );

  const setThemeMode = useCallback(
    (mode: ThemeName) => {
      const next: AppSettings = { ...settingsRef.current, theme: mode };
      settingsRef.current = next;
      setSettings(next);
      api
        .saveSettings(next)
        .then((saved) => {
          settingsRef.current = saved;
          setSettings(saved);
        })
        .catch(() => {});
    },
    [],
  );

  const cycleThemeMode = useCallback(() => {
    const order: ThemeName[] = ['system', 'light', 'dark'];
    const current = settingsRef.current.theme;
    const idx = order.indexOf(current);
    const next = order[(idx + 1) % order.length];
    setThemeMode(next);
  }, [setThemeMode]);

  const sidebarMode: SidebarMode =
    settings.sidebarMode === 'compact' || settings.sidebarMode === 'hidden'
      ? settings.sidebarMode
      : settings.compactSidebar
      ? 'compact'
      : 'expanded';

  const cycleSidebarMode = useCallback(() => {
    const cur: SidebarMode =
      settingsRef.current.sidebarMode === 'compact' ||
      settingsRef.current.sidebarMode === 'hidden'
        ? settingsRef.current.sidebarMode
        : settingsRef.current.compactSidebar
        ? 'compact'
        : 'expanded';
    const order: SidebarMode[] = ['expanded', 'compact', 'hidden'];
    const nextMode = order[(order.indexOf(cur) + 1) % order.length];
    const nextSettings: AppSettings = {
      ...settingsRef.current,
      sidebarMode: nextMode,
      compactSidebar: nextMode === 'compact',
    };
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    api
      .saveSettings(nextSettings)
      .then((saved) => {
        settingsRef.current = saved;
        setSettings(saved);
      })
      .catch(() => {});
  }, []);

  const openRepoPreview = useCallback((url: string) => {
    const normalized = api.normalizeRepoUrl(url);
    if (!normalized) return;
    deepLinkPendingRef.current = true;
    setSelectedMediaState(null);
    setPendingRepoPreviewUrl(normalized);
    setActiveTabState('extensions');
  }, []);

  // Initial data load + deep link check
  useEffect(() => {
    void api.primeProxyBaseUrl();
    refreshRuntimeAndProviders();
    refreshLibrary();
    refreshWatchHistory();

    api
      .takePendingDeepLink()
      .then((link) => {
        if (link) {
          openRepoPreview(link);
        }
      })
      .catch(() => {});

    api
      .getSettings()
      .then((loaded) => {
        let resolvedLoaded = loaded;
        let needsMigrationSave = false;
        try {
          if (localStorage.getItem(V026_DEFAULTS_MIGRATED_KEY) !== '1') {
            const migratedLayout: UiLayout = 'bento';
            const migratedRotateSecs =
              loaded.heroAutoRotateSecs === 8 || !loaded.heroAutoRotateSecs
                ? 3
                : loaded.heroAutoRotateSecs;
            if (
              loaded.uiLayout !== migratedLayout ||
              loaded.heroAutoRotateSecs !== migratedRotateSecs
            ) {
              resolvedLoaded = {
                ...loaded,
                uiLayout: migratedLayout,
                heroAutoRotateSecs: migratedRotateSecs,
              };
              needsMigrationSave = true;
            }
            localStorage.setItem(V026_DEFAULTS_MIGRATED_KEY, '1');
          }
        } catch {
          // ignore storage errors
        }

        if (userPickedProviderRef.current) {
          const picked = preferredProviderRef.current;
          const merged: AppSettings = {
            ...resolvedLoaded,
            lastActiveProvider: picked || resolvedLoaded.lastActiveProvider || null,
          };
          settingsRef.current = merged;
          setSettings(merged);
          if (needsMigrationSave) {
            api.saveSettings(merged).catch(() => {});
          }
        } else {
          settingsRef.current = resolvedLoaded;
          setSettings(resolvedLoaded);
          const persistedProvider = resolvedLoaded.lastActiveProvider?.trim();
          if (persistedProvider) {
            preferredProviderRef.current = persistedProvider;
            writeStoredActiveProvider(persistedProvider);
            if (providersRef.current.some((p) => p.name === persistedProvider)) {
              setActiveProviderState(persistedProvider);
            }
          }
          if (needsMigrationSave) {
            api.saveSettings(resolvedLoaded).catch(() => {});
          }
        }
        if (!startupAppliedRef.current) {
          startupAppliedRef.current = true;
          if (!deepLinkPendingRef.current && resolvedLoaded.startupTab) {
            setActiveTabState(resolvedLoaded.startupTab);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        setSettingsLoaded(true);
      });
  }, [openRepoPreview, refreshLibrary, refreshRuntimeAndProviders, refreshWatchHistory]);

  // Listen to Tauri events ("runtime-status", "plugins-loaded", and "deep-link-repo")
  useEffect(() => {
    if (!api.isTauriEnv()) return;

    let disposed = false;
    const unlisteners: Array<() => void> = [];

    listen<RuntimeBootState>('runtime-status', (event) => {
      if (disposed) return;
      const payload = event.payload;
      if (payload && typeof payload.phase === 'string') {
        bootVersionRef.current += 1;
        setRuntimeBootState({
          phase: payload.phase,
          message: payload.message || 'Starting CloudStream runtime...',
          percent:
            typeof payload.percent === 'number'
              ? Math.max(0, Math.min(100, payload.percent))
              : 0,
        });
      }
    })
      .then((unlisten) => {
        if (disposed) unlisten();
        else unlisteners.push(unlisten);
      })
      .catch(() => {});

    listen<ProviderInfo[]>('plugins-loaded', (event) => {
      if (disposed) return;
      const provs = Array.isArray(event.payload) ? event.payload : [];
      const prevActive = activeProviderRef.current;
      const hadActiveInPrev =
        Boolean(prevActive) && providersRef.current.some((p) => p.name === prevActive);
      applyProviderList(provs);
      bootVersionRef.current += 1;
      setRuntimeBootState({ phase: 'ready', message: 'Ready', percent: 100 });
      api
        .getRuntimeStatus()
        .then((status) => {
          if (!disposed) setRuntimeStatus(status);
        })
        .catch(() => {});
      // Do not restart an active home feed fetch when background secondary plugins finish loading.
      if (!hadActiveInPrev) {
        setHomeRefreshNonce((n) => n + 1);
      }
    })
      .then((unlisten) => {
        if (disposed) unlisten();
        else unlisteners.push(unlisten);
      })
      .catch(() => {});

    listen<string>('deep-link-repo', (event) => {
      if (disposed) return;
      if (typeof event.payload === 'string' && event.payload.trim()) {
        openRepoPreview(event.payload);
      }
    })
      .then((unlisten) => {
        if (disposed) unlisten();
        else unlisteners.push(unlisten);
      })
      .catch(() => {});

    listen<StreamLinkFoundEvent>('stream-link-found', (event) => {
      if (disposed) return;
      const payload = event.payload;
      if (!payload || typeof payload.streamId !== 'string') return;
      const incomingLinks = payload.link ? [payload.link] : [];
      const incomingSubtitles = payload.subtitle ? [payload.subtitle] : [];
      if (incomingLinks.length === 0 && incomingSubtitles.length === 0) return;
      setActivePlayback((prev) => {
        if (
          !prev ||
          !prev.extractingMore ||
          prev.extractionStreamId !== payload.streamId
        ) {
          return prev;
        }
        return applyMergedExtraction(
          prev,
          payload.streamId,
          incomingLinks,
          incomingSubtitles,
          true,
        );
      });
    })
      .then((unlisten) => {
        if (disposed) unlisten();
        else unlisteners.push(unlisten);
      })
      .catch(() => {});

    return () => {
      disposed = true;
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  }, [applyProviderList, openRepoPreview]);

  const pushHistory = useCallback((entry: NavHistoryEntry) => {
    setHistory((prev) => {
      const top = prev[prev.length - 1];
      if (
        top &&
        top.tab === entry.tab &&
        top.media?.apiName === entry.media?.apiName &&
        top.media?.url === entry.media?.url
      ) {
        return prev;
      }
      return [...prev.slice(-29), entry];
    });
  }, []);

  const setActiveTab = useCallback(
    (nextTab: NavTab) => {
      const currentTab = activeTabRef.current;
      const currentMedia = selectedMediaRef.current;
      if (currentMedia !== null || nextTab !== currentTab) {
        pushHistory({ tab: currentTab, media: currentMedia });
      }
      setSelectedMediaState(null);
      setActiveTabState(nextTab);
    },
    [pushHistory],
  );

  const goBack = useCallback(() => {
    if (activeTabRef.current === 'home' && !selectedMediaRef.current) {
      return;
    }
    setHistory((prev) => {
      if (prev.length === 0) {
        setSelectedMediaState(null);
        return prev;
      }
      const target = prev[prev.length - 1];
      setActiveTabState(target.tab);
      setSelectedMediaState(target.media);
      return prev.slice(0, -1);
    });
  }, []);

  const openMediaDetails = useCallback(
    (apiName: string, url: string, preview?: SearchItem) => {
      const currentMedia = selectedMediaRef.current;
      if (currentMedia?.apiName !== apiName || currentMedia?.url !== url) {
        pushHistory({ tab: activeTabRef.current, media: currentMedia });
      }
      setSelectedMediaState({ apiName, url, preview });
    },
    [pushHistory],
  );

  const closeMediaDetails = useCallback(() => {
    goBack();
  }, [goBack]);

  const openResumeModal = useCallback((target: ResumeTarget | WatchProgress) => {
    if (isWatchProgress(target)) {
      setResumeTarget({
        apiName: target.apiName,
        mediaUrl: target.mediaUrl,
        title: target.title,
        posterUrl: target.posterUrl,
        episodeData: target.episodeData,
        episodeName: target.episodeName,
        season: target.season,
        episode: target.episode,
        startSecs: target.positionSecs,
      });
    } else {
      setResumeTarget(target);
    }
  }, []);

  const closeResumeModal = useCallback(() => {
    setResumeTarget(null);
  }, []);

  const startPlayback = useCallback((session: PlaybackSession) => {
    setActivePlayback(session);
  }, []);

  const registerStreamExtraction = useCallback(
    (streamId: string, promise: Promise<LoadLinksResult>) => {
      promise
        .then((res) => {
          setActivePlayback((prev) =>
            applyMergedExtraction(
              prev,
              streamId,
              res.links ?? [],
              res.subtitles ?? [],
              false,
            ),
          );
        })
        .catch(() => {
          setActivePlayback((prev) =>
            applyMergedExtraction(prev, streamId, [], [], false),
          );
        });
    },
    [],
  );

  const closePlayback = useCallback(() => {
    setActivePlayback(null);
    refreshWatchHistory();
  }, [refreshWatchHistory]);

  const triggerGlobalSearch = useCallback(
    (q: string) => {
      const currentTab = activeTabRef.current;
      const currentMedia = selectedMediaRef.current;
      if (currentTab !== 'search' || currentMedia !== null) {
        pushHistory({ tab: currentTab, media: currentMedia });
      }
      setGlobalSearchQuery(q);
      setSelectedMediaState(null);
      setActiveTabState('search');
    },
    [pushHistory],
  );

  return (
    <AppContext.Provider
      value={{
        activeTab,
        setActiveTab,
        canGoBack:
          (history.length > 0 || selectedMedia !== null) &&
          !(activeTab === 'home' && !selectedMedia),
        goBack,
        providers,
        activeProvider,
        setActiveProvider,
        runtimeStatus,
        runtimeBootState,
        settings,
        settingsLoaded,
        updateSettings,
        effectiveTheme,
        setThemeMode,
        cycleThemeMode,
        uiLayout,
        setUiLayout,
        sidebarMode,
        cycleSidebarMode,
        library,
        refreshLibrary,
        toggleLibraryBookmark,
        watchHistory,
        refreshWatchHistory,
        refreshRuntimeAndProviders,
        selectedMedia,
        openMediaDetails,
        closeMediaDetails,
        resumeTarget,
        openResumeModal,
        closeResumeModal,
        activePlayback,
        startPlayback,
        registerStreamExtraction,
        closePlayback,
        globalSearchQuery,
        setGlobalSearchQuery,
        triggerGlobalSearch,
        pendingRepoPreviewUrl,
        setPendingRepoPreviewUrl,
        openRepoPreview,
        homeRefreshNonce,
        triggerRefreshHome,
        toasts,
        notify,
        dismissToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
