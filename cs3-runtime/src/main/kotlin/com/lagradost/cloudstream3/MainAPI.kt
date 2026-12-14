@file:JvmName("MainAPIKt")

package com.lagradost.cloudstream3

import android.util.Base64
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.json.JsonMapper
import com.fasterxml.jackson.module.kotlin.kotlinModule
import com.lagradost.cloudstream3.utils.AppUtils
import com.lagradost.cloudstream3.utils.ExtractorLink
import com.lagradost.cloudstream3.utils.Qualities
import com.lagradost.cloudstream3.utils.getQualityFromName
import kotlinx.serialization.json.Json
import java.net.URI
import java.nio.charset.StandardCharsets
import java.util.Date
import java.util.EnumSet

val json: Json = Json {
    ignoreUnknownKeys = true
    isLenient = true
    coerceInputValues = true
}

val mapper: JsonMapper = JsonMapper.builder()
    .addModule(kotlinModule())
    .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false)
    .configure(DeserializationFeature.ACCEPT_SINGLE_VALUE_AS_ARRAY, true)
    .build()

open class MainAPI {
    open var name: String = "MainAPI"
    open var mainUrl: String = ""
    open var lang: String = "en"
    open var hasMainPage: Boolean = false
    open var hasQuickSearch: Boolean = false
    open var hasChromecastSupport: Boolean = true
    open var hasDownloadSupport: Boolean = true
    open var sequentialMainPage: Boolean = false
    open var sequentialMainPageDelay: Long = 0L
    open var usesWebView: Boolean = false
    open var supportedTypes: Set<TvType> = setOf(TvType.Movie, TvType.TvSeries)
    open var mainPage: List<MainPageData> = emptyList()
    open var vpnStatus: VPNStatus = VPNStatus.None
    open var providerType: ProviderType = ProviderType.DirectProvider
    open var instantLinkLoading: Boolean = false
    open val iconId: Int? = null
    open val iconBackgroundId: Int? = null
    open var sourcePlugin: String? = null

    open suspend fun getMainPage(page: Int, request: MainPageRequest): HomePageResponse? = null

    open suspend fun search(query: String): List<SearchResponse>? = null

    open suspend fun search(query: String, page: Int): SearchResponseList? {
        val list = if (page <= 1) search(query) else null
        return list?.let { SearchResponseList(it, hasNext = false) }
    }

    open suspend fun quickSearch(query: String): List<SearchResponse>? = null

    open suspend fun load(url: String): LoadResponse? = null

    open suspend fun loadLinks(
        data: String,
        isCasting: Boolean,
        subtitleCallback: (SubtitleFile) -> Unit,
        callback: (ExtractorLink) -> Unit
    ): Boolean = false

    open fun getVideoInterceptor(extractorLink: ExtractorLink): okhttp3.Interceptor? = null
}

fun MainAPI.fixUrlNull(url: String?): String? {
    if (url.isNullOrBlank()) return null
    return fixUrl(url)
}

fun MainAPI.fixUrl(url: String): String {
    val trimmed = url.trim()
    if (trimmed.isEmpty()) return ""
    if (trimmed.startsWith("http://", ignoreCase = true) || trimmed.startsWith("https://", ignoreCase = true)) {
        return trimmed
    }
    if (trimmed.startsWith("//")) {
        val scheme = try {
            URI(mainUrl).scheme ?: "https"
        } catch (_: Throwable) {
            "https"
        }
        return "$scheme:$trimmed"
    }
    return try {
        URI(mainUrl).resolve(trimmed).toString()
    } catch (_: Throwable) {
        val base = mainUrl.trimEnd('/')
        if (trimmed.startsWith("/")) "$base$trimmed" else "$base/$trimmed"
    }
}

fun fixTitle(str: String): String {
    return str.trim().replace(Regex("\\s+"), " ")
}

fun httpsify(url: String): String {
    return if (url.startsWith("http://", ignoreCase = true)) {
        "https://" + url.substring(7)
    } else {
        url
    }
}

fun mainPageOf(vararg elements: Pair<String, String>): List<MainPageData> {
    return elements.map { (data, name) -> MainPageData(name = name, data = data) }
}

fun newHomePageResponse(
    name: String,
    list: List<SearchResponse>,
    hasNext: Boolean? = null
): HomePageResponse {
    return HomePageResponse(listOf(HomePageList(name, list)), hasNext ?: list.isNotEmpty())
}

fun newHomePageResponse(
    list: HomePageList,
    hasNext: Boolean? = null
): HomePageResponse {
    return HomePageResponse(listOf(list), hasNext ?: list.list.isNotEmpty())
}

