# Shared IPC & Data Contracts (`camelCase` JSON)

All JSON payloads across:
1. JVM Sidecar (`cs3-runtime` <-> `cs-bridge` via NDJSON stdin/stdout)
2. Tauri Commands (`src-tauri` <-> `src/` React UI)
3. `cs-core::models`

MUST match these exact `camelCase` field names and types.

---

## 1. NDJSON JSON-RPC 2.0 Framing (`cs3-runtime` <-> `cs-bridge`)

Request (1 line JSON + `\n`):
```json
{"jsonrpc":"2.0","id":1,"method":"ping","params":{}}
```

Success Response (1 line JSON + `\n`):
```json
{"jsonrpc":"2.0","id":1,"result":{...}}
```

Error Response (1 line JSON + `\n`):
```json
{"jsonrpc":"2.0","id":1,"error":{"code":-32000,"message":"...","data":"optional stacktrace"}}
```

### Methods

1. `ping`
   - Params: `{}`
   - Result: `{"ok": true, "javaVersion": "25.0.2", "loadedPlugins": 0, "providers": 0}`

2. `loadPlugin`
   - Params: `{"path": "/abs/path/to/plugin.cs3", "id": "internal_name"}`
   - Result:
     ```json
     {
       "pluginName": "ExamplePlugin",
       "providers": [ProviderInfo],
       "extractors": ["ExtractorName"]
     }
     ```

3. `unloadPlugin`
   - Params: `{"id": "internal_name"}`
   - Result: `{"ok": true}`

4. `listProviders`
   - Params: `{}`
   - Result: `[ProviderInfo]`

5. `getMainPage`
   - Params: `{"apiName": "Example", "page": 1}`
   - Result: `HomePageResponse`

6. `search`
   - Params: `{"apiName": "Example", "query": "inception", "page": 1}`
   - Result: `[SearchItem]`

7. `quickSearch`
   - Params: `{"apiName": "Example", "query": "inception"}`
   - Result: `[SearchItem]`

8. `load`
   - Params: `{"apiName": "Example", "url": "https://..."}`
   - Result: `MediaDetails`

9. `loadLinks`
   - Params: `{"apiName": "Example", "data": "..."}`
   - Result: `LoadLinksResult`

10. `shutdown`
   - Params: `{}`
   - Result: `{"ok": true}`

---

## 2. Canonical Domain Models (`camelCase`)

### `RepositoryConfig`
```json
{
  "id": "uuid",
  "name": "My Repo",
  "url": "https://.../repo.json",
  "description": "optional",
  "iconUrl": "optional",
  "pluginLists": ["https://.../plugins.json"],
  "enabled": true,
  "addedAt": 1734190000
}
```

### `SitePlugin`
```json
{
  "url": "https://.../Plugin.cs3",
  "status": 1,
  "version": 12,
  "apiVersion": 1,
  "name": "Example",
  "internalName": "Example",
  "authors": ["Author"],
  "description": "optional",
  "repositoryUrl": "optional",
  "tvTypes": ["Movie", "TvSeries"],
  "language": "en",
  "iconUrl": "optional",
  "fileSize": 123456,
  "repoUrl": "https://.../repo.json"
}
```

### `InstalledPlugin`
```json
{
  "internalName": "Example",
  "name": "Example",
  "repoUrl": "https://.../repo.json",
  "version": 12,
  "filePath": "/abs/path/Example.cs3",
  "sha256": "hex...",
  "enabled": true,
  "iconUrl": "optional",
  "description": "optional",
  "authors": ["Author"],
  "tvTypes": ["Movie"],
  "language": "en",
  "installedAt": 1734190000
}
```

### `ProviderInfo`
```json
{
  "name": "Example",
  "mainUrl": "https://example.com",
  "lang": "en",
  "hasMainPage": true,
  "hasQuickSearch": false,
  "supportedTypes": ["Movie", "TvSeries"],
  "sourcePlugin": "internal_name_or_path"
}
```

### `SearchItem`
```json
{
  "name": "Title",
  "url": "https://...",
  "apiName": "Example",
  "tvType": "Movie",
  "posterUrl": "https://...",
  "posterHeaders": {"Referer": "https://..."},
  "year": 2024,
  "quality": "HD",
  "rating": 8.2,
  "dubStatus": "Subbed"
}
```

### `HomePageSection` & `HomePageResponse`
```json
{
  "sections": [
    {
      "name": "Trending",
      "items": [SearchItem],
      "isHorizontal": false
    }
  ],
  "hasNext": true
}
```

