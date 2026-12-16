@file:JvmName("ExtractorApiKt")

package com.lagradost.cloudstream3.utils

import com.lagradost.cloudstream3.APIHolder
import com.lagradost.cloudstream3.SubtitleFile
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withTimeoutOrNull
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

val INFER_TYPE: ExtractorLinkType? = null

fun inferTypeFromUrl(url: String): ExtractorLinkType {
    val clean = url.trim().lowercase()
    if (clean.startsWith("magnet:")) return ExtractorLinkType.MAGNET
    val path = try {
        URI(clean).path ?: clean
    } catch (_: Throwable) {
        clean.substringBefore('?').substringBefore('#')
    }
    return when {
        path.endsWith(".m3u8") || ".m3u8" in clean -> ExtractorLinkType.M3U8
        path.endsWith(".mpd") || ".mpd" in clean -> ExtractorLinkType.DASH
        path.endsWith(".torrent") -> ExtractorLinkType.TORRENT
        else -> ExtractorLinkType.VIDEO
    }
}

fun httpsify(url: String): String {
    return if (url.startsWith("http://", ignoreCase = true)) {
        "https://" + url.substring(7)
    } else {
        url
    }
}

fun getAndUnpack(string: String): String {
    return JsUnpacker(string).unpack() ?: string
}

open class ExtractorLink(
    open var source: String,
    open var name: String,
    open var url: String,
    open var referer: String = "",
    open var quality: Int = Qualities.Unknown.value,
    open var headers: Map<String, String> = mapOf(),
    open var extractorData: String? = null,
    open var type: ExtractorLinkType = inferTypeFromUrl(url),
    open var videoUrlData: List<Any?> = emptyList()
) {
    open var isM3u8: Boolean
        get() = type == ExtractorLinkType.M3U8
        set(value) {
            if (value) type = ExtractorLinkType.M3U8
        }

    open var isDash: Boolean
        get() = type == ExtractorLinkType.DASH
        set(value) {
            if (value) type = ExtractorLinkType.DASH
        }

    constructor(
        source: String,
        name: String,
        url: String,
        referer: String,
        quality: Int,
        type: ExtractorLinkType,
        headers: Map<String, String> = mapOf(),
        extractorData: String? = null,
        isM3u8: Boolean = (type == ExtractorLinkType.M3U8),
        isDash: Boolean = (type == ExtractorLinkType.DASH)
    ) : this(
        source = source,
        name = name,
        url = url,
        referer = referer,
        quality = quality,
        headers = headers,
        extractorData = extractorData,
        type = when {
            isM3u8 -> ExtractorLinkType.M3U8
            isDash -> ExtractorLinkType.DASH
            else -> type
        }
    )

    @JvmOverloads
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
        headers = headers,
        extractorData = extractorData,
        type = if (isM3u8) ExtractorLinkType.M3U8 else ExtractorLinkType.VIDEO
    )

    constructor(
        source: String,
        name: String,
        url: String,
        referer: String,
        quality: Int,
        type: ExtractorLinkType
    ) : this(
        source = source,
        name = name,
        url = url,
        referer = referer,
        quality = quality,
        headers = emptyMap(),
        extractorData = null,
        type = type
    )
}

suspend fun newExtractorLink(
    source: String,
    name: String,
    url: String,
    type: ExtractorLinkType? = INFER_TYPE,
    initializer: suspend ExtractorLink.() -> Unit = {}
): ExtractorLink {
    val resolvedType = type ?: inferTypeFromUrl(url)
    val link = ExtractorLink(
        source = source,
        name = name,
        url = url,
        type = resolvedType
    )
    link.initializer()
    return link
}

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
            val completed = withTimeoutOrNull(12_000L) {
                getUrl(url, referer, subtitleCallback, callback)
                true
            }
            if (completed == null) {
                System.err.println("[ExtractorApi:$name] Timed out extracting $url after 12000ms")
            }
        } catch (t: Throwable) {
            if (t is CancellationException) {
                currentCoroutineContext().ensureActive()
            }
            System.err.println("[ExtractorApi:$name] Error extracting $url: ${t.message}")
            t.printStackTrace(System.err)
        }
    }
}

val extractorApis: MutableList<ExtractorApi> = CopyOnWriteArrayList(createDefaultBuiltInExtractors())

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

private fun domainStem(host: String?): String? {
    if (host.isNullOrBlank()) return null
    val parts = host.split('.').filter { it.isNotBlank() }
    return when {
        parts.size >= 2 -> parts[parts.size - 2]
        parts.isNotEmpty() -> parts[0]
        else -> null
    }
}

private fun isDirectMediaUrl(url: String): Boolean {
    val lower = url.substringBefore('?').substringBefore('#').lowercase()
    return lower.endsWith(".m3u8") ||
        lower.endsWith(".mp4") ||
        lower.endsWith(".mkv") ||
        lower.endsWith(".webm") ||
        lower.endsWith(".mpd") ||
        lower.endsWith(".ts")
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
    val targetStem = domainStem(targetHost)

    // Prioritize plugin-defined extractors first, then built-in extractors
    val allExtractors = (APIHolder.allExtractors + extractorApis).distinct()

    val exactMatched = allExtractors.filter { ext ->
        val extMain = ext.mainUrl.trim()
        if (extMain.isEmpty()) return@filter false
        val extHost = normalizeHost(extMain)
        (targetHost != null && extHost != null && (targetHost == extHost || targetHost.endsWith(".$extHost"))) ||
            cleanUrl.startsWith(extMain, ignoreCase = true)
    }

    val matched = if (exactMatched.isNotEmpty()) {
        exactMatched
    } else if (!targetStem.isNullOrBlank() && targetStem.length >= 4) {
        allExtractors.filter { ext ->
            val extStem = domainStem(normalizeHost(ext.mainUrl.trim()))
            extStem != null && extStem.equals(targetStem, ignoreCase = true)
        }
    } else {
        emptyList()
    }

    var found = false
    for (ext in matched) {
        var emitted = false
        withTimeoutOrNull(12_000L) {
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
        }
        if (emitted) break
    }

    if (!found && isDirectMediaUrl(cleanUrl)) {
        val label = targetHost ?: "Direct"
        val q = getQualityFromName(cleanUrl)
        val directLink = ExtractorLink(
            source = label,
            name = if (q != Qualities.Unknown.value) "$label ${Qualities.getStringByQuality(q)}" else label,
            url = cleanUrl,
            referer = referer ?: "",
            quality = q,
            type = inferTypeFromUrl(cleanUrl)
        )
        callback(directLink)
        return true
    }

    return found
}

suspend fun loadExtractor(
    url: String,
    subtitleCallback: (SubtitleFile) -> Unit,
    callback: (ExtractorLink) -> Unit
): Boolean = loadExtractor(url, null, subtitleCallback, callback)

suspend fun loadExtractor(
    url: String,
    callback: (ExtractorLink) -> Unit
): Boolean = loadExtractor(url, null, {}, callback)

suspend fun loadExtractor(
    url: String,
    referer: String? = null
): List<ExtractorLink> {
    val links = mutableListOf<ExtractorLink>()
    loadExtractor(url, referer, {}, { links.add(it) })
    return links
}
