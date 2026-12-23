import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
  DEFAULT_APP_SETTINGS,
  type ActorBioResult,
  type AppSettings,
  type BackupBundle,
  type DetectedPlayer,
  type DownloadTask,
  type EnrichedMediaMetadata,
  type HomePageResponse,
  type InstalledPlugin,
  type LibraryItem,
  type LoadLinksResult,
  type MediaDetails,
  type NativePlayerAvailability,
  type NativePlayerOpenRequest,
  type PluginSettings,
  type ProviderInfo,
  type RepoPreview,
  type RepositoryConfig,
  type RuntimeBootState,
  type RuntimeStatus,
  type SearchItem,
  type SitePlugin,
  type SkipSegment,
  type StorageStats,
  type StreamMediaInfo,
  type SuggestedRepo,
  type UpdateCheckResult,
  type WatchProgress,
  type WatchTogetherHostInfo,
} from '../types/cloudstream';

export interface AuthStatus {
  authRequired: boolean;
  authenticated: boolean;
}

export function isTauriEnv(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function isWebEnv(): boolean {
  return typeof window !== 'undefined' && !isTauriEnv();
}

/**
 * Normalizes `cloudstreamrepo://...` and `cs3repo://...` deep-link URLs to `https://...`.
 */
export function normalizeRepoUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('cloudstreamrepo://https://')) {
    return trimmed.slice('cloudstreamrepo://'.length);
  }
  if (trimmed.startsWith('cloudstreamrepo://http://')) {
    return trimmed.slice('cloudstreamrepo://'.length);
  }
  if (trimmed.startsWith('cloudstreamrepo://')) {
    return `https://${trimmed.slice('cloudstreamrepo://'.length)}`;
  }
  if (trimmed.startsWith('cs3repo://https://') || trimmed.startsWith('cs3repo://http://')) {
    return trimmed.slice('cs3repo://'.length);
  }
  if (trimmed.startsWith('cs3repo://')) {
    return `https://${trimmed.slice('cs3repo://'.length)}`;
  }
  return trimmed;
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (isTauriEnv()) {
    return invoke<T>(cmd, args);
  }

  const res = await fetch(`/api/rpc/${encodeURIComponent(cmd)}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(args ?? {}),
  });

  if (res.status === 401) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cs-auth-required'));
    }
    throw new Error('Authentication required');
  }

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!res.ok) {
    const errMsg =
      parsed && typeof parsed === 'object' && 'error' in parsed
        ? String((parsed as { error?: unknown }).error ?? `HTTP ${res.status}`)
        : typeof parsed === 'string' && parsed
        ? parsed
        : `Request failed (HTTP ${res.status})`;
    throw new Error(errMsg);
  }

  return parsed as T;
}

// Web Auth API
export async function getAuthStatus(): Promise<AuthStatus> {
  if (isTauriEnv()) {
    return { authRequired: false, authenticated: true };
  }
  const res = await fetch('/api/auth/status', { credentials: 'same-origin' });
  if (!res.ok) {
    return { authRequired: false, authenticated: true };
  }
  return (await res.json()) as AuthStatus;
}

export async function loginWithPassword(password: string): Promise<AuthStatus> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const data = (await res.json().catch(() => ({}))) as AuthStatus & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Invalid password');
  }
  return data;
}

export async function logoutWebSession(): Promise<void> {
  if (isTauriEnv()) return;
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(
    () => {},
  );
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cs-auth-required'));
  }
}

// Unified event subscription (Tauri IPC events on desktop, SSE `/api/events` on web)
type EventCallback<T> = (event: { payload: T }) => void;
const sseListeners = new Map<string, Set<EventCallback<unknown>>>();
let sharedEventSource: EventSource | null = null;

function ensureEventSource(): void {
  if (typeof window === 'undefined' || sharedEventSource) return;
  const es = new EventSource('/api/events', { withCredentials: true });
  es.onmessage = (msg) => {
    try {
      const parsed = JSON.parse(msg.data) as { event?: string; payload?: unknown };
      if (!parsed || typeof parsed.event !== 'string') return;
      const handlers = sseListeners.get(parsed.event);
      if (!handlers || handlers.size === 0) return;
      for (const fn of Array.from(handlers)) {
        try {
          fn({ payload: parsed.payload });
        } catch {
          // ignore listener errors
        }
      }
    } catch {
      // ignore malformed SSE frames
    }
  };
  sharedEventSource = es;
}

export function resetWebEventStream(): void {
  if (sharedEventSource) {
    sharedEventSource.close();
    sharedEventSource = null;
  }
}

export async function listenBackendEvent<T>(
  eventName: string,
  handler: EventCallback<T>,
): Promise<() => void> {
  if (isTauriEnv()) {
    return listen<T>(eventName, handler);
  }
  ensureEventSource();
  let set = sseListeners.get(eventName);
  if (!set) {
    set = new Set();
    sseListeners.set(eventName, set);
  }
  const wrapped = handler as EventCallback<unknown>;
  set.add(wrapped);
  return () => {
    const current = sseListeners.get(eventName);
    if (current) {
      current.delete(wrapped);
      if (current.size === 0) {
        sseListeners.delete(eventName);
      }
    }
  };
}

// Runtime commands
export async function getRuntimeBootState(): Promise<RuntimeBootState> {
  return call<RuntimeBootState>('get_runtime_boot_state');
}

export async function getRuntimeStatus(): Promise<RuntimeStatus> {
  return call<RuntimeStatus>('get_runtime_status');
}

export async function restartRuntime(): Promise<RuntimeStatus> {
  return call<RuntimeStatus>('restart_runtime');
}

export async function getRuntimeLogs(): Promise<string[]> {
  return call<string[]>('get_runtime_logs');
}

// Repository & Plugin commands
export async function listRepos(): Promise<RepositoryConfig[]> {
  return call<RepositoryConfig[]>('list_repos');
}

export async function addRepo(url: string): Promise<RepositoryConfig> {
  return call<RepositoryConfig>('add_repo', { url: normalizeRepoUrl(url) });
}

export async function removeRepo(repoId: string): Promise<void> {
  return call<void>('remove_repo', { repoId });
}

export async function fetchRepoPlugins(repoUrl: string): Promise<SitePlugin[]> {
  return call<SitePlugin[]>('fetch_repo_plugins', {
    repoUrl: normalizeRepoUrl(repoUrl),
  });
}

export async function previewRepo(url: string): Promise<RepoPreview> {
  return call<RepoPreview>('preview_repo', { url: normalizeRepoUrl(url) });
}

export async function fetchSuggestedRepos(): Promise<SuggestedRepo[]> {
  return call<SuggestedRepo[]>('fetch_suggested_repos');
}

export async function listInstalledPlugins(): Promise<InstalledPlugin[]> {
  return call<InstalledPlugin[]>('list_installed_plugins');
}

export async function installPlugin(plugin: SitePlugin): Promise<InstalledPlugin> {
  return call<InstalledPlugin>('install_plugin', { plugin });
}

export async function importLocalCs3(filePath: string): Promise<InstalledPlugin> {
  return call<InstalledPlugin>('import_local_cs3', { filePath });
}

export async function uploadLocalCs3File(file: File): Promise<InstalledPlugin> {
  const bytes = await file.arrayBuffer();
  const res = await fetch('/api/upload/cs3', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Filename': file.name,
    },
    body: bytes,
  });
  const data = (await res.json().catch(() => ({}))) as InstalledPlugin & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Upload failed (HTTP ${res.status})`);
  }
  return data;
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
  return call<SitePlugin[]>('check_plugin_updates');
}