### `Episode`
```json
{
  "name": "Pilot",
  "season": 1,
  "episode": 1,
  "data": "episode_load_data_or_url",
  "posterUrl": "optional",
  "description": "optional",
  "rating": 8.5,
  "runtimeMinutes": 45,
  "airDate": "2024-01-01"
}
```

### `MediaDetails`
```json
{
  "name": "Title",
  "url": "https://...",
  "apiName": "Example",
  "tvType": "TvSeries",
  "posterUrl": "optional",
  "backgroundPosterUrl": "optional",
  "plot": "optional",
  "year": 2024,
  "rating": 8.4,
  "durationMinutes": 120,
  "tags": ["Action", "Sci-Fi"],
  "actors": ["Actor 1"],
  "actorProfiles": [{"name": "Actor 1", "imageUrl": "https://...", "role": "Main"}],
  "contentRating": "PG-13",
  "externalIds": {"imdb": "tt1234567"},
  "recommendations": [SearchItem],
  "episodes": [Episode],
  "movieData": "optional_data_for_movies",
  "trailerUrl": "optional"
}
```

### `PluginSettings`
```json
{
  "pluginId": "HDHub4u",
  "hasCustomSettings": false,
  "providers": [
    {
      "name": "HDHub4u",
      "mainUrl": "https://...",
      "defaultMainUrl": "https://...",
      "lang": "hi"
    }
  ],
  "entries": [
    {"key": "preferredDomain", "value": "https://..."}
  ]
}
```

### `StreamLink` & `SubtitleTrack` & `LoadLinksResult`
```json
{
  "links": [
    {
      "source": "VidSrc",
      "name": "VidSrc 1080p",
      "url": "https://.../master.m3u8",
      "referer": "https://...",
      "quality": 1080,
      "linkType": "M3u8",
      "headers": {"User-Agent": "..."},
      "isDrm": false
    }
  ],
  "subtitles": [
    {
      "lang": "English",
      "url": "https://.../en.srt",
      "headers": {}
    }
  ]
}
```
`linkType` values: `"Video"`, `"M3u8"`, `"Dash"`, `"Torrent"`, `"Magnet"`.

### `LibraryItem`
```json
{
  "id": "apiName::url_hash_or_key",
  "apiName": "Example",
  "url": "https://...",
  "name": "Title",
  "posterUrl": "optional",
  "tvType": "Movie",
  "status": "watching",
  "updatedAt": 1734190000
}
```
`status` values: `"watching"`, `"plan_to_watch"`, `"completed"`, `"on_hold"`, `"dropped"`.

### `WatchProgress`
```json
{
  "id": "apiName::mediaUrl::episodeData",
  "apiName": "Example",
  "mediaUrl": "https://...",
  "episodeData": "...",
  "title": "Show Title",
  "episodeName": "S1E1 Pilot",
  "season": 1,
  "episode": 1,
  "posterUrl": "optional",
  "positionSecs": 420.5,
  "durationSecs": 2700.0,
  "updatedAt": 1734190000
}
```

### `DownloadTask`
```json
{
  "id": "uuid",
  "title": "Movie / Show",
  "episodeName": "optional",
  "url": "https://...",
  "outputPath": "/abs/path/video.mp4",
  "status": "downloading",
  "bytesDownloaded": 1048576,
  "totalBytes": 10485760,
  "percent": 10.0,
  "error": null,
  "createdAt": 1734190000
}
```
`status` values: `"queued"`, `"downloading"`, `"completed"`, `"failed"`, `"cancelled"`.

