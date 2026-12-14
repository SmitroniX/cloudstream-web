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
  "recommendations": [SearchItem],
  "episodes": [Episode],
  "movieData": "optional_data_for_movies",
  "trailerUrl": "optional"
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

### `AppSettings`
```json
{
  "playerMode": "builtin",
  "customPlayerPath": null,
  "javaPath": null,
  "subtitleFontSize": 20,
  "subtitleColor": "#FFFFFF",
  "subtitleBgOpacity": 0.65,
  "preferredQuality": 1080,
  "preferredLanguage": "en",
  "downloadDir": "/abs/path/downloads",
  "autoUpdatePlugins": true
}
```
`playerMode` values: `"builtin"`, `"mpv"`, `"vlc"`, `"custom"`.

---

## 3. Tauri Command Signatures (`src-tauri` <-> `src/`)

- `get_runtime_status() -> RuntimeStatus { running: bool, javaPath: Option<String>, javaVersion: Option<String>, jarPath: Option<String>, loadedPlugins: usize, providerCount: usize, lastError: Option<String> }`
- `restart_runtime() -> RuntimeStatus`
- `get_runtime_logs() -> Vec<String>`
- `list_repos() -> Vec<RepositoryConfig>`
- `add_repo(url: String) -> RepositoryConfig`
- `remove_repo(repo_id: String) -> ()`
- `fetch_repo_plugins(repo_url: String) -> Vec<SitePlugin>`
- `list_installed_plugins() -> Vec<InstalledPlugin>`
- `install_plugin(plugin: SitePlugin) -> InstalledPlugin`
- `import_local_cs3(file_path: String) -> InstalledPlugin`
- `toggle_plugin(internal_name: String, enabled: bool) -> InstalledPlugin`
- `uninstall_plugin(internal_name: String) -> ()`
- `check_plugin_updates() -> Vec<SitePlugin>`
- `list_providers() -> Vec<ProviderInfo>`
- `get_home_page(api_name: String, page: u32) -> HomePageResponse`
- `search_provider(api_name: String, query: String, page: u32) -> Vec<SearchItem>`
- `search_all_providers(query: String) -> Vec<SearchItem>`
- `get_media_details(api_name: String, url: String) -> MediaDetails`
- `get_stream_links(api_name: String, data: String) -> LoadLinksResult`
- `create_stream_session(url: String, referer: Option<String>, headers: Option<HashMap<String, String>>, link_type: Option<String>) -> String` (returns local `http://127.0.0.1:<port>/...` URL)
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
