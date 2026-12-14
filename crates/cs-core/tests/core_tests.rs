use cs_core::db::Database;
use cs_core::downloads::DownloadManager;
use cs_core::models::{
    AppSettings, DetectedPlayer, DownloadTask, Episode, HomePageResponse, HomePageSection,
    InstalledPlugin, LibraryItem, LoadLinksResult, MediaDetails, ProviderInfo, RepositoryConfig,
    RuntimeStatus, SearchItem, SitePlugin, StreamLink, SubtitleTrack, WatchProgress,
};
use cs_core::paths::AppPaths;
use cs_core::repo::RepoManager;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{Cursor, Write};
use std::sync::Arc;
use tempfile::TempDir;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

fn build_valid_cs3_bytes(manifest_json: &str) -> Vec<u8> {
    let buf = Vec::new();
    let cursor = Cursor::new(buf);
    let mut zip = ZipWriter::new(cursor);
    let options = SimpleFileOptions::default();
    zip.start_file("manifest.json", options).unwrap();
    zip.write_all(manifest_json.as_bytes()).unwrap();
    zip.start_file("classes.dex", options).unwrap();
    zip.write_all(b"dex\n035\0").unwrap();
    zip.finish().unwrap().into_inner()
}

fn build_zip_without_manifest() -> Vec<u8> {
    let buf = Vec::new();
    let cursor = Cursor::new(buf);
    let mut zip = ZipWriter::new(cursor);
    let options = SimpleFileOptions::default();
    zip.start_file("classes.dex", options).unwrap();
    zip.write_all(b"dex\n035\0").unwrap();
    zip.finish().unwrap().into_inner()
}

async fn spawn_mock_http<F, Fut>(handler: F) -> String
where
    F: Fn(String) -> Fut + Send + Sync + 'static,
    Fut: std::future::Future<Output = Vec<u8>> + Send + 'static,
{
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let handler = Arc::new(handler);

    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let h = Arc::clone(&handler);
            tokio::spawn(async move {
                let mut buf = vec![0u8; 8192];
                let n = socket.read(&mut buf).await.unwrap_or(0);
                if n == 0 {
                    return;
                }
                let req = String::from_utf8_lossy(&buf[..n]).to_string();
                let resp_bytes = h(req).await;
                let _ = socket.write_all(&resp_bytes).await;
                let _ = socket.shutdown().await;
            });
        }
    });

    format!("http://127.0.0.1:{}", addr.port())
}

fn http_ok(content_type: &str, body: &[u8]) -> Vec<u8> {
    let header = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let mut out = header.into_bytes();
    out.extend_from_slice(body);
    out
}

fn http_redirect(location: &str) -> Vec<u8> {
    format!(
        "HTTP/1.1 302 Found\r\nLocation: {location}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
    )
    .into_bytes()
}