### `AppSettings` (All fields `#[serde(default)]` for backward compatibility)
```json
{
  "theme": "system",
  "startupTab": "home",
  "preferredLanguage": "en",
  "preferredLanguages": ["en"],
  "confirmOnExit": false,
  "lastActiveProvider": null,

  "playerMode": "builtin",
  "customPlayerPath": null,
  "preferredQuality": 1080,
  "defaultPlaybackSpeed": 1.0,
  "seekStepSecs": 10,
  "skipIntroSecs": 85,
  "autoPlayNext": true,
  "rememberTrackPrefs": true,
  "resizeMode": "contain",
  "resumeThresholdSecs": 10,

  "autoLoadSubtitles": true,
  "preferredSubtitleLanguage": "en",
  "subtitleFontSize": 20,
  "subtitleFontFamily": "sans",
  "subtitleColor": "#FFFFFF",
  "subtitleBgColor": "#000000",
  "subtitleBgOpacity": 0.65,
  "subtitleEdgeStyle": "shadow",
  "subtitleBottomOffset": 48,
  "subtitleDelayMs": 0,

  "posterSize": "normal",
  "showContinueWatchingInSidebar": true,
  "showRatings": true,
  "showQualityBadges": true,
  "heroAutoRotateSecs": 8,
  "compactSidebar": false,
  "sidebarMode": "expanded",
  "enableNsfw": false,

  "autoUpdatePlugins": true,
  "providerTimeoutSecs": 60,
  "preferDub": false,
  "hideDownPlugins": false,
  "concurrentSearchLimit": 6,

  "dnsProvider": "system",
  "streamPerformanceMode": "auto",
  "customUserAgent": null,
  "httpProxyUrl": null,
  "allowInsecureSsl": false,

  "downloadDir": "/abs/path/downloads",
  "maxConcurrentDownloads": 2,
  "downloadFormat": "mp4",

  "javaPath": null,
  "jvmMaxHeapMb": 512,
  "hasCompletedOnboarding": false
}
```
Enum values:
- `theme`: `"system"` | `"light"` | `"dark"` | `"serivia"` | `"amoled"` | `"slate"`
- `sidebarMode`: `"expanded"` | `"compact"` | `"hidden"`
- `startupTab`: `"home"` | `"search"` | `"library"`
- `playerMode`: `"builtin"` | `"mpv"` | `"vlc"` | `"custom"`
- `resizeMode`: `"contain"` | `"cover"` | `"fill"`
- `subtitleFontFamily`: `"sans"` | `"serif"` | `"mono"`
- `subtitleEdgeStyle`: `"shadow"` | `"outline"` | `"none"`
- `dnsProvider`: `"system"` | `"cloudflare"` | `"google"` | `"adguard"` | `"quad9"`
- `streamPerformanceMode`: `"auto"` | `"turbo"` | `"saver"`
- `downloadFormat`: `"mp4"` | `"ts"`

### `SuggestedRepo`
```json
{
  "name": "raghav repo",
  "url": "cloudstreamrepo://raw.githubusercontent.com/KSHITIJ8473/raghav/builds/repo.json",
  "rawUrl": "https://raw.githubusercontent.com/KSHITIJ8473/raghav/builds/repo.json",
  "description": "Optional summary",
  "language": "en",
  "iconUrl": null
}
```

### `RepoPreview`
```json
{
  "repo": RepositoryConfig,
  "plugins": [SitePlugin],
  "alreadyInstalled": false
}
```

### `RuntimeBootState`
```json
{
  "phase": "starting",
  "message": "Starting CloudStream runtime...",
  "percent": 10
}
```
`phase` values: `"extracting"` | `"starting"` | `"loading_plugins"` | `"ready"` | `"error"`.

### `StorageStats`
```json
{
  "dbBytes": 131072,
  "pluginsBytes": 2048000,
  "dexCacheBytes": 4096000,
  "downloadsBytes": 0,
  "dataDir": "/abs/path/data",
  "downloadsDir": "/abs/path/downloads"
}
```

### `WatchTogetherHostInfo`
```json
{
  "roomCode": "CS-ABC123",
  "lanWsUrl": "ws://192.168.1.10:54321/ws/watch-together/CS-ABC123",
  "localWsUrl": "ws://127.0.0.1:54321/ws/watch-together/CS-ABC123",
  "port": 54321
}
```

### `BackupBundle`
```json
{
  "version": 1,
  "exportedAt": 1734190000,
  "repos": [RepositoryConfig],
  "installedPlugins": [InstalledPlugin],
  "library": [LibraryItem],
  "watchHistory": [WatchProgress],
  "settings": AppSettings
}
```

---

## 3. Tauri Command Signatures (`src-tauri` <-> `src/`)

