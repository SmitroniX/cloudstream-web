use serde::{Deserialize, Deserializer, Serialize};
use std::collections::HashMap;

fn default_true() -> bool {
    true
}

fn default_one_i32() -> i32 {
    1
}

fn default_link_type() -> String {
    "Video".to_string()
}

fn deserialize_null_default<'de, D, T>(deserializer: D) -> Result<T, D::Error>
where
    T: Default + Deserialize<'de>,
    D: Deserializer<'de>,
{
    let opt = Option::deserialize(deserializer)?;
    Ok(opt.unwrap_or_default())
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryConfig {
    #[serde(default)]
    pub id: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub name: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub url: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub icon_url: Option<String>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub plugin_lists: Vec<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub added_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SitePlugin {
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub url: String,
    #[serde(default = "default_one_i32")]
    pub status: i32,
    #[serde(default)]
    pub version: i64,
    #[serde(default = "default_one_i32")]
    pub api_version: i32,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub name: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub internal_name: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub authors: Vec<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub repository_url: Option<String>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub tv_types: Vec<String>,
    #[serde(default)]
    pub language: Option<String>,
    #[serde(default)]
    pub icon_url: Option<String>,
    #[serde(default)]
    pub file_size: Option<u64>,
    #[serde(default)]
    pub repo_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct InstalledPlugin {
    pub internal_name: String,
    pub name: String,
    #[serde(default)]
    pub repo_url: Option<String>,
    pub version: i64,
    pub file_path: String,
    pub sha256: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub icon_url: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub authors: Vec<String>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub tv_types: Vec<String>,
    #[serde(default)]
    pub language: Option<String>,
    pub installed_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProviderInfo {
    pub name: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub main_url: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub lang: String,
    #[serde(default)]
    pub has_main_page: bool,
    #[serde(default)]
    pub has_quick_search: bool,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub supported_types: Vec<String>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub source_plugin: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SearchItem {
    pub name: String,
    pub url: String,
    pub api_name: String,
    #[serde(default)]
    pub tv_type: Option<String>,
    #[serde(default)]
    pub poster_url: Option<String>,
    #[serde(default)]
    pub poster_headers: Option<HashMap<String, String>>,
    #[serde(default)]
    pub year: Option<i32>,
    #[serde(default)]
    pub quality: Option<String>,
    #[serde(default)]
    pub rating: Option<f64>,
    #[serde(default)]
    pub dub_status: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HomePageSection {
    pub name: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub items: Vec<SearchItem>,
    #[serde(default)]
    pub is_horizontal: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HomePageResponse {
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub sections: Vec<HomePageSection>,
    #[serde(default)]
    pub has_next: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Episode {
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub name: String,
    #[serde(default)]
    pub season: Option<i32>,
    #[serde(default)]
    pub episode: Option<i32>,
    pub data: String,
    #[serde(default)]
    pub poster_url: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub rating: Option<f64>,
    #[serde(default)]
    pub runtime_minutes: Option<i32>,
    #[serde(default)]
    pub air_date: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MediaDetails {
    pub name: String,
    pub url: String,
    pub api_name: String,
    #[serde(default)]
    pub tv_type: Option<String>,
    #[serde(default)]
    pub poster_url: Option<String>,
    #[serde(default)]
    pub background_poster_url: Option<String>,
    #[serde(default)]
    pub plot: Option<String>,
    #[serde(default)]
    pub year: Option<i32>,
    #[serde(default)]
    pub rating: Option<f64>,
    #[serde(default)]
    pub duration_minutes: Option<i32>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub tags: Vec<String>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub actors: Vec<String>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub recommendations: Vec<SearchItem>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub episodes: Vec<Episode>,
    #[serde(default)]
    pub movie_data: Option<String>,
    #[serde(default)]
    pub trailer_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StreamLink {
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub source: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub name: String,
    pub url: String,
    #[serde(default)]
    pub referer: Option<String>,
    #[serde(default)]
    pub quality: Option<i32>,
    #[serde(default = "default_link_type", deserialize_with = "deserialize_null_default")]
    pub link_type: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub headers: HashMap<String, String>,
    #[serde(default)]
    pub is_drm: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleTrack {
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub lang: String,
    pub url: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub headers: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct LoadLinksResult {
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub links: Vec<StreamLink>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub subtitles: Vec<SubtitleTrack>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LibraryItem {
    pub id: String,
    pub api_name: String,
    pub url: String,
    pub name: String,
    #[serde(default)]
    pub poster_url: Option<String>,
    #[serde(default)]
    pub tv_type: Option<String>,
    pub status: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WatchProgress {
    pub id: String,
    pub api_name: String,
    pub media_url: String,
    pub episode_data: String,
    pub title: String,
    #[serde(default)]
    pub episode_name: Option<String>,
    #[serde(default)]
    pub season: Option<i32>,
    #[serde(default)]
    pub episode: Option<i32>,
    #[serde(default)]
    pub poster_url: Option<String>,
    pub position_secs: f64,
    pub duration_secs: f64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DownloadTask {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub episode_name: Option<String>,
    pub url: String,
    pub output_path: String,
    pub status: String,
    #[serde(default)]
    pub bytes_downloaded: u64,
    #[serde(default)]
    pub total_bytes: Option<u64>,
    #[serde(default)]
    pub percent: f64,
    #[serde(default)]
    pub error: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub player_mode: String,
    #[serde(default)]
    pub custom_player_path: Option<String>,
    #[serde(default)]
    pub java_path: Option<String>,
    pub subtitle_font_size: u32,
    pub subtitle_color: String,
    pub subtitle_bg_opacity: f64,
    pub preferred_quality: u32,
    pub preferred_language: String,
    pub download_dir: String,
    pub auto_update_plugins: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            player_mode: "builtin".to_string(),
            custom_player_path: None,
            java_path: None,
            subtitle_font_size: 20,
            subtitle_color: "#FFFFFF".to_string(),
            subtitle_bg_opacity: 0.65,
            preferred_quality: 1080,
            preferred_language: "en".to_string(),
            download_dir: String::new(),
            auto_update_plugins: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeStatus {
    pub running: bool,
    #[serde(default)]
    pub java_path: Option<String>,
    #[serde(default)]
    pub java_version: Option<String>,
    #[serde(default)]
    pub jar_path: Option<String>,
    #[serde(default)]
    pub loaded_plugins: usize,
    #[serde(default)]
    pub provider_count: usize,
    #[serde(default)]
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DetectedPlayer {
    pub id: String,
    pub name: String,
    pub path: String,
}
