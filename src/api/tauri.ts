import { invoke } from '@tauri-apps/api/core';
import type {
  AppSettings,
  DetectedPlayer,
  DownloadTask,
  HomePageResponse,
  InstalledPlugin,
  LibraryItem,
  LoadLinksResult,
  MediaDetails,
  ProviderInfo,
  RepositoryConfig,
  RuntimeStatus,
  SearchItem,
  SitePlugin,
  WatchProgress,
} from '../types/cloudstream';

export function isTauriEnv(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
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

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriEnv()) {
    throw new Error(`Tauri runtime unavailable in browser preview (command: ${cmd})`);
  }
  return invoke<T>(cmd, args);
}

// Runtime commands
export async function getRuntimeStatus(): Promise<RuntimeStatus> {
  if (!isTauriEnv()) {
    return {
      running: false,
      javaPath: null,
      javaVersion: null,
      jarPath: null,
      loadedPlugins: 0,
      providerCount: 0,
      lastError: 'Browser preview mode — launch via Tauri for JVM .cs3 runtime.',
    };
  }
  return call<RuntimeStatus>('get_runtime_status');
}

export async function restartRuntime(): Promise<RuntimeStatus> {
  return call<RuntimeStatus>('restart_runtime');
}

export async function getRuntimeLogs(): Promise<string[]> {
  if (!isTauriEnv()) return [];
  return call<string[]>('get_runtime_logs');
}

// Repository & Plugin commands
export async function listRepos(): Promise<RepositoryConfig[]> {
  if (!isTauriEnv()) return [];
  return call<RepositoryConfig[]>('list_repos');
}

export async function addRepo(url: string): Promise<RepositoryConfig> {
  return call<RepositoryConfig>('add_repo', { url });
}

export async function removeRepo(repoId: string): Promise<void> {
  return call<void>('remove_repo', { repoId });
}

export async function fetchRepoPlugins(repoUrl: string): Promise<SitePlugin[]> {
  return call<SitePlugin[]>('fetch_repo_plugins', { repoUrl });
}

export async function listInstalledPlugins(): Promise<InstalledPlugin[]> {
  if (!isTauriEnv()) return [];
  return call<InstalledPlugin[]>('list_installed_plugins');
}

export async function installPlugin(plugin: SitePlugin): Promise<InstalledPlugin> {
  return call<InstalledPlugin>('install_plugin', { plugin });
}

export async function importLocalCs3(filePath: string): Promise<InstalledPlugin> {
  return call<InstalledPlugin>('import_local_cs3', { filePath });
}

export async function togglePlugin(
  internalName: string,
  enabled: boolean,
): Promise<InstalledPlugin> {
  return call<InstalledPlugin>('toggle_plugin', { internalName, enabled });
}

export async function uninstallPlugin(internalName: string): Promise<void> {
  return call<void>('uninstall_plugin', { internalName });
}

export async function checkPluginUpdates(): Promise<SitePlugin[]> {
  if (!isTauriEnv()) return [];
  return call<SitePlugin[]>('check_plugin_updates');
}

// Provider content commands
export async function listProviders(): Promise<ProviderInfo[]> {
  if (!isTauriEnv()) return [];
  return call<ProviderInfo[]>('list_providers');
}

export async function getHomePage(
  apiName: string,
  page = 1,
): Promise<HomePageResponse> {
  return call<HomePageResponse>('get_home_page', { apiName, page });
}

export async function searchProvider(
  apiName: string,
  query: string,
  page = 1,
): Promise<SearchItem[]> {
  return call<SearchItem[]>('search_provider', { apiName, query, page });
}

export async function searchAllProviders(query: string): Promise<SearchItem[]> {
  return call<SearchItem[]>('search_all_providers', { query });
}

export async function getMediaDetails(
  apiName: string,
  url: string,
): Promise<MediaDetails> {
  return call<MediaDetails>('get_media_details', { apiName, url });
}

export async function getStreamLinks(
  apiName: string,
  data: string,
): Promise<LoadLinksResult> {
  return call<LoadLinksResult>('get_stream_links', { apiName, data });
}

// Local proxy & streaming commands
export async function createStreamSession(
  url: string,
  referer?: string | null,
  headers?: Record<string, string> | null,
  linkType?: string | null,
): Promise<string> {
  if (!isTauriEnv()) return url;
  return call<string>('create_stream_session', {
    url,
    referer: referer ?? null,
    headers: headers ?? null,
    linkType: linkType ?? null,
  });
}

