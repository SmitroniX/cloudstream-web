import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import * as api from '../api/tauri';
import type {
  AppSettings,
  Episode,
  LibraryItem,
  NavTab,
  ProviderInfo,
  RuntimeStatus,
  SearchItem,
  StreamLink,
  SubtitleTrack,
  WatchProgress,
} from '../types/cloudstream';
import { extractErrorMessage } from '../utils/format';

export interface SelectedMedia {
  apiName: string;
  url: string;
  preview?: SearchItem;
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
}

export interface ToastMessage {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
}

interface AppContextValue {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  providers: ProviderInfo[];
  activeProvider: string;
  setActiveProvider: (name: string) => void;
  runtimeStatus: RuntimeStatus | null;
  settings: AppSettings;
  updateSettings: (next: AppSettings) => Promise<void>;
  library: LibraryItem[];
  refreshLibrary: () => Promise<void>;
  watchHistory: WatchProgress[];
  refreshWatchHistory: () => Promise<void>;
  refreshRuntimeAndProviders: () => Promise<void>;
  selectedMedia: SelectedMedia | null;
  openMediaDetails: (apiName: string, url: string, preview?: SearchItem) => void;
  closeMediaDetails: () => void;
  activePlayback: PlaybackSession | null;
  startPlayback: (session: PlaybackSession) => void;
  closePlayback: () => void;
  globalSearchQuery: string;
  setGlobalSearchQuery: (q: string) => void;
  triggerGlobalSearch: (q: string) => void;
  toasts: ToastMessage[];
  notify: (message: string, tone?: 'info' | 'success' | 'error') => void;
  dismissToast: (id: number) => void;
}

const DEFAULT_SETTINGS: AppSettings = {
  playerMode: 'builtin',
  customPlayerPath: null,
  javaPath: null,
  subtitleFontSize: 20,
  subtitleColor: '#FFFFFF',
  subtitleBgOpacity: 0.65,
  preferredQuality: 1080,
  preferredLanguage: 'en',
  downloadDir: '',
  autoUpdatePlugins: true,
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [activeProvider, setActiveProvider] = useState<string>('');
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [watchHistory, setWatchHistory] = useState<WatchProgress[]>([]);
  const [selectedMedia, setSelectedMedia] = useState<SelectedMedia | null>(null);
  const [activePlayback, setActivePlayback] = useState<PlaybackSession | null>(null);
  const [globalSearchQuery, setGlobalSearchQuery] = useState<string>('');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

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

  const refreshRuntimeAndProviders = useCallback(async () => {
    try {
      const [status, provs] = await Promise.all([
        api.getRuntimeStatus(),
        api.listProviders(),
      ]);
      setRuntimeStatus(status);
      setProviders(provs);
      setActiveProvider((current) => {
        if (current && provs.some((p) => p.name === current)) {
          return current;
        }
        const preferred = provs.find((p) => p.hasMainPage) ?? provs[0];
        return preferred ? preferred.name : '';
      });
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    }
  }, [notify]);

  const refreshLibrary = useCallback(async () => {
    try {
      const items = await api.listLibrary();
      setLibrary(items);
    } catch {
      // ignore initial load failures in preview
    }
  }, []);

  const refreshWatchHistory = useCallback(async () => {
    try {
      const items = await api.listWatchHistory();
      setWatchHistory(items);
    } catch {
      // ignore initial load failures in preview
    }
  }, []);

  const updateSettings = useCallback(
    async (next: AppSettings) => {
      const saved = await api.saveSettings(next);
      setSettings(saved);
    },
    [],
  );

  useEffect(() => {
    refreshRuntimeAndProviders();
    refreshLibrary();
    refreshWatchHistory();
    api
      .getSettings()
      .then((s) => setSettings(s))
      .catch(() => {});
  }, [refreshRuntimeAndProviders, refreshLibrary, refreshWatchHistory]);

  const openMediaDetails = useCallback(
    (apiName: string, url: string, preview?: SearchItem) => {
      setSelectedMedia({ apiName, url, preview });
    },
    [],
  );

  const closeMediaDetails = useCallback(() => {
    setSelectedMedia(null);
  }, []);

  const startPlayback = useCallback((session: PlaybackSession) => {
    setActivePlayback(session);
  }, []);

  const closePlayback = useCallback(() => {
    setActivePlayback(null);
    refreshWatchHistory();
  }, [refreshWatchHistory]);

  const triggerGlobalSearch = useCallback((q: string) => {
    setGlobalSearchQuery(q);
    setSelectedMedia(null);
    setActiveTab('search');
  }, []);

  return (
    <AppContext.Provider
      value={{
        activeTab,
        setActiveTab,
        providers,
        activeProvider,
        setActiveProvider,
        runtimeStatus,
        settings,
        updateSettings,
        library,
        refreshLibrary,
        watchHistory,
        refreshWatchHistory,
        refreshRuntimeAndProviders,
        selectedMedia,
        openMediaDetails,
        closeMediaDetails,
        activePlayback,
        startPlayback,
        closePlayback,
        globalSearchQuery,
        setGlobalSearchQuery,
        triggerGlobalSearch,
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