#[test]
fn test_models_camel_case_serialization() {
    let repo = RepositoryConfig {
        id: "r1".into(),
        name: "Repo".into(),
        url: "https://example.com/repo.json".into(),
        description: Some("desc".into()),
        icon_url: Some("https://example.com/icon.png".into()),
        plugin_lists: vec!["https://example.com/plugins.json".into()],
        enabled: true,
        added_at: 1734190000,
    };
    let v = serde_json::to_value(&repo).unwrap();
    assert_eq!(v["iconUrl"], "https://example.com/icon.png");
    assert_eq!(v["pluginLists"][0], "https://example.com/plugins.json");
    assert_eq!(v["addedAt"], 1734190000);

    let site_plugin: SitePlugin = serde_json::from_str(
        r#"{
            "url": "https://example.com/p.cs3",
            "status": 1,
            "version": 12,
            "apiVersion": 1,
            "name": "Example",
            "internalName": "ExampleInternal",
            "authors": ["Alice"],
            "tvTypes": ["Movie", "TvSeries"],
            "fileSize": 4096
        }"#,
    )
    .unwrap();
    assert_eq!(site_plugin.internal_name, "ExampleInternal");
    assert_eq!(site_plugin.api_version, 1);
    assert_eq!(site_plugin.file_size, Some(4096));

    // Verify all other model types serialize with exact camelCase keys
    let installed = InstalledPlugin {
        internal_name: "Ex".into(),
        name: "Ex".into(),
        repo_url: None,
        version: 1,
        file_path: "/tmp/Ex.cs3".into(),
        sha256: "abc".into(),
        enabled: true,
        icon_url: None,
        description: None,
        authors: vec![],
        tv_types: vec!["Movie".into()],
        language: Some("en".into()),
        installed_at: 100,
    };
    assert_eq!(serde_json::to_value(&installed).unwrap()["internalName"], "Ex");

    let provider = ProviderInfo {
        name: "P".into(),
        main_url: "https://p.com".into(),
        lang: "en".into(),
        has_main_page: true,
        has_quick_search: false,
        supported_types: vec!["Movie".into()],
        source_plugin: "Ex".into(),
    };
    assert_eq!(serde_json::to_value(&provider).unwrap()["hasMainPage"], true);

    let search_item = SearchItem {
        name: "Film".into(),
        url: "https://p.com/1".into(),
        api_name: "P".into(),
        tv_type: Some("Movie".into()),
        poster_url: None,
        poster_headers: None,
        year: Some(2024),
        quality: Some("HD".into()),
        rating: Some(8.5),
        dub_status: Some("Subbed".into()),
    };
    assert_eq!(serde_json::to_value(&search_item).unwrap()["apiName"], "P");

    let home = HomePageResponse {
        sections: vec![HomePageSection {
            name: "Trending".into(),
            items: vec![search_item.clone()],
            is_horizontal: true,
        }],
        has_next: true,
    };
    assert_eq!(serde_json::to_value(&home).unwrap()["hasNext"], true);

    let details = MediaDetails {
        name: "Show".into(),
        url: "https://p.com/show".into(),
        api_name: "P".into(),
        tv_type: Some("TvSeries".into()),
        poster_url: None,
        background_poster_url: None,
        plot: None,
        year: Some(2024),
        rating: Some(9.0),
        duration_minutes: Some(45),
        tags: vec!["Sci-Fi".into()],
        actors: vec!["Actor".into()],
        recommendations: vec![search_item],
        episodes: vec![Episode {
            name: "Pilot".into(),
            season: Some(1),
            episode: Some(1),
            data: "ep1".into(),
            poster_url: None,
            description: None,
            rating: None,
            runtime_minutes: Some(45),
            air_date: Some("2024-01-01".into()),
        }],
        movie_data: None,
        trailer_url: None,
    };
    assert_eq!(serde_json::to_value(&details).unwrap()["durationMinutes"], 45);

    let links = LoadLinksResult {
        links: vec![StreamLink {
            source: "Vid".into(),
            name: "1080p".into(),
            url: "https://cdn/master.m3u8".into(),
            referer: Some("https://cdn".into()),
            quality: Some(1080),
            link_type: "M3u8".into(),
            headers: HashMap::new(),
            is_drm: false,
        }],
        subtitles: vec![SubtitleTrack {
            lang: "English".into(),
            url: "https://cdn/en.srt".into(),
            headers: HashMap::new(),
        }],
    };
    assert_eq!(serde_json::to_value(&links).unwrap()["links"][0]["linkType"], "M3u8");

    let runtime = RuntimeStatus {
        running: true,
        java_path: Some("java".into()),
        java_version: Some("25.0.2".into()),
        jar_path: Some("cs3-runtime-all.jar".into()),
        loaded_plugins: 2,
        provider_count: 3,
        last_error: None,
    };
    assert_eq!(serde_json::to_value(&runtime).unwrap()["providerCount"], 3);

    let player = DetectedPlayer {
        id: "mpv".into(),
        name: "mpv".into(),
        path: "/usr/bin/mpv".into(),
    };
    assert_eq!(serde_json::to_value(&player).unwrap()["id"], "mpv");
}