export async function createSubtitleUrl(
  url: string,
  headers?: Record<string, string> | null,
): Promise<string> {
  if (!isTauriEnv()) return url;
  return call<string>('create_subtitle_url', {
    url,
    headers: headers ?? null,
  });
}

const imageProxyCache = new Map<string, string>();

export async function createImageProxyUrl(
  url: string,
  referer?: string | null,
): Promise<string> {
  if (!isTauriEnv()) return url;
  return call<string>('create_image_proxy_url', {
    url,
    referer: referer ?? null,
  });
}

export async function proxyImage(
  url?: string | null,
  referer?: string | null,
): Promise<string | null> {
  if (!url) return null;
  if (!isTauriEnv()) return url;
  if (url.startsWith('data:') || url.startsWith('http://127.0.0.1:')) {
    return url;
  }
  const cacheKey = `${url}::${referer ?? ''}`;
  const cached = imageProxyCache.get(cacheKey);
  if (cached) return cached;
  try {
    const proxied = await createImageProxyUrl(url, referer);
    imageProxyCache.set(cacheKey, proxied);
    return proxied;
  } catch {
    return url;
  }
}

// External player commands
export async function detectExternalPlayers(): Promise<DetectedPlayer[]> {
  if (!isTauriEnv()) return [];
  return call<DetectedPlayer[]>('detect_external_players');
}

export async function launchExternalPlayer(params: {
  playerId: string;
  url: string;
  referer?: string | null;
  headers?: Record<string, string> | null;
  subtitleUrl?: string | null;
  title?: string | null;
  startSecs?: number | null;
  progressContext?: WatchProgress | null;
}): Promise<void> {
  return call<void>('launch_external_player', {
    playerId: params.playerId,
    url: params.url,
    referer: params.referer ?? null,
    headers: params.headers ?? null,
    subtitleUrl: params.subtitleUrl ?? null,
    title: params.title ?? null,
    startSecs: params.startSecs ?? null,
    progressContext: params.progressContext ?? null,
  });
}

// Library & Watch History commands
export async function listLibrary(): Promise<LibraryItem[]> {
  if (!isTauriEnv()) return [];
  return call<LibraryItem[]>('list_library');
}

export async function upsertLibraryItem(item: LibraryItem): Promise<LibraryItem> {
  return call<LibraryItem>('upsert_library_item', { item });
}

export async function removeLibraryItem(id: string): Promise<void> {
  return call<void>('remove_library_item', { id });
}

export async function listWatchHistory(): Promise<WatchProgress[]> {
  if (!isTauriEnv()) return [];
  return call<WatchProgress[]>('list_watch_history');
}

export async function saveWatchProgress(
  progress: WatchProgress,
): Promise<WatchProgress> {
  if (!isTauriEnv()) return progress;
  return call<WatchProgress>('save_watch_progress', { progress });
}

export async function clearWatchHistory(): Promise<void> {
  return call<void>('clear_watch_history');
}

// Downloads commands
export async function listDownloads(): Promise<DownloadTask[]> {
  if (!isTauriEnv()) return [];
  return call<DownloadTask[]>('list_downloads');
}

export async function startDownload(params: {
  title: string;
  episodeName?: string | null;
  url: string;
  headers?: Record<string, string> | null;
  referer?: string | null;
}): Promise<DownloadTask> {
  return call<DownloadTask>('start_download', {
    title: params.title,
    episodeName: params.episodeName ?? null,
    url: params.url,
    headers: params.headers ?? null,
    referer: params.referer ?? null,
  });
}

export async function cancelDownload(id: string): Promise<void> {
  return call<void>('cancel_download', { id });
}

export async function deleteDownload(id: string): Promise<void> {
  return call<void>('delete_download', { id });
}

export async function openDownloadsFolder(): Promise<void> {
  return call<void>('open_downloads_folder');
}

// Settings commands
export async function getSettings(): Promise<AppSettings> {
  if (!isTauriEnv()) return DEFAULT_SETTINGS;
  return call<AppSettings>('get_settings');
}

export async function saveSettings(settings: AppSettings): Promise<AppSettings> {
  if (!isTauriEnv()) return settings;
  return call<AppSettings>('save_settings', { settings });
}
