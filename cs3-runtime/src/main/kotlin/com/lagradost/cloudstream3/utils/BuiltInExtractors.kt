package com.lagradost.cloudstream3.utils

import com.lagradost.cloudstream3.SubtitleFile
import com.lagradost.cloudstream3.app
import org.json.JSONObject
import java.net.URI

/**
 * Built-in extractors covering common CloudStream hosters that Android CloudStream bundles in
 * core (`PixelDrain`, `GoFile`, `HubCloud`, `GDFlix`, `StreamWish`, `VidHide`, `FileLions`,
 * `FileMoon`, `LuluStream`, `Vidmoly`, `MixDrop`, `DoodStream`, `StreamTape`, `Voe`, `Mp4Upload`).
 */
fun createDefaultBuiltInExtractors(): List<ExtractorApi> = listOf(
    PixelDrainExtractor(),
    GoFileExtractor(),
    HubCloudExtractor(),
    GDFlixExtractor(),
    PackedJsVideoExtractor("StreamWish", "https://streamwish.to"),
    PackedJsVideoExtractor("VidHide", "https://vidhidevip.com"),
    PackedJsVideoExtractor("FileLions", "https://filelions.to"),
    PackedJsVideoExtractor("FileMoon", "https://filemoon.sx"),
    PackedJsVideoExtractor("LuluStream", "https://lulustream.com"),
    PackedJsVideoExtractor("Vidmoly", "https://vidmoly.to"),
    PackedJsVideoExtractor("MixDrop", "https://mixdrop.ag"),
    PackedJsVideoExtractor("DoodStream", "https://dood.to"),
    PackedJsVideoExtractor("StreamTape", "https://streamtape.com"),
    PackedJsVideoExtractor("Voe", "https://voe.sx"),
    PackedJsVideoExtractor("Mp4Upload", "https://mp4upload.com"),
    PackedJsVideoExtractor("Upstream", "https://upstream.to"),
    PackedJsVideoExtractor("Uqload", "https://uqload.to"),
    PackedJsVideoExtractor("Sendvid", "https://sendvid.com"),
)

private fun guessQualityFromUrlOrLabel(text: String, fallback: Int = Qualities.P1080.value): Int {
    val q = getQualityFromName(text)
    return if (q != Qualities.Unknown.value) q else fallback
}

class PixelDrainExtractor : ExtractorApi() {
    override val name = "PixelDrain"
    override val mainUrl = "https://pixeldrain.com"
    override val requiresReferer = false

    override suspend fun getUrl(
        url: String,
        referer: String?,
        subtitleCallback: (SubtitleFile) -> Unit,
        callback: (ExtractorLink) -> Unit
    ) {
        val idMatch = Regex("""pixeldrain\.(?:com|dev|net)/(?:u|api/file|d)/([A-Za-z0-9_-]+)""")
            .find(url)
        val fileId = idMatch?.groupValues?.getOrNull(1) ?: return
        val host = try {
            URI(url).let { "${it.scheme ?: "https"}://${it.host}" }
        } catch (_: Throwable) {
            mainUrl
        }
        val directUrl = "$host/api/file/$fileId?download"
        callback(
            newExtractorLink(name, name, directUrl, ExtractorLinkType.VIDEO) {
                this.referer = url
                this.quality = guessQualityFromUrlOrLabel(url, Qualities.P1080.value)
            }
        )
    }
}

class GoFileExtractor : ExtractorApi() {
    override val name = "GoFile"
    override val mainUrl = "https://gofile.io"
    override val requiresReferer = false

    override suspend fun getUrl(
        url: String,
        referer: String?,
        subtitleCallback: (SubtitleFile) -> Unit,
        callback: (ExtractorLink) -> Unit
    ) {
        val contentId = Regex("""gofile\.io/d/([A-Za-z0-9_-]+)""").find(url)
            ?.groupValues?.getOrNull(1) ?: return
        val accountResp = app.post("https://api.gofile.io/accounts").text
        val token = JSONObject(accountResp).optJSONObject("data")?.optString("token")
            ?.takeIf { it.isNotBlank() } ?: return
        val headers = mapOf("Authorization" to "Bearer $token")
        val contentResp = app.get(
            "https://api.gofile.io/contents/$contentId?wt=4fd6sg89d7s6",
            headers = headers
        ).text
        val dataObj = JSONObject(contentResp).optJSONObject("data") ?: return
        val children = dataObj.optJSONObject("children") ?: return
        val authHeaders = mapOf("Cookie" to "accountToken=$token")
        val keys = children.keys()
        while (keys.hasNext()) {
            val child = children.optJSONObject(keys.next()) ?: continue
            val link = child.optString("link").takeIf { it.isNotBlank() } ?: continue
            val fname = child.optString("name", "GoFile")
            callback(
                newExtractorLink(name, "$name · $fname", link, ExtractorLinkType.VIDEO) {
                    this.referer = "$mainUrl/"
                    this.quality = guessQualityFromUrlOrLabel(fname, Qualities.P1080.value)
                    this.headers = authHeaders
                }
            )
        }
    }
}

class HubCloudExtractor : ExtractorApi() {
    override val name = "HubCloud"
    override val mainUrl = "https://hubcloud.lol"
    override val requiresReferer = false