#[test]
fn test_app_paths_ensure_dirs() {
    let tmp = TempDir::new().unwrap();
    let paths = AppPaths {
        data_dir: tmp.path().join("data"),
        plugins_dir: tmp.path().join("data/plugins"),
        dex_cache_dir: tmp.path().join("cache/dex"),
        downloads_dir: tmp.path().join("downloads"),
        db_path: tmp.path().join("data/cloudstream.db"),
    };
    paths.ensure_dirs().unwrap();
    assert!(paths.data_dir.is_dir());
    assert!(paths.plugins_dir.is_dir());
    assert!(paths.dex_cache_dir.is_dir());
    assert!(paths.downloads_dir.is_dir());
}

#[test]
fn test_sqlite_crud_all_tables() {
    let tmp = TempDir::new().unwrap();
    let db = Database::open(&tmp.path().join("test.db")).unwrap();

    // Repos
    let repo = RepositoryConfig {
        id: "repo-1".into(),
        name: "Test Repo".into(),
        url: "https://example.com/repo.json".into(),
        description: Some("Testing".into()),
        icon_url: None,
        plugin_lists: vec!["https://example.com/plugins.json".into()],
        enabled: true,
        added_at: 1000,
    };
    db.upsert_repo(&repo).unwrap();
    assert_eq!(db.list_repos().unwrap().len(), 1);
    db.delete_repo("repo-1").unwrap();
    assert!(db.list_repos().unwrap().is_empty());

    // Installed plugins
    let plugin = InstalledPlugin {
        internal_name: "TestExt".into(),
        name: "Test Extension".into(),
        repo_url: Some("https://example.com/repo.json".into()),
        version: 5,
        file_path: "/tmp/TestExt.cs3".into(),
        sha256: "deadbeef".into(),
        enabled: true,
        icon_url: None,
        description: Some("desc".into()),
        authors: vec!["Dev".into()],
        tv_types: vec!["Movie".into()],
        language: Some("en".into()),
        installed_at: 2000,
    };
    db.upsert_installed_plugin(&plugin).unwrap();
    assert_eq!(db.list_installed_plugins().unwrap().len(), 1);
    let toggled = db.set_plugin_enabled("TestExt", false).unwrap();
    assert!(!toggled.enabled);
    db.delete_installed_plugin("TestExt").unwrap();
    assert!(db.list_installed_plugins().unwrap().is_empty());

    // Library
    let lib_item = LibraryItem {
        id: "P::1".into(),
        api_name: "P".into(),
        url: "https://p.com/1".into(),
        name: "Movie".into(),
        poster_url: None,
        tv_type: Some("Movie".into()),
        status: "watching".into(),
        updated_at: 3000,
    };
    db.upsert_library_item(&lib_item).unwrap();
    assert_eq!(db.list_library().unwrap()[0].status, "watching");
    db.delete_library_item("P::1").unwrap();
    assert!(db.list_library().unwrap().is_empty());

    // Watch History
    let wp = WatchProgress {
        id: "P::1::ep1".into(),
        api_name: "P".into(),
        media_url: "https://p.com/1".into(),
        episode_data: "ep1".into(),
        title: "Show".into(),
        episode_name: Some("Pilot".into()),
        season: Some(1),
        episode: Some(1),
        poster_url: None,
        position_secs: 120.5,
        duration_secs: 2400.0,
        updated_at: 4000,
    };
    db.upsert_watch_progress(&wp).unwrap();
    assert_eq!(db.list_watch_history().unwrap().len(), 1);
    db.clear_watch_history().unwrap();
    assert!(db.list_watch_history().unwrap().is_empty());

    // Downloads
    let dl = DownloadTask {
        id: "dl-1".into(),
        title: "Video".into(),
        episode_name: None,
        url: "https://cdn/v.mp4".into(),
        output_path: "/tmp/v.mp4".into(),
        status: "queued".into(),
        bytes_downloaded: 0,
        total_bytes: Some(1024),
        percent: 0.0,
        error: None,
        created_at: 5000,
    };
    db.upsert_download(&dl).unwrap();
    assert_eq!(db.list_downloads().unwrap().len(), 1);
    db.delete_download("dl-1").unwrap();
    assert!(db.list_downloads().unwrap().is_empty());

    // Settings
    let defaults = db.get_settings().unwrap();
    assert_eq!(defaults.player_mode, "builtin");
    let mut updated = AppSettings::default();
    updated.player_mode = "mpv".into();
    updated.subtitle_font_size = 26;
    db.save_settings(&updated).unwrap();
    let loaded = db.get_settings().unwrap();
    assert_eq!(loaded.player_mode, "mpv");
    assert_eq!(loaded.subtitle_font_size, 26);
}

