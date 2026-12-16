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
            val mergedHeaders = if (referer.isNotBlank() && headers.keys.none { it.equals("Referer", ignoreCase = true) }) {
                headers + ("Referer" to referer)
            } else {
                headers
            }
            return M3u8Helper().m3u8Generation(
                M3u8Stream(streamUrl, quality, mergedHeaders),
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

        internal fun parseMasterPlaylist(
            masterUrl: String,
            playlistText: String,
            baseQuality: Int?,
            headers: Map<String, String>,
            returnThis: Boolean
        ): List<M3u8Stream> {
            val result = mutableListOf<M3u8Stream>()
            if (playlistText.contains("#EXT-X-STREAM-INF")) {
                val hasSeparateAudioRenditions =
                    playlistText.contains("#EXT-X-MEDIA", ignoreCase = true) &&
                        (playlistText.contains("TYPE=AUDIO", ignoreCase = true) ||
                            playlistText.contains("AUDIO=\"", ignoreCase = true))

                val lines = playlistText.lines()
                var pendingQuality: Int? = null
                var maxQuality = baseQuality ?: 0

                for (rawLine in lines) {
                    val line = rawLine.trim()
                    if (line.startsWith("#EXT-X-STREAM-INF")) {
                        val resMatch = RESOLUTION_REGEX.find(line)
                        val height = resMatch?.groupValues?.getOrNull(2)?.toIntOrNull()
                        val bw = BANDWIDTH_REGEX.find(line)?.groupValues?.getOrNull(1)?.toLongOrNull()
                        pendingQuality = height ?: when {
                            bw == null -> null
                            bw >= 12_000_000 -> Qualities.P2160.value
                            bw >= 8_000_000 -> Qualities.P1440.value
                            bw >= 4_500_000 -> Qualities.P1080.value
                            bw >= 2_000_000 -> Qualities.P720.value
                            bw >= 900_000 -> Qualities.P480.value
                            else -> Qualities.P360.value
                        }
                        if (pendingQuality != null && pendingQuality > maxQuality) {
                            maxQuality = pendingQuality
                        }
                    } else if (line.isNotEmpty() && !line.startsWith("#")) {
                        if (!hasSeparateAudioRenditions) {
                            val resolved = try {
                                URI(masterUrl).resolve(line).toString()
                            } catch (_: Throwable) {
                                line
                            }
                            result.add(M3u8Stream(resolved, pendingQuality ?: baseQuality, headers))
                        }
                        pendingQuality = null
                    }
                }

                // Preserve master manifest when separate #EXT-X-MEDIA audio tracks exist so hls.js
                // keeps audio and language track selection intact (critical for 4K & dual-audio streams).
                if (hasSeparateAudioRenditions) {
                    val q = if (maxQuality > 0) maxQuality else baseQuality
                    return listOf(M3u8Stream(masterUrl, q, headers))
                }
            }

            if (result.isEmpty() && returnThis) {
                result.add(M3u8Stream(masterUrl, baseQuality, headers))
            }
            return result
        }
    }

    suspend fun m3u8Generation(
        m3u8: M3u8Stream,
        returnThis: Boolean = true
    ): List<M3u8Stream> {
        try {
            val resp = app.get(m3u8.streamUrl, headers = m3u8.headers)
            return parseMasterPlaylist(
                masterUrl = m3u8.streamUrl,
                playlistText = resp.text,
                baseQuality = m3u8.quality,
                headers = m3u8.headers,
                returnThis = returnThis
            )
        } catch (_: Throwable) {
            return if (returnThis) listOf(m3u8) else emptyList()
        }
    }
}
