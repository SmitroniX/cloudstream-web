package com.lagradost.cloudstream3.utils

import com.lagradost.cloudstream3.APIHolder
import java.net.URI
import java.util.concurrent.CopyOnWriteArrayList

enum class ExtractorLinkType {
    VIDEO,
    M3U8,
    DASH,
    TORRENT,
    MAGNET
}

enum class Qualities(val value: Int) {
    Unknown(400),
    P144(144),
    P240(240),
    P360(360),
    P480(480),
    P720(720),
    P1080(1080),
    P1440(1440),
    P2160(2160);

    companion object {
        fun getStringByQuality(quality: Int): String {
            return when {
                quality >= 2160 -> "4K"
                quality >= 1440 -> "1440p"
                quality >= 1080 -> "1080p"
                quality >= 720 -> "720p"
                quality >= 480 -> "480p"
                quality >= 360 -> "360p"
                quality >= 240 -> "240p"
                quality >= 144 -> "144p"
                else -> "Unknown"
            }
        }
    }
}

open class ExtractorLink @JvmOverloads constructor(
    open val source: String,
    open val name: String,
    open val url: String,
    open val referer: String = "",
    open val quality: Int = Qualities.Unknown.value,
    open val type: ExtractorLinkType = ExtractorLinkType.VIDEO,
    open val headers: Map<String, String> = mapOf(),
    open val extractorData: String? = null,
    open val isM3u8: Boolean = (type == ExtractorLinkType.M3U8),
    open val isDash: Boolean = (type == ExtractorLinkType.DASH)
) {
    constructor(
        source: String,
        name: String,
        url: String,
        referer: String,
        quality: Int,
        isM3u8: Boolean,
        headers: Map<String, String> = mapOf(),
        extractorData: String? = null
    ) : this(
        source = source,
        name = name,
        url = url,
        referer = referer,
        quality = quality,
        type = if (isM3u8) ExtractorLinkType.M3U8 else ExtractorLinkType.VIDEO,
        headers = headers,
        extractorData = extractorData,
        isM3u8 = isM3u8,
        isDash = false
    )
}

class ExtractorLinkBuilder(
    var source: String,
    var name: String,
    var url: String,
    var type: ExtractorLinkType = ExtractorLinkType.VIDEO
) {
    var referer: String = ""
    var quality: Int = Qualities.Unknown.value
    var headers: Map<String, String> = emptyMap()
    var extractorData: String? = null

    fun build(): ExtractorLink = ExtractorLink(
        source = source,
        name = name,
        url = url,
        referer = referer,
        quality = quality,
        type = type,
        headers = headers,
        extractorData = extractorData
    )
}

suspend inline fun newExtractorLink(
    source: String,
    name: String,
    url: String,
    type: ExtractorLinkType = ExtractorLinkType.VIDEO,
    initializer: ExtractorLinkBuilder.() -> Unit = {}
): ExtractorLink {
    val builder = ExtractorLinkBuilder(source, name, url, type)
    builder.initializer()
    return builder.build()
}

data class SubtitleFile @JvmOverloads constructor(
    val lang: String,
    val url: String,
    val headers: Map<String, String>? = null
)

abstract class ExtractorApi {
    open val name: String = ""
    open val mainUrl: String = ""
    open val requiresReferer: Boolean = false
    open val sourcePlugin: String? = null

    open fun getExtractorUrl(id: String): String = "$mainUrl/$id"

    open suspend fun getUrl(url: String, referer: String? = null): List<ExtractorLink>? = null

    open suspend fun getUrl(
        url: String,
        referer: String? = null,
        subtitleCallback: (SubtitleFile) -> Unit,
        callback: (ExtractorLink) -> Unit
    ) {
        getUrl(url, referer)?.forEach(callback)
    }

    suspend fun getSafeUrl(
        url: String,
        referer: String? = null,
        subtitleCallback: (SubtitleFile) -> Unit,
        callback: (ExtractorLink) -> Unit
    ) {
        try {
            getUrl(url, referer, subtitleCallback, callback)
        } catch (t: Throwable) {
            System.err.println("[ExtractorApi:$name] Error extracting $url: ${t.message}")
            t.printStackTrace(System.err)
        }
    }
}

val extractorApis: MutableList<ExtractorApi> = CopyOnWriteArrayList()

fun getQualityFromName(qualityName: String?): Int {
    if (qualityName.isNullOrBlank()) return Qualities.Unknown.value
    val lower = qualityName.lowercase()
    return when {
        "2160" in lower || "4k" in lower || "uhd" in lower -> Qualities.P2160.value
        "1440" in lower || "2k" in lower -> Qualities.P1440.value
        "1080" in lower || "fhd" in lower || "full hd" in lower -> Qualities.P1080.value
        "720" in lower || "hd" in lower -> Qualities.P720.value
        "480" in lower || "sd" in lower -> Qualities.P480.value
        "360" in lower -> Qualities.P360.value
        "240" in lower -> Qualities.P240.value
        "144" in lower -> Qualities.P144.value
        else -> {
            val digits = Regex("(\\d{3,4})p").find(lower)?.groupValues?.getOrNull(1)?.toIntOrNull()
            digits ?: Qualities.Unknown.value
        }
    }
}

private fun normalizeHost(url: String): String? {
    return try {
        URI(url).host?.lowercase()?.removePrefix("www.")
    } catch (_: Throwable) {
        null
    }
}

suspend fun loadExtractor(
    url: String,
    referer: String? = null,
    subtitleCallback: (SubtitleFile) -> Unit,
    callback: (ExtractorLink) -> Unit
): Boolean {
    val cleanUrl = url.trim()
    if (cleanUrl.isEmpty()) return false
    val targetHost = normalizeHost(cleanUrl)

    val allExtractors = (extractorApis + APIHolder.allExtractors).distinct()
    val matched = allExtractors.filter { ext ->
        val extMain = ext.mainUrl.trim()
        if (extMain.isEmpty()) return@filter false
        val extHost = normalizeHost(extMain)
        (targetHost != null && extHost != null && (targetHost == extHost || targetHost.endsWith(".$extHost"))) ||
            cleanUrl.startsWith(extMain, ignoreCase = true)
    }

    var found = false
    for (ext in matched) {
        var emitted = false
        ext.getSafeUrl(
            cleanUrl,
            referer,
            subtitleCallback = { sub ->
                subtitleCallback(sub)
            },
            callback = { link ->
                emitted = true
                found = true
                callback(link)
            }
        )
        if (emitted) break
    }
    return found
}

suspend fun loadExtractor(
    url: String,
    subtitleCallback: (SubtitleFile) -> Unit,
    callback: (ExtractorLink) -> Unit
): Boolean = loadExtractor(url, null, subtitleCallback, callback)