fun newHomePageResponse(
    list: List<HomePageList>,
    hasNext: Boolean? = null
): HomePageResponse {
    return HomePageResponse(list, hasNext ?: list.any { it.list.isNotEmpty() })
}

fun newSearchResponseList(
    items: List<SearchResponse>,
    hasNext: Boolean = false
): SearchResponseList {
    return SearchResponseList(items, hasNext)
}

fun MainAPI.newMovieSearchResponse(
    name: String,
    url: String,
    type: TvType = TvType.Movie,
    fix: Boolean = true,
    initializer: MovieSearchResponse.() -> Unit = {}
): MovieSearchResponse {
    return MovieSearchResponse(
        name = fixTitle(name),
        url = if (fix) fixUrl(url) else url,
        apiName = this.name,
        type = type
    ).apply(initializer)
}

fun MainAPI.newTvSeriesSearchResponse(
    name: String,
    url: String,
    type: TvType = TvType.TvSeries,
    fix: Boolean = true,
    initializer: TvSeriesSearchResponse.() -> Unit = {}
): TvSeriesSearchResponse {
    return TvSeriesSearchResponse(
        name = fixTitle(name),
        url = if (fix) fixUrl(url) else url,
        apiName = this.name,
        type = type
    ).apply(initializer)
}

fun MainAPI.newAnimeSearchResponse(
    name: String,
    url: String,
    type: TvType = TvType.Anime,
    fix: Boolean = true,
    initializer: AnimeSearchResponse.() -> Unit = {}
): AnimeSearchResponse {
    return AnimeSearchResponse(
        name = fixTitle(name),
        url = if (fix) fixUrl(url) else url,
        apiName = this.name,
        type = type
    ).apply(initializer)
}

fun MainAPI.newLiveSearchResponse(
    name: String,
    url: String,
    type: TvType = TvType.Live,
    fix: Boolean = true,
    initializer: LiveSearchResponse.() -> Unit = {}
): LiveSearchResponse {
    return LiveSearchResponse(
        name = fixTitle(name),
        url = if (fix) fixUrl(url) else url,
        apiName = this.name,
        type = type
    ).apply(initializer)
}

suspend fun MainAPI.newMovieLoadResponse(
    name: String,
    url: String,
    type: TvType = TvType.Movie,
    dataUrl: String?,
    initializer: suspend MovieLoadResponse.() -> Unit = {}
): MovieLoadResponse {
    val fixedUrl = fixUrl(url)
    val fixedData = dataUrl?.let { if (it.startsWith("http") || it.startsWith("/")) fixUrl(it) else it } ?: fixedUrl
    return MovieLoadResponse(
        name = fixTitle(name),
        url = fixedUrl,
        apiName = this.name,
        type = type,
        dataUrl = fixedData
    ).apply { initializer() }
}

suspend fun MainAPI.newTvSeriesLoadResponse(
    name: String,
    url: String,
    type: TvType = TvType.TvSeries,
    episodes: List<Episode>,
    initializer: suspend TvSeriesLoadResponse.() -> Unit = {}
): TvSeriesLoadResponse {
    return TvSeriesLoadResponse(
        name = fixTitle(name),
        url = fixUrl(url),
        apiName = this.name,
        type = type,
        episodes = episodes
    ).apply { initializer() }
}

suspend fun MainAPI.newAnimeLoadResponse(
    name: String,
    url: String,
    type: TvType = TvType.Anime,
    comingSoonIfNone: Boolean = false,
    initializer: suspend AnimeLoadResponse.() -> Unit = {}
): AnimeLoadResponse {
    val resp = AnimeLoadResponse(
        name = fixTitle(name),
        url = fixUrl(url),
        apiName = this.name,
        type = type
    ).apply { initializer() }
    if (comingSoonIfNone && resp.episodes.values.all { it.isEmpty() }) {
        resp.comingSoon = true
    }
    return resp
}

suspend fun MainAPI.newLiveStreamLoadResponse(
    name: String,
    url: String,
    dataUrl: String,
    initializer: suspend LiveStreamLoadResponse.() -> Unit = {}
): LiveStreamLoadResponse {
    return LiveStreamLoadResponse(
        name = fixTitle(name),
        url = fixUrl(url),
        apiName = this.name,
        dataUrl = dataUrl
    ).apply { initializer() }
}

fun MainAPI.newEpisode(
    data: Any?,
    initializer: Episode.() -> Unit = {}
): Episode {
    return newEpisode(data, true, initializer)
}

fun MainAPI.newEpisode(
    data: Any?,
    fix: Boolean,
    initializer: Episode.() -> Unit = {}
): Episode {
    val raw = data?.toString() ?: ""
    val fixed = if (fix && (raw.startsWith("http") || raw.startsWith("/"))) fixUrl(raw) else raw
    return Episode(data = fixed).apply(initializer)
}

