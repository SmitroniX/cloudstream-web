use cs_bridge::{discover_java, BridgeConfig, SidecarBridge};
use cs_core::models::AppSettings;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use tempfile::TempDir;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

fn fat_jar_path() -> PathBuf {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let jar = manifest_dir
        .join("..")
        .join("..")
        .join("cs3-runtime")
        .join("build")
        .join("libs")
        .join("cs3-runtime-all.jar");
    assert!(
        jar.is_file(),
        "Expected cs3-runtime-all.jar at {} (run gradlew fatJar first)",
        jar.display()
    );
    jar
}

fn build_test_cs3_plugin(temp_dir: &Path, runtime_jar: &Path) -> PathBuf {
    let src_dir = temp_dir.join("plugin_src").join("com").join("bridge");
    let out_dir = temp_dir.join("plugin_classes");
    std::fs::create_dir_all(&src_dir).unwrap();
    std::fs::create_dir_all(&out_dir).unwrap();

    let java_source = r#"
package com.bridge;

import android.content.Context;
import android.util.Base64;
import android.util.Log;
import com.lagradost.cloudstream3.*;
import com.lagradost.cloudstream3.plugins.CloudstreamPlugin;
import com.lagradost.cloudstream3.plugins.Plugin;
import com.lagradost.cloudstream3.utils.ExtractorLink;
import com.lagradost.cloudstream3.utils.ExtractorLinkType;
import com.lagradost.cloudstream3.utils.Qualities;
import com.lagradost.cloudstream3.SubtitleFile;
import kotlin.Unit;
import kotlin.coroutines.Continuation;
import kotlin.jvm.functions.Function1;

import java.nio.charset.StandardCharsets;
import java.util.*;

@CloudstreamPlugin
public class BridgePlugin extends Plugin {
    @Override
    public void load(Context context) {
        System.out.println("RUST_BRIDGE_STDOUT_NOISE_ON_LOAD");
        Log.i("BridgePlugin", "Loaded plugin in " + context.getFilesDir().getName());
        registerMainAPI(new BridgeApi());
    }
}

class BridgeApi extends MainAPI {
    BridgeApi() {
        setName("BridgeCinema");
        setMainUrl("https://bridge.example.com");
        setLang("en");
        setHasMainPage(true);
        setHasQuickSearch(true);
        setSupportedTypes(new HashSet<>(Arrays.asList(TvType.Movie, TvType.TvSeries)));
        setMainPage(Collections.singletonList(new MainPageData("Popular", "popular", false)));
    }

    @Override
    public Object getMainPage(int page, MainPageRequest request, Continuation<? super HomePageResponse> cont) {
        System.out.println("RUST_BRIDGE_STDOUT_NOISE_IN_MAINPAGE");
        String decoded = new String(Base64.decode("QnJpZGdl", Base64.DEFAULT), StandardCharsets.UTF_8);
        MovieSearchResponse item = new MovieSearchResponse(
            decoded + " Title p" + page,
            "https://bridge.example.com/movie/1",
            getName(),
            TvType.Movie,
            "https://bridge.example.com/poster.jpg",
            2025,
            null,
            SearchQuality.FHD,
            null,
            Score.from10(8.9)
        );
        return new HomePageResponse(
            Collections.singletonList(new HomePageList(request.getName(), Collections.singletonList(item), false)),
            true
        );
    }

    @Override
    public Object search(String query, Continuation<? super List<? extends SearchResponse>> cont) {
        MovieSearchResponse item = new MovieSearchResponse(
            "Result: " + query,
            "https://bridge.example.com/movie/search",
            getName(),
            TvType.Movie,
            null,
            2024,
            null,
            SearchQuality.HD,
            null,
            Score.from10(8.0)
        );
        return Collections.singletonList(item);
    }

    @Override
    public Object quickSearch(String query, Continuation<? super List<? extends SearchResponse>> cont) {
        MovieSearchResponse item = new MovieSearchResponse(
            "QuickResult: " + query,
            "https://bridge.example.com/movie/quick",
            getName(),
            TvType.Movie,
            null,
            2024,
            null,
            null,
            null,
            null
        );
        return Collections.singletonList(item);
    }

    @Override
    public Object load(String url, Continuation<? super LoadResponse> cont) {
        Episode ep = new Episode(
            "https://bridge.example.com/ep/1",
            "Episode One",
            1,
            1,
            null,
            null,
            "First episode",
            null,
            42,
            null,
            null
        );
        return new TvSeriesLoadResponse(
            "Bridge Show",
            url,
            getName(),
            TvType.TvSeries,
            Collections.singletonList(ep),
            "https://bridge.example.com/poster.jpg",
            2025,
            "A test show for Rust bridge.",
            ShowStatus.Ongoing,
            8800,
            Collections.singletonList("Drama"),
            42,
            new ArrayList<>(),
            Collections.emptyList(),
            Collections.emptyList(),
            false,
            new HashMap<>(),
            null,
            null,
            null,
            url,
            null,
            Score.from10(8.8)
        );
    }

    @Override
    public Object loadLinks(
        String data,
        boolean isCasting,
        Function1<? super SubtitleFile, Unit> subtitleCallback,
        Function1<? super ExtractorLink, Unit> callback,
        Continuation<? super Boolean> cont
    ) {
        subtitleCallback.invoke(new SubtitleFile("English", "https://bridge.example.com/en.srt", Collections.emptyMap()));
        callback.invoke(new ExtractorLink(
            "BridgeStream",
            "BridgeStream 1080p",
            "https://bridge.example.com/stream.m3u8",
            "https://bridge.example.com/",
            Qualities.P1080.getValue(),
            ExtractorLinkType.M3U8,
            Collections.emptyMap(),
            null,
            true,
            false
        ));
        return Boolean.TRUE;
    }
}
"#;

    let java_file = src_dir.join("BridgePlugin.java");
    std::fs::write(&java_file, java_source).unwrap();

    let java_bin = discover_java(None, None).expect("java must be installed");
    let javac_name = if cfg!(windows) { "javac.exe" } else { "javac" };
    let javac_bin = java_bin.with_file_name(javac_name);

    let output = Command::new(&javac_bin)
        .arg("-cp")
        .arg(runtime_jar)
        .arg("-d")
        .arg(&out_dir)
        .arg(&java_file)
        .output()
        .expect("Failed to run javac");
    assert!(
        output.status.success(),
        "javac failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );

    let cs3_path = temp_dir.join("BridgePlugin.cs3");
    let file = std::fs::File::create(&cs3_path).unwrap();
    let mut zip = ZipWriter::new(file);
    let opts = SimpleFileOptions::default();

    zip.start_file("manifest.json", opts).unwrap();
    zip.write_all(
        br#"{"name":"BridgePlugin","pluginClassName":"com.bridge.BridgePlugin","version":1}"#,
    )
    .unwrap();

    for entry in std::fs::read_dir(out_dir.join("com").join("bridge")).unwrap() {
        let entry = entry.unwrap();
        let path = entry.path();
        if path.is_file() {
            let name = format!("com/bridge/{}", entry.file_name().to_string_lossy());
            zip.start_file(name, opts).unwrap();
            let bytes = std::fs::read(&path).unwrap();
            zip.write_all(&bytes).unwrap();
        }
    }
    zip.finish().unwrap();
    cs3_path
}

#[tokio::test]
async fn test_sidecar_bridge_end_to_end() {
    let temp = TempDir::new().unwrap();
    let jar_path = fat_jar_path();
    let cs3_path = build_test_cs3_plugin(temp.path(), &jar_path);

    let bridge = SidecarBridge::start(
        jar_path,
        temp.path().join("data"),
        temp.path().join("cache"),
        None,
    )
    .await
    .expect("SidecarBridge::start should succeed");

    let ping = bridge.ping().await.expect("ping should succeed");
    assert!(ping.ok);
    assert!(!ping.java_version.is_empty());

    let status = bridge.status().await;
    assert!(status.running);
    assert_eq!(status.loaded_plugins, 0);

    let loaded = bridge
        .load_plugin("bridge_fixture", &cs3_path)
        .await
        .expect("load_plugin should succeed");
    assert_eq!(loaded.plugin_name, "BridgePlugin");
    assert_eq!(loaded.providers.len(), 1);
    assert_eq!(loaded.providers[0].name, "BridgeCinema");

    let providers = bridge
        .list_providers()
        .await
        .expect("list_providers should succeed");
    assert_eq!(providers.len(), 1);
    assert_eq!(providers[0].name, "BridgeCinema");

    let main_page = bridge
        .get_main_page("BridgeCinema", 1)
        .await
        .expect("get_main_page should succeed");
    assert!(main_page.has_next);
    assert_eq!(main_page.sections.len(), 1);
    assert_eq!(main_page.sections[0].name, "Popular");
    assert_eq!(main_page.sections[0].items[0].name, "Bridge Title p1");

    let search_hits = bridge
        .search("BridgeCinema", "dune", 1)
        .await
        .expect("search should succeed");
    assert_eq!(search_hits.len(), 1);
    assert_eq!(search_hits[0].name, "Result: dune");

    let quick_hits = bridge
        .quick_search("BridgeCinema", "matrix")
        .await
        .expect("quick_search should succeed");
    assert_eq!(quick_hits.len(), 1);
    assert_eq!(quick_hits[0].name, "QuickResult: matrix");

    let details = bridge
        .load("BridgeCinema", "https://bridge.example.com/show/1")
        .await
        .expect("load should succeed");
    assert_eq!(details.name, "Bridge Show");
    assert_eq!(details.episodes.len(), 1);
    assert_eq!(details.episodes[0].name, "Episode One");

    let links = bridge
        .load_links("BridgeCinema", "https://bridge.example.com/ep/1")
        .await
        .expect("load_links should succeed");
    assert_eq!(links.links.len(), 1);
    assert_eq!(links.links[0].link_type, "M3u8");
    assert_eq!(links.links[0].quality, Some(1080));
    assert_eq!(links.subtitles.len(), 1);
    assert_eq!(links.subtitles[0].lang, "English");

    // Verify plugin System.out.println went to stderr ring buffer and did not break NDJSON
    tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    let logs = bridge.get_logs().await;
    assert!(
        logs.iter().any(|l| l.contains("RUST_BRIDGE_STDOUT_NOISE_ON_LOAD")),
        "Expected redirected plugin stdout in logs, got: {logs:?}"
    );
    assert!(
        logs.iter().any(|l| l.contains("RUST_BRIDGE_STDOUT_NOISE_IN_MAINPAGE")),
        "Expected redirected mainPage stdout in logs, got: {logs:?}"
    );

    // Verify restart reloads tracked plugins cleanly
    bridge.restart().await.expect("restart should succeed");
    let providers_after_restart = bridge
        .list_providers()
        .await
        .expect("list_providers after restart should succeed");
    assert_eq!(providers_after_restart.len(), 1);
    assert_eq!(providers_after_restart[0].name, "BridgeCinema");

    bridge
        .unload_plugin("bridge_fixture")
        .await
        .expect("unload_plugin should succeed");
    let providers_after_unload = bridge.list_providers().await.unwrap();
    assert!(providers_after_unload.is_empty());

    bridge.shutdown().await.expect("shutdown should succeed");
    let status_after = bridge.status().await;
    assert!(!status_after.running);
}

#[tokio::test]
async fn test_concurrent_rpc_and_missing_java_override() {
    let missing_java = PathBuf::from("Z:/definitely/missing/java.exe");
    assert!(discover_java(Some(&missing_java), None).is_err());

    let temp = TempDir::new().unwrap();
    let jar_path = fat_jar_path();
    let cs3_path = build_test_cs3_plugin(temp.path(), &jar_path);

    let bridge = SidecarBridge::start(
        jar_path,
        temp.path().join("data"),
        temp.path().join("cache"),
        None,
    )
    .await
    .unwrap();
    bridge.load_plugin("bridge_fixture", &cs3_path).await.unwrap();

    let (r1, r2, r3, r4) = tokio::join!(
        bridge.ping(),
        bridge.search("BridgeCinema", "alpha", 1),
        bridge.search("BridgeCinema", "beta", 1),
        bridge.get_main_page("BridgeCinema", 2),
    );
    assert!(r1.unwrap().ok);
    assert_eq!(r2.unwrap()[0].name, "Result: alpha");
    assert_eq!(r3.unwrap()[0].name, "Result: beta");
    assert_eq!(r4.unwrap().sections[0].items[0].name, "Bridge Title p2");

    bridge.shutdown().await.unwrap();
}

#[tokio::test]
async fn test_sidecar_bridge_start_with_config_from_settings() {
    let settings = AppSettings {
        jvm_max_heap_mb: 384,
        provider_timeout_secs: 45,
        dns_provider: "cloudflare".to_string(),
        custom_user_agent: Some("CustomAgent/2.0".to_string()),
        allow_insecure_ssl: true,
        ..Default::default()
    };

    let cfg = BridgeConfig::from_settings(&settings);
    assert_eq!(cfg.jvm_max_heap_mb, 384);
    assert_eq!(cfg.call_timeout_secs, 45);
    assert_eq!(cfg.dns_provider, "cloudflare");
    assert_eq!(cfg.custom_user_agent.as_deref(), Some("CustomAgent/2.0"));
    assert!(cfg.allow_insecure_ssl);

    let temp = TempDir::new().unwrap();
    let jar_path = fat_jar_path();
    let bridge = SidecarBridge::start_with_config(
        jar_path,
        temp.path().join("data"),
        temp.path().join("cache"),
        cfg,
    )
    .await
    .expect("SidecarBridge::start_with_config should succeed");

    let ping = bridge.ping().await.expect("ping should succeed");
    assert!(ping.ok);
    bridge.shutdown().await.unwrap();
}

#[test]
fn test_discover_java_priority_with_bundled_jre() {
    let temp = TempDir::new().unwrap();
    let bin_name = if cfg!(windows) { "java.exe" } else { "java" };

    let bundled_dir = temp.path().join("bundled").join("bin");
    std::fs::create_dir_all(&bundled_dir).unwrap();
    let bundled_java = bundled_dir.join(bin_name);
    std::fs::write(&bundled_java, b"stub").unwrap();

    let explicit_dir = temp.path().join("explicit").join("bin");
    std::fs::create_dir_all(&explicit_dir).unwrap();
    let explicit_java = explicit_dir.join(bin_name);
    std::fs::write(&explicit_java, b"stub").unwrap();

    // Explicit java_path wins over bundled_java_path
    let resolved = discover_java(Some(&explicit_java), Some(&bundled_java)).unwrap();
    assert_eq!(resolved, explicit_java);

    // bundled_java_path is used when explicit java_path is None
    let resolved = discover_java(None, Some(&bundled_java)).unwrap();
    assert_eq!(resolved, bundled_java);

    // Missing bundled_java_path falls back cleanly to system Java
    let missing_bundled = temp.path().join("missing").join(bin_name);
    let fallback = discover_java(None, Some(&missing_bundled));
    assert!(fallback.is_ok(), "Expected fallback to system Java when bundled path is absent");
}
