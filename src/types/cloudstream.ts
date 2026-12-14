export interface RepositoryConfig {
  id: string;
  name: string;
  url: string;
  description?: string | null;
  iconUrl?: string | null;
  pluginLists: string[];
  enabled: boolean;
  addedAt: number;
}

export interface SitePlugin {
  url: string;
  status: number;
  version: number;
  apiVersion: number;
  name: string;
  internalName: string;
  authors: string[];
  description?: string | null;
  repositoryUrl?: string | null;
  tvTypes: string[];
  language?: string | null;
  iconUrl?: string | null;
  fileSize?: number | null;
  repoUrl: string;
}

export interface InstalledPlugin {
  internalName: string;
  name: string;
  repoUrl: string;
  version: number;
  filePath: string;
  sha256: string;
  enabled: boolean;
  iconUrl?: string | null;
  description?: string | null;
  authors: string[];
  tvTypes: string[];
  language?: string | null;
  installedAt: number;
}

export interface ProviderInfo {
  name: string;
  mainUrl: string;
  lang: string;
  hasMainPage: boolean;
  hasQuickSearch: boolean;
  supportedTypes: string[];
  sourcePlugin: string;
}

export interface SearchItem {
  name: string;
  url: string;
  apiName: string;
  tvType: string;
  posterUrl?: string | null;
  posterHeaders?: Record<string, string> | null;
  year?: number | null;
  quality?: string | null;
  rating?: number | null;
  dubStatus?: string | null;
}

export interface HomePageSection {
  name: string;
  items: SearchItem[];
  isHorizontal: boolean;
}

export interface HomePageResponse {
  sections: HomePageSection[];
  hasNext: boolean;
}

export interface Episode {
  name: string;
  season?: number | null;
  episode?: number | null;
  data: string;
  posterUrl?: string | null;
  description?: string | null;
  rating?: number | null;
  runtimeMinutes?: number | null;
  airDate?: string | null;
}

export interface MediaDetails {
  name: string;
  url: string;
  apiName: string;
  tvType: string;
  posterUrl?: string | null;
  backgroundPosterUrl?: string | null;
  plot?: string | null;
  year?: number | null;
  rating?: number | null;
  durationMinutes?: number | null;
  tags: string[];
  actors: string[];
  recommendations: SearchItem[];
  episodes: Episode[];
  movieData?: string | null;
  trailerUrl?: string | null;
}

export type LinkType = 'Video' | 'M3u8' | 'Dash' | 'Torrent' | 'Magnet';

export interface StreamLink {
  source: string;
  name: string;
  url: string;
  referer?: string | null;
  quality: number;
  linkType: LinkType | string;
  headers: Record<string, string>;
  isDrm: boolean;
}

export interface SubtitleTrack {
  lang: string;
  url: string;
  headers: Record<string, string>;
}

export interface LoadLinksResult {
  links: StreamLink[];
  subtitles: SubtitleTrack[];
}

export type LibraryStatus =
  | 'watching'
  | 'plan_to_watch'
  | 'completed'
  | 'on_hold'
  | 'dropped';

export interface LibraryItem {
  id: string;
  apiName: string;
  url: string;
  name: string;
  posterUrl?: string | null;
  tvType: string;
  status: LibraryStatus;
  updatedAt: number;
}

export interface WatchProgress {
  id: string;
  apiName: string;
  mediaUrl: string;
  episodeData: string;
  title: string;
  episodeName?: string | null;
  season?: number | null;
  episode?: number | null;
  posterUrl?: string | null;
  positionSecs: number;
  durationSecs: number;
  updatedAt: number;
}

export type DownloadStatus =
  | 'queued'
  | 'downloading'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface DownloadTask {
  id: string;
  title: string;
  episodeName?: string | null;
  url: string;
  outputPath: string;
  status: DownloadStatus;
  bytesDownloaded: number;
  totalBytes?: number | null;
  percent: number;
  error?: string | null;
  createdAt: number;
}

export type PlayerMode = 'builtin' | 'mpv' | 'vlc' | 'custom';

export interface AppSettings {
  playerMode: PlayerMode;
  customPlayerPath?: string | null;
  javaPath?: string | null;
  subtitleFontSize: number;
  subtitleColor: string;
  subtitleBgOpacity: number;
  preferredQuality: number;
  preferredLanguage: string;
  downloadDir: string;
  autoUpdatePlugins: boolean;
}

export interface RuntimeStatus {
  running: boolean;
  javaPath?: string | null;
  javaVersion?: string | null;
  jarPath?: string | null;
  loadedPlugins: number;
  providerCount: number;
  lastError?: string | null;
}

export interface DetectedPlayer {
  id: string;
  name: string;
  path: string;
}

export type NavTab =
  | 'home'
  | 'search'
  | 'library'
  | 'extensions'
  | 'downloads'
  | 'settings';