export async function getPluginSettings(pluginId: string): Promise<PluginSettings> {
  return call<PluginSettings>('get_plugin_settings', { pluginId });
}

export async function savePluginSettings(
  pluginId: string,
  domainOverrides: Record<string, string>,
  entries: Record<string, string>,
): Promise<PluginSettings> {
  return call<PluginSettings>('save_plugin_settings', {
    pluginId,
    domainOverrides,
    entries,
  });
}

// Provider content commands
export async function listProviders(): Promise<ProviderInfo[]> {
  return call<ProviderInfo[]>('list_providers');
}

export async function refreshProviders(): Promise<ProviderInfo[]> {
  return call<ProviderInfo[]>('refresh_providers');
}

export async function getHomePage(
  apiName: string,
  page = 1,
  requestId?: string,
): Promise<HomePageResponse> {
  return call<HomePageResponse>('get_home_page', {
    apiName,
    page,
    requestId: requestId ?? null,
  });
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
  streamId?: string | null,
): Promise<LoadLinksResult> {
  return call<LoadLinksResult>('get_stream_links', {
    apiName,
    data,
    streamId: streamId ?? null,
  });
}

// Proxy & streaming commands
export async function createStreamSession(
  url: string,
  referer?: string | null,
  headers?: Record<string, string> | null,
  linkType?: string | null,
): Promise<string> {
  return call<string>('create_stream_session', {
    url,
    referer: referer ?? null,
    headers: headers ?? null,
    linkType: linkType ?? null,
  });
}