#[tokio::test]
async fn test_repo_fetch_redirect_and_cs3_validation() {
    let manifest = r#"{
        "name": "Demo Plugin",
        "internalName": "DemoPlugin",
        "version": 7,
        "pluginClassName": "com.example.DemoPlugin"
    }"#;
    let cs3_bytes = Arc::new(build_valid_cs3_bytes(manifest));
    let expected_sha = hex::encode(Sha256::digest(&*cs3_bytes));

    let cs3_clone = Arc::clone(&cs3_bytes);
    let base = spawn_mock_http(move |req| {
        let cs3 = Arc::clone(&cs3_clone);
        async move {
            let first_line = req.lines().next().unwrap_or("");
            let path = first_line.split_whitespace().nth(1).unwrap_or("/");
            match path {
                "/short" => http_redirect("/repo.json"),
                "/repo.json" => http_ok(
                    "application/json",
                    br#"{
                        "name": "Mock Repo",
                        "description": "Test repo",
                        "pluginLists": ["/plugins.json"]
                    }"#,
                ),
                "/plugins.json" => http_ok(
                    "application/json",
                    br#"[{
                        "url": "/DemoPlugin.cs3",
                        "status": 1,
                        "version": 7,
                        "apiVersion": 1,
                        "name": "Demo Plugin",
                        "internalName": "DemoPlugin",
                        "authors": ["Test"],
                        "tvTypes": ["Movie"],
                        "language": "en"
                    }]"#,
                ),
                "/DemoPlugin.cs3" => http_ok("application/octet-stream", &cs3),
                "/bad-magic.cs3" => http_ok("application/octet-stream", b"NOT_A_ZIP_FILE"),
                "/no-manifest.cs3" => http_ok("application/octet-stream", &build_zip_without_manifest()),
                _ => b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n".to_vec(),
            }
        }
    })
    .await;

    let client = reqwest::Client::new();

    // Test redirect + repo.json
    let repo = RepoManager::fetch_repo(&client, &format!("{base}/short"))
        .await
        .unwrap();
    assert_eq!(repo.name, "Mock Repo");
    assert_eq!(repo.plugin_lists, vec![format!("{base}/plugins.json")]);

    // Test repo.json -> plugins.json
    let plugins = RepoManager::fetch_repo_plugins(&client, &format!("{base}/short"))
        .await
        .unwrap();
    assert_eq!(plugins.len(), 1);
    assert_eq!(plugins[0].url, format!("{base}/DemoPlugin.cs3"));

    // Test direct plugins.json
    let direct_plugins = RepoManager::fetch_repo_plugins(&client, &format!("{base}/plugins.json"))
        .await
        .unwrap();
    assert_eq!(direct_plugins.len(), 1);

    // Test download_plugin_cs3 valid
    let tmp = TempDir::new().unwrap();
    let installed = RepoManager::download_plugin_cs3(&client, &plugins[0], tmp.path())
        .await
        .unwrap();
    assert_eq!(installed.internal_name, "DemoPlugin");
    assert_eq!(installed.sha256, expected_sha);
    assert!(std::path::Path::new(&installed.file_path).exists());

    // Test invalid ZIP magic rejected
    let mut bad_magic = plugins[0].clone();
    bad_magic.url = format!("{base}/bad-magic.cs3");
    bad_magic.internal_name = "BadMagic".into();
    assert!(RepoManager::download_plugin_cs3(&client, &bad_magic, tmp.path())
        .await
        .is_err());
    assert!(!tmp.path().join("BadMagic.cs3").exists());

    // Test ZIP missing manifest.json rejected
    let mut no_manifest = plugins[0].clone();
    no_manifest.url = format!("{base}/no-manifest.cs3");
    no_manifest.internal_name = "NoManifest".into();
    assert!(RepoManager::download_plugin_cs3(&client, &no_manifest, tmp.path())
        .await
        .is_err());
    assert!(!tmp.path().join("NoManifest.cs3").exists());

    // Test local .cs3 import
    let local_src = tmp.path().join("local_source.cs3");
    std::fs::write(&local_src, &*cs3_bytes).unwrap();
    let import_dir = tmp.path().join("imported");
    let imported = RepoManager::import_local_cs3(&local_src, &import_dir).unwrap();
    assert_eq!(imported.internal_name, "DemoPlugin");
    assert_eq!(imported.sha256, expected_sha);
    assert!(import_dir.join("DemoPlugin.cs3").exists());
}