    override suspend fun getUrl(
        url: String,
        referer: String?,
        subtitleCallback: (SubtitleFile) -> Unit,
        callback: (ExtractorLink) -> Unit
    ) {
        val initialDoc = app.get(url, referer = referer).document
        val redirectUrl = initialDoc.selectFirst("a#download, a.btn-primary[href], a[href*=hubcloud], a[href*=gamerxyt]")
            ?.attr("abs:href")
            ?.takeIf { it.isNotBlank() && it != url }
        val pageDoc = if (redirectUrl != null) {
            app.get(redirectUrl, referer = url).document
        } else {
            initialDoc
        }

        val emittedUrls = HashSet<String>()
        val anchors = pageDoc.select("a[href]")
        for (a in anchors) {
            val href = a.attr("abs:href").trim()
            if (href.isEmpty() || href == url || href == "#") continue
            val label = a.text().trim()
            val lowerHref = href.lowercase()
            val lowerLabel = label.lowercase()

            if (lowerHref.contains("pixeldrain.")) {
                if (emittedUrls.add(href)) {
                    PixelDrainExtractor().getSafeUrl(href, url, subtitleCallback, callback)
                }
                continue
            }

            val looksLikeDirectVideo = lowerHref.contains(".mkv") ||
                lowerHref.contains(".mp4") ||
                lowerHref.contains(".m3u8") ||
                lowerHref.contains("pixelserver") ||
                lowerHref.contains("fsl") ||
                lowerHref.contains("cdn") ||
                lowerHref.contains("r2.dev") ||
                lowerLabel.contains("fsl") ||
                lowerLabel.contains("10gbps") ||
                lowerLabel.contains("download file") ||
                lowerLabel.contains("direct") ||
                lowerLabel.contains("server")

            if (looksLikeDirectVideo && emittedUrls.add(href)) {
                val linkType = inferTypeFromUrl(href)
                val q = guessQualityFromUrlOrLabel("$label $href", Qualities.P1080.value)
                callback(
                    newExtractorLink(name, if (label.isNotBlank()) "HubCloud · $label" else name, href, linkType) {
                        this.referer = redirectUrl ?: url
                        this.quality = q
                    }
                )
            }
        }
    }
}

class GDFlixExtractor : ExtractorApi() {
    override val name = "GDFlix"
    override val mainUrl = "https://gdflix.dad"
    override val requiresReferer = false

    override suspend fun getUrl(
        url: String,
        referer: String?,
        subtitleCallback: (SubtitleFile) -> Unit,
        callback: (ExtractorLink) -> Unit
    ) {
        val doc = app.get(url, referer = referer).document
        val seen = HashSet<String>()
        for (a in doc.select("a[href]")) {
            val href = a.attr("abs:href").trim()
            if (href.isEmpty() || !seen.add(href)) continue
            val label = a.text().trim()
            val lowerHref = href.lowercase()
            val lowerLabel = label.lowercase()
            if (lowerHref.contains("pixeldrain.")) {
                PixelDrainExtractor().getSafeUrl(href, url, subtitleCallback, callback)
            } else if (lowerHref.contains(".mkv") ||
                lowerHref.contains(".mp4") ||
                lowerHref.contains(".m3u8") ||
                lowerLabel.contains("instant") ||
                lowerLabel.contains("cloud download") ||
                lowerLabel.contains("direct") ||
                lowerLabel.contains("fast")
            ) {
                callback(
                    newExtractorLink(name, if (label.isNotBlank()) "GDFlix · $label" else name, href, inferTypeFromUrl(href)) {
                        this.referer = url
                        this.quality = guessQualityFromUrlOrLabel("$label $href", Qualities.P1080.value)
                    }
                )
            }
        }
    }
}

class PackedJsVideoExtractor(
    override val name: String,
    override val mainUrl: String
) : ExtractorApi() {
    override val requiresReferer = true

    override suspend fun getUrl(
        url: String,
        referer: String?,
        subtitleCallback: (SubtitleFile) -> Unit,
        callback: (ExtractorLink) -> Unit
    ) {
        val resp = app.get(url, referer = referer)
        var text = resp.text
        val packedRegex = Regex("""eval\(function\(p,a,c,k,e,[rd]\).*?</script>""", setOf(RegexOption.DOT_MATCHES_ALL, RegexOption.IGNORE_CASE))
        for (m in packedRegex.findAll(text)) {
            val unpacked = JsUnpacker(m.value).unpack()
            if (!unpacked.isNullOrBlank()) {
                text += "\n$unpacked"
            }
        }
        // Fallback single-block unpack
        if (text == resp.text) {
            val unpacked = JsUnpacker(resp.text).unpack()
            if (!unpacked.isNullOrBlank()) {
                text += "\n$unpacked"
            }
        }

        // Extract subtitle tracks if listed
        val subRegex = Regex("""file\s*:\s*["'](https?://[^"']+\.(?:vtt|srt|ass)[^"']*)["']""", RegexOption.IGNORE_CASE)
        for (m in subRegex.findAll(text)) {
            val subUrl = m.groupValues[1]
            subtitleCallback(SubtitleFile("Subtitle", subUrl))
        }

        val mediaRegex = Regex("""(https?://[^\s"'<>\\]+\.(?:m3u8|mp4|mpd)(?:\?[^\s"'<>\\]*)?)""", RegexOption.IGNORE_CASE)
        val seen = HashSet<String>()
        for (m in mediaRegex.findAll(text)) {
            val mediaUrl = m.groupValues[1].replace("\\/", "/")
            if (!seen.add(mediaUrl)) continue
            if (mediaUrl.lowercase().contains("Master") || mediaUrl.lowercase().contains(".m3u8")) {
                M3u8Helper.generateM3u8(
                    source = name,
                    streamUrl = mediaUrl,
                    referer = url
                ).forEach(callback)
            } else {
                callback(
                    newExtractorLink(name, name, mediaUrl, inferTypeFromUrl(mediaUrl)) {
                        this.referer = url
                        this.quality = guessQualityFromUrlOrLabel(mediaUrl, Qualities.P1080.value)
                    }
                )
            }
        }
    }
}