export async function getCastStreamUrl(
  url: string,
  referer?: string | null,
  headers?: Record<string, string> | null,
  linkType?: string | null,
): Promise<string> {
  return call<string>('get_cast_stream_url', {
    url,
    referer: referer ?? null,
    headers: headers ?? null,
    linkType: linkType ?? null,
  });
}

export async function startWatchTogetherHost(
  roomCode?: string | null,
): Promise<WatchTogetherHostInfo> {
  return call<WatchTogetherHostInfo>('start_watch_together_host', {
    roomCode: roomCode ?? null,
  });
}

export async function probeStreamTracks(
  url: string,
  referer?: string | null,
  headers?: Record<string, string> | null,
): Promise<StreamMediaInfo> {
  return call<StreamMediaInfo>('probe_stream_tracks', {
    url,
    referer: referer ?? null,
    headers: headers ?? null,
  });
}

export async function createSubtitleUrl(
  url: string,
  headers?: Record<string, string> | null,
): Promise<string> {
  return call<string>('create_subtitle_url', {
    url,
    headers: headers ?? null,
  });
}

// Native libmpv 4K player commands (desktop only)
export async function nativePlayerAvailable(): Promise<NativePlayerAvailability> {
  if (!isTauriEnv()) {
    return { available: false, path: null, backend: 'web-hls' };
  }
  return call<NativePlayerAvailability>('native_player_available');
}

export async function nativePlayerOpen(
  req: NativePlayerOpenRequest,
): Promise<void> {
  if (!isTauriEnv()) return;
  return call<void>('native_player_open', { req });
}

export async function nativePlayerCommand(
  action: string,
  value?: unknown,
): Promise<void> {
  if (!isTauriEnv()) return;
  return call<void>('native_player_command', {
    action,
    value: value === undefined ? null : value,
  });
}

export async function nativePlayerClose(): Promise<void> {
  if (!isTauriEnv()) return;
  return call<void>('native_player_close');
}

export async function setWindowFullscreen(fullscreen: boolean): Promise<void> {
  if (!isTauriEnv()) return;
  return call<void>('set_window_fullscreen', { fullscreen });
}

export async function isWindowFullscreen(): Promise<boolean> {
  if (!isTauriEnv()) return false;
  return call<boolean>('is_window_fullscreen');
}

export async function setWindowPopupMode(enabled: boolean): Promise<boolean> {
  if (!isTauriEnv()) return false;
  return call<boolean>('set_window_popup_mode', { enabled });
}

export async function startWindowDrag(): Promise<void> {
  if (!isTauriEnv()) return;
  return call<void>('start_window_drag');
}