#[tokio::test]
async fn test_download_manager_direct_and_cancel() {
    let payload = Arc::new(vec![b'X'; 64 * 1024]);
    let payload_clone = Arc::clone(&payload);

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let base = format!("http://127.0.0.1:{}", addr.port());

    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let p = Arc::clone(&payload_clone);
            tokio::spawn(async move {
                let mut buf = vec![0u8; 4096];
                let n = socket.read(&mut buf).await.unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                let first = req.lines().next().unwrap_or("");
                let path = first.split_whitespace().nth(1).unwrap_or("/");
                if path == "/movie.mp4" {
                    assert!(req.contains("referer: https://custom.ref/"));
                    assert!(req.contains("x-token: secret"));
                    let resp = http_ok("video/mp4", &p);
                    let _ = socket.write_all(&resp).await;
                } else if path == "/slow.mp4" {
                    let hdr = "HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nContent-Length: 10000000\r\n\r\n";
                    let _ = socket.write_all(hdr.as_bytes()).await;
                    for _ in 0..50 {
                        if socket.write_all(&[0u8; 1024]).await.is_err() {
                            break;
                        }
                        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
                    }
                }
            });
        }
    });

    let tmp = TempDir::new().unwrap();
    let db = Arc::new(Database::open(&tmp.path().join("dl.db")).unwrap());
    let mgr = DownloadManager::new(Arc::clone(&db), reqwest::Client::new());

    let mut headers = HashMap::new();
    headers.insert("x-token".into(), "secret".into());

    let task = mgr
        .start_download(
            "Test Movie".into(),
            None,
            format!("{base}/movie.mp4"),
            tmp.path(),
            Some(headers),
            Some("https://custom.ref/".into()),
        )
        .await
        .unwrap();

    // Wait for completion
    for _ in 0..40 {
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        let tasks = db.list_downloads().unwrap();
        if let Some(t) = tasks.iter().find(|x| x.id == task.id) {
            if t.status == "completed" {
                assert_eq!(t.bytes_downloaded, payload.len() as u64);
                assert_eq!(t.percent, 100.0);
                assert_eq!(std::fs::read(&t.output_path).unwrap().len(), payload.len());
                break;
            }
        }
    }
    let final_task = db
        .list_downloads()
        .unwrap()
        .into_iter()
        .find(|x| x.id == task.id)
        .unwrap();
    assert_eq!(final_task.status, "completed");

    // Test cancellation
    let slow_task = mgr
        .start_download(
            "Slow Movie".into(),
            Some("Ep 1".into()),
            format!("{base}/slow.mp4"),
            tmp.path(),
            None,
            None,
        )
        .await
        .unwrap();

    tokio::time::sleep(std::time::Duration::from_millis(60)).await;
    mgr.cancel_download(&slow_task.id).unwrap();

    for _ in 0..30 {
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        let t = db
            .list_downloads()
            .unwrap()
            .into_iter()
            .find(|x| x.id == slow_task.id)
            .unwrap();
        if t.status == "cancelled" {
            break;
        }
    }
    let cancelled = db
        .list_downloads()
        .unwrap()
        .into_iter()
        .find(|x| x.id == slow_task.id)
        .unwrap();
    assert_eq!(cancelled.status, "cancelled");
}
