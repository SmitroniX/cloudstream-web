package com.lagradost.cloudstream3.utils

import com.lagradost.cloudstream3.app
import java.net.URI

class M3u8Helper {
    data class M3u8Stream(
        val streamUrl: String,
        val quality: Int? = null,
        val headers: Map<String, String> = emptyMap()
    )

    companion object {
        private val RESOLUTION_REGEX = Regex("RESOLUTION=(\\d+)x(\\d+)")
        private val BANDWIDTH_REGEX = Regex("BANDWIDTH=(\\d+)")

        @JvmStatic
        @JvmOverloads
        suspend fun generateM3u8(
            source: String,
            streamUrl: String,
            referer: String,
            quality: Int? = null,
            headers: Map<String, String> = emptyMap(),
            name: String = source
        ): List<ExtractorLink> {
            return M3u8Helper().m3u8Generation(
                M3u8Stream(streamUrl, quality, headers),
                true
            ).map { s ->
                val q = s.quality ?: quality ?: Qualities.Unknown.value
                val label = if (q != Qualities.Unknown.value) "$name ${Qualities.getStringByQuality(q)}" else name
                ExtractorLink(
                    source = source,
                    name = label,
                    url = s.streamUrl,
                    referer = referer,
                    quality = q,
                    type = ExtractorLinkType.M3U8,
                    headers = headers + s.headers
                )
            }
        }
    }

    suspend fun m3u8Generation(
        m3u8: M3u8Stream,
        returnThis: Boolean = true
    ): List<M3u8Stream> {
        val result = mutableListOf<M3u8Stream>()
        try {
            val resp = app.get(m3u8.streamUrl, headers = m3u8.headers)
            val text = resp.text
            if (text.contains("#EXT-X-STREAM-INF")) {
                val lines = text.lines()
                var pendingQuality: Int? = null
                for (rawLine in lines) {
                    val line = rawLine.trim()
                    if (line.startsWith("#EXT-X-STREAM-INF")) {
                        val resMatch = RESOLUTION_REGEX.find(line)
                        val height = resMatch?.groupValues?.getOrNull(2)?.toIntOrNull()
                        val bw = BANDWIDTH_REGEX.find(line)?.groupValues?.getOrNull(1)?.toLongOrNull()
                        pendingQuality = height ?: when {
                            bw == null -> null
                            bw >= 5_000_000 -> Qualities.P1080.value
                            bw >= 2_500_000 -> Qualities.P720.value
                            bw >= 1_000_000 -> Qualities.P480.value
                            else -> Qualities.P360.value
                        }
                    } else if (line.isNotEmpty() && !line.startsWith("#")) {
                        val resolved = resolveUrl(m3u8.streamUrl, line)
                        result.add(M3u8Stream(resolved, pendingQuality ?: m3u8.quality, m3u8.headers))
                        pendingQuality = null
                    }
                }
            }
        } catch (_: Throwable) {
        }
        if (result.isEmpty() && returnThis) {
            result.add(m3u8)
        }
        return result
    }

    private fun resolveUrl(base: String, ref: String): String {
        return try {
            URI(base).resolve(ref).toString()
        } catch (_: Throwable) {
            ref
        }
    }
}