export async function enrichMediaMetadata(params: {
  title: string;
  year?: number;
  tvType?: string;
  existingActors?: string[];
  imdbId?: string;
}): Promise<EnrichedMediaMetadata> {
  return call<EnrichedMediaMetadata>('enrich_media_metadata', {
    title: params.title,
    year: params.year ?? null,
    tvType: params.tvType ?? null,
    existingActors: params.existingActors ?? null,
    imdbId: params.imdbId ?? null,
  });
}

export async function getActorBio(name: string): Promise<ActorBioResult> {
  return call<ActorBioResult>('get_actor_bio', { name });
}

export async function getSkipSegments(params: {
  title: string;
  tvType?: string | null;
  season?: number | null;
  episode?: number | null;
  durationSecs?: number | null;
  imdbId?: string | null;
  malId?: number | null;
}): Promise<SkipSegment[]> {
  return call<SkipSegment[]>('get_skip_segments', {
    title: params.title,
    tvType: params.tvType ?? null,
    season: params.season ?? null,
    episode: params.episode ?? null,
    durationSecs: params.durationSecs ?? null,
    imdbId: params.imdbId ?? null,
    malId: params.malId ?? null,
  });
}

const imageProxyCache = new Map<string, string>();
let cachedProxyBaseUrl: string | null = isWebEnv() ? '/proxy' : null;
let proxyBaseUrlPromise: Promise<string | null> | null = null;

function encodeUrlB64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function buildLocalImageProxyUrl(
  baseUrl: string,
  url: string,
  referer?: string | null,
): string {
  const encodedU = encodeUrlB64(url);
  const trimmedRef = referer?.trim();
  if (trimmedRef) {
    return `${baseUrl}/image?u=${encodedU}&r=${encodeUrlB64(trimmedRef)}`;
  }
  return `${baseUrl}/image?u=${encodedU}`;
}

export function primeProxyBaseUrl(): Promise<string | null> {
  if (!isTauriEnv()) {
    cachedProxyBaseUrl = '/proxy';
    return Promise.resolve('/proxy');
  }
  if (cachedProxyBaseUrl) return Promise.resolve(cachedProxyBaseUrl);
  if (!proxyBaseUrlPromise) {
    proxyBaseUrlPromise = call<string>('get_proxy_base_url')
      .then((base) => {
        const cleaned = typeof base === 'string' ? base.trim().replace(/\/+$/, '') : '';
        if (cleaned) {
          cachedProxyBaseUrl = cleaned;
          return cleaned;
        }
        return null;
      })
      .catch(() => {
        proxyBaseUrlPromise = null;
        return null;
      });
  }
  return proxyBaseUrlPromise;
}

if (typeof window !== 'undefined' && isTauriEnv()) {
  void primeProxyBaseUrl();
}

export function proxyImageSync(
  url?: string | null,
  referer?: string | null,
): string | null {
  if (!url) return null;
  if (
    url.startsWith('data:') ||
    url.startsWith('http://127.0.0.1:') ||
    url.startsWith('/proxy/')
  ) {
    return url;
  }
  const cacheKey = `${url}::${referer ?? ''}`;
  const cached = imageProxyCache.get(cacheKey);
  if (cached) return cached;
  if (cachedProxyBaseUrl) {
    const proxied = buildLocalImageProxyUrl(cachedProxyBaseUrl, url, referer);
    imageProxyCache.set(cacheKey, proxied);
    return proxied;
  }
  return null;
}

export async function createImageProxyUrl(
  url: string,
  referer?: string | null,
): Promise<string> {
  return call<string>('create_image_proxy_url', {
    url,
    referer: referer ?? null,
  });
}

export async function proxyImage(
  url?: string | null,
  referer?: string | null,
): Promise<string | null> {
  const sync = proxyImageSync(url, referer);
  if (sync || !url) return sync;
  const cacheKey = `${url}::${referer ?? ''}`;
  try {
    const base = await primeProxyBaseUrl();
    if (base) {
      const proxied = buildLocalImageProxyUrl(base, url, referer);
      imageProxyCache.set(cacheKey, proxied);
      return proxied;
    }
    const proxied = await createImageProxyUrl(url, referer);
    imageProxyCache.set(cacheKey, proxied);
    return proxied;
  } catch {
    return url;
  }
}