suspend fun newSubtitleFile(
    lang: String,
    url: String,
    initializer: suspend SubtitleFile.() -> Unit = {}
): SubtitleFile {
    return SubtitleFile(lang = lang, url = url).apply { initializer() }
}

fun Episode.addDate(date: Date?) {
    if (date != null) {
        this.date = date.time
    }
}

fun AnimeLoadResponse.addEpisodes(status: DubStatus, episodes: List<Episode>) {
    val existing = this.episodes[status].orEmpty()
    this.episodes[status] = existing + episodes
}

fun AnimeSearchResponse.addDubStatus(dubStatus: DubStatus, episodes: Int? = null) {
    if (this.dubStatus == null) {
        this.dubStatus = EnumSet.of(dubStatus)
    } else {
        this.dubStatus?.add(dubStatus)
    }
    if (episodes != null) {
        this.episodes[dubStatus] = episodes
    }
}

fun AnimeSearchResponse.addDubStatus(isDub: Boolean, episodes: Int? = null) {
    addDubStatus(if (isDub) DubStatus.Dubbed else DubStatus.Subbed, episodes)
}

fun AnimeSearchResponse.addDubStatus(
    isDub: Boolean,
    isSub: Boolean,
    dubEpisodes: Int? = null,
    subEpisodes: Int? = null
) {
    if (isDub) addDubStatus(DubStatus.Dubbed, dubEpisodes)
    if (isSub) addDubStatus(DubStatus.Subbed, subEpisodes)
}

fun SearchResponse.addQuality(qualityString: String?) {
    this.quality = getQualityFromString(qualityString)
}

fun getQualityFromString(qualityString: String?): SearchQuality? {
    if (qualityString.isNullOrBlank()) return null
    val norm = qualityString.uppercase().replace(" ", "").replace("-", "")
    return when {
        "4K" in norm || "2160" in norm || "UHD" in norm -> SearchQuality.UHD
        "1080" in norm || "FHD" in norm -> SearchQuality.FHD
        "BLURAY" in norm -> SearchQuality.BluRay
        "WEBRIP" in norm -> SearchQuality.WebRip
        "HDR" in norm -> SearchQuality.HDR
        "720" in norm || "HD" == norm -> SearchQuality.HD
        "HQ" in norm -> SearchQuality.HQ
        "DVDRIP" in norm -> SearchQuality.DvdRip
        "DVD" in norm -> SearchQuality.DVD
        "480" in norm || "SD" in norm -> SearchQuality.SD
        "HDCAM" in norm -> SearchQuality.HdCam
        "CAM" in norm -> SearchQuality.Cam
        else -> null
    }
}

fun getDurationFromString(input: String?): Int? {
    if (input.isNullOrBlank()) return null
    val s = input.lowercase().trim()
    val hm = Regex("(\\d+)\\s*h(?:ours?|rs?)?\\s*(\\d+)?\\s*m?").find(s)
    if (hm != null) {
        val h = hm.groupValues[1].toIntOrNull() ?: 0
        val m = hm.groupValues[2].toIntOrNull() ?: 0
        return h * 60 + m
    }
    val mins = Regex("(\\d+)\\s*(?:min|minutes|m)\\b").find(s)?.groupValues?.getOrNull(1)?.toIntOrNull()
    if (mins != null) return mins
    return s.toIntOrNull()
}

fun base64Decode(string: String): String {
    return String(Base64.decode(string, Base64.DEFAULT), StandardCharsets.UTF_8)
}

fun base64DecodeArray(string: String): ByteArray {
    return Base64.decode(string, Base64.DEFAULT)
}

fun base64Encode(array: ByteArray): String {
    return Base64.encodeToString(array, Base64.NO_WRAP)
}

fun base64Encode(string: String): String {
    return Base64.encodeToString(string.toByteArray(StandardCharsets.UTF_8), Base64.NO_WRAP)
}

fun logError(throwable: Throwable) {
    com.lagradost.cloudstream3.mvvm.logError(throwable)
}

fun <T> safeApiCall(apiCall: () -> T): T? {
    return try {
        apiCall()
    } catch (t: Throwable) {
        logError(t)
        null
    }
}

suspend fun <T> suspendSafeApiCall(apiCall: suspend () -> T): T? {
    return try {
        apiCall()
    } catch (t: Throwable) {
        logError(t)
        null
    }
}

inline fun <reified T> parseJson(text: String): T = AppUtils.parseJson(text)

inline fun <reified T> tryParseJson(text: String?): T? = AppUtils.tryParseJson(text)

fun getQualityFromPost(quality: String?): Int = getQualityFromName(quality)