- `get_runtime_status() -> RuntimeStatus { running: bool, javaPath: Option<String>, javaVersion: Option<String>, jarPath: Option<String>, loadedPlugins: usize, providerCount: usize, lastError: Option<String> }`
- `get_runtime_boot_state() -> RuntimeBootState`
- `restart_runtime() -> RuntimeStatus`
- `get_runtime_logs() -> Vec<String>`
- `list_repos() -> Vec<RepositoryConfig>`
- `add_repo(url: String) -> RepositoryConfig`
- `remove_repo(repo_id: String) -> ()`
- `fetch_repo_plugins(repo_url: String) -> Vec<SitePlugin>`
- `preview_repo(url: String) -> RepoPreview`
- `fetch_suggested_repos() -> Vec<SuggestedRepo>`
- `list_installed_plugins() -> Vec<InstalledPlugin>`
- `install_plugin(plugin: SitePlugin) -> InstalledPlugin`
- `import_local_cs3(file_path: String) -> InstalledPlugin`
- `toggle_plugin(internal_name: String, enabled: bool) -> InstalledPlugin`
- `uninstall_plugin(internal_name: String) -> ()`
- `check_plugin_updates() -> Vec<SitePlugin>`
- `get_plugin_settings(plugin_id: String) -> PluginSettings`
- `save_plugin_settings(plugin_id: String, domain_overrides: HashMap<String, String>, entries: HashMap<String, String>) -> PluginSettings`
- `list_providers() -> Vec<ProviderInfo>`
- `refresh_providers() -> Vec<ProviderInfo>`
- `get_home_page(api_name: String, page: u32) -> HomePageResponse`
- `search_provider(api_name: String, query: String, page: u32) -> Vec<SearchItem>`
- `search_all_providers(query: String) -> Vec<SearchItem>`
- `get_media_details(api_name: String, url: String) -> MediaDetails`
- `get_stream_links(api_name: String, data: String) -> LoadLinksResult`
- `create_stream_session(url: String, referer: Option<String>, headers: Option<HashMap<String, String>>, link_type: Option<String>) -> String` (returns local `http://127.0.0.1:<port>/...` URL)
- `get_cast_stream_url(url: String, referer: Option<String>, headers: Option<HashMap<String, String>>, link_type: Option<String>) -> String` (returns LAN `http://<lan-ip>:<cast-port>/...` URL for Smart TVs / mobile players)
- `start_watch_together_host(room_code: Option<String>) -> WatchTogetherHostInfo` (ensures LAN WebSocket hub is listening at `/ws/watch-together/<room_code>`)
- `create_subtitle_url(url: String, headers: Option<HashMap<String, String>>) -> String` (returns local `http://127.0.0.1:<port>/subtitle/<id>` WebVTT URL)
- `create_image_proxy_url(url: String, referer: Option<String>) -> String` (returns local `http://127.0.0.1:<port>/image?...` URL)
- `detect_external_players() -> Vec<DetectedPlayer { id: String, name: String, path: String }>`
- `launch_external_player(player_id: String, url: String, referer: Option<String>, headers: Option<HashMap<String, String>>, subtitle_url: Option<String>, title: Option<String>, start_secs: Option<f64>, progress_context: Option<WatchProgress>) -> ()`
- `list_library() -> Vec<LibraryItem>`
- `upsert_library_item(item: LibraryItem) -> LibraryItem`
- `remove_library_item(id: String) -> ()`
- `list_watch_history() -> Vec<WatchProgress>`
- `save_watch_progress(progress: WatchProgress) -> WatchProgress`
- `clear_watch_history() -> ()`
- `list_downloads() -> Vec<DownloadTask>`
- `start_download(title: String, episode_name: Option<String>, url: String, headers: Option<HashMap<String, String>>, referer: Option<String>) -> DownloadTask`
- `cancel_download(id: String) -> ()`
- `delete_download(id: String) -> ()`
- `open_downloads_folder() -> ()`
- `get_settings() -> AppSettings`
- `save_settings(settings: AppSettings) -> AppSettings`
- `get_storage_stats() -> StorageStats`
- `clear_dex_cache() -> u64`
- `export_backup(file_path: String) -> BackupBundle`
- `import_backup(file_path: String) -> BackupBundle`
- `register_protocol_handler() -> String`
- `take_pending_deep_link() -> Option<String>`

---

## 4. Tauri Events (`src-tauri` -> `src/`)

- `"runtime-status"`: payload `RuntimeBootState` — emitted as the embedded JVM runtime extracts, boots, loads plugins, becomes ready, or encounters a startup error.
- `"plugins-loaded"`: payload `Vec<ProviderInfo>` — emitted once startup plugin loading finishes (and on plugin install/toggle/uninstall/runtime restart) so `HomePage` auto-fetches without manual navigation.
- `"deep-link-repo"`: payload `String` (normalized URL) — emitted when a `cloudstreamrepo://` URI arrives.