// External player commands (desktop only)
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
  if (!isTauriEnv()) {
    throw new Error('External desktop players are unavailable in web mode.');
  }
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
  return call<LibraryItem[]>('list_library');
}

export async function upsertLibraryItem(item: LibraryItem): Promise<LibraryItem> {
  return call<LibraryItem>('upsert_library_item', { item });
}

export async function removeLibraryItem(id: string): Promise<void> {
  return call<void>('remove_library_item', { id });
}

export async function listWatchHistory(): Promise<WatchProgress[]> {
  return call<WatchProgress[]>('list_watch_history');
}

export async function saveWatchProgress(
  progress: WatchProgress,
): Promise<WatchProgress> {
  return call<WatchProgress>('save_watch_progress', { progress });
}

export async function clearWatchHistory(): Promise<void> {
  return call<void>('clear_watch_history');
}

// Downloads commands
export async function listDownloads(): Promise<DownloadTask[]> {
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
  if (!isTauriEnv()) return;
  return call<void>('open_downloads_folder');
}

// Settings, Storage, Backup & Protocol commands
export async function getSettings(): Promise<AppSettings> {
  const loaded = await call<Partial<AppSettings>>('get_settings');
  return { ...DEFAULT_APP_SETTINGS, ...loaded };
}

export async function saveSettings(settings: AppSettings): Promise<AppSettings> {
  const saved = await call<Partial<AppSettings>>('save_settings', { settings });
  return { ...DEFAULT_APP_SETTINGS, ...saved };
}

export async function getStorageStats(): Promise<StorageStats> {
  return call<StorageStats>('get_storage_stats');
}

export async function clearDexCache(): Promise<number> {
  return call<number>('clear_dex_cache');
}

export async function exportBackup(filePath: string): Promise<BackupBundle> {
  return call<BackupBundle>('export_backup', { filePath });
}

export async function exportBackupWeb(): Promise<BackupBundle> {
  const res = await fetch('/api/backup/export', { credentials: 'same-origin' });
  if (!res.ok) {
    throw new Error(`Backup export failed (HTTP ${res.status})`);
  }
  const bundle = (await res.json()) as BackupBundle;
  const blob = new Blob([JSON.stringify(bundle, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cloudstream-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return bundle;
}

export async function importBackup(filePath: string): Promise<BackupBundle> {
  return call<BackupBundle>('import_backup', { filePath });
}

export async function importBackupWeb(file: File): Promise<BackupBundle> {
  const text = await file.text();
  const res = await fetch('/api/backup/import', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: text,
  });
  const data = (await res.json().catch(() => ({}))) as BackupBundle & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Backup import failed (HTTP ${res.status})`);
  }
  return data;
}

export async function registerProtocolHandler(): Promise<string> {
  if (!isTauriEnv()) {
    return 'OS deep-link registration is only needed in the desktop app.';
  }
  return call<string>('register_protocol_handler');
}

export async function takePendingDeepLink(): Promise<string | null> {
  if (!isTauriEnv()) return null;
  return call<string | null>('take_pending_deep_link');
}

// App auto-updater commands
export async function getAppVersion(): Promise<string> {
  return call<string>('get_app_version');
}

export async function checkAppUpdate(): Promise<UpdateCheckResult> {
  return call<UpdateCheckResult>('check_app_update');
}

export async function downloadAndInstallUpdate(
  downloadUrl: string,
  assetName: string,
): Promise<string> {
  if (!isTauriEnv()) {
    throw new Error('Auto-updater is only available in the desktop app.');
  }
  return call<string>('download_and_install_update', {
    downloadUrl,
    assetName,
  });
}
