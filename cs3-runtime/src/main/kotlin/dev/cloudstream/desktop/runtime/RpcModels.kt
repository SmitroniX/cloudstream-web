package dev.cloudstream.desktop.runtime

import com.lagradost.cloudstream3.*
import com.lagradost.cloudstream3.utils.ExtractorLink
import com.lagradost.cloudstream3.utils.ExtractorLinkType
import com.lagradost.cloudstream3.utils.SubtitleFile

data class ProviderInfoDto(
    val name: String,
    val mainUrl: String,
    val lang: String,
    val hasMainPage: Boolean,
    val hasQuickSearch: Boolean,
    val supportedTypes: List<String>,
    val sourcePlugin: String
)

data class LoadPluginResultDto(
    val pluginName: String,
    val providers: List<ProviderInfoDto>,
    val extractors: List<String>
)

data class SearchItemDto(
    val name: String,
    val url: String,
    val apiName: String,
    val tvType: String?,
    val posterUrl: String?,
    val posterHeaders: Map<String, String>?,
    val year: Int?,
    val quality: String?,
    val rating: Double?,
    val dubStatus: String?
)

data class HomePageSectionDto(
    val name: String,
    val items: List<SearchItemDto>,
    val isHorizontal: Boolean
)

data class HomePageResponseDto(
    val sections: List<HomePageSectionDto>,
    val hasNext: Boolean
)

data class EpisodeDto(
    val name: String,
    val season: Int?,
    val episode: Int?,
    val data: String,
    val posterUrl: String?,
    val description: String?,
    val rating: Double?,
    val runtimeMinutes: Int?,
    val airDate: String?
)

data class MediaDetailsDto(
    val name: String,
    val url: String,
    val apiName: String,
    val tvType: String?,
    val posterUrl: String?,
    val backgroundPosterUrl: String?,
    val plot: String?,
    val year: Int?,
    val rating: Double?,
    val durationMinutes: Int?,
    val tags: List<String>,
    val actors: List<String>,
    val recommendations: List<SearchItemDto>,
    val episodes: List<EpisodeDto>,
    val movieData: String?,
    val trailerUrl: String?
)

data class StreamLinkDto(
    val source: String,
    val name: String,
    val url: String,
    val referer: String?,
    val quality: Int?,
    val linkType: String,
    val headers: Map<String, String>,
    val isDrm: Boolean
)

data class SubtitleTrackDto(
    val lang: String,
    val url: String,
    val headers: Map<String, String>
)

data class LoadLinksResultDto(
    val links: List<StreamLinkDto>,
    val subtitles: List<SubtitleTrackDto>
)

fun MainAPI.toProviderInfo(pluginId: String): ProviderInfoDto {
    return ProviderInfoDto(
        name = name,
        mainUrl = mainUrl,
        lang = lang,
        hasMainPage = hasMainPage || mainPage.isNotEmpty(),
        hasQuickSearch = hasQuickSearch,
        supportedTypes = supportedTypes.map { it.name },
        sourcePlugin = sourcePlugin ?: pluginId
    )
}

private fun normalizeRating(score: Score?, intRating: Int?): Double? {
    if (score != null) return score.toDouble()
    val r = intRating ?: return null
    return when {
        r > 100 -> r / 1000.0
        r > 10 -> r / 10.0
        else -> r.toDouble()
    }
}

fun SearchResponse.toSearchItem(fallbackApiName: String): SearchItemDto {
    val yearVal = when (this) {
        is MovieSearchResponse -> year
        is TvSeriesSearchResponse -> year
        is AnimeSearchResponse -> year
        else -> null
    }
    val dubVal = when (this) {
        is AnimeSearchResponse -> dubStatus?.joinToString(", ") { it.name }
        else -> null
    }
    return SearchItemDto(
        name = name,
        url = url,
        apiName = apiName.ifBlank { fallbackApiName },
        tvType = type?.name,
        posterUrl = posterUrl,
        posterHeaders = posterHeaders,
        year = yearVal,
        quality = quality?.name,
        rating = score?.toDouble(),
        dubStatus = dubVal
    )
}

fun Episode.toEpisodeDto(nameSuffix: String? = null): EpisodeDto {
    val baseName = name?.takeIf { it.isNotBlank() }
        ?: if (episode != null) "Episode $episode" else "Episode"
    val fullName = if (nameSuffix.isNullOrBlank()) baseName else "$baseName $nameSuffix"
    val airDateStr = date?.let { millis ->
        try {
            java.time.Instant.ofEpochMilli(millis).toString().substring(0, 10)
        } catch (_: Throwable) {
            null
        }
    }
    return EpisodeDto(
        name = fullName,
        season = season,
        episode = episode,
        data = data,
        posterUrl = posterUrl,
        description = description,
        rating = normalizeRating(score, rating),
        runtimeMinutes = runTime,
        airDate = airDateStr
    )
}

fun LoadResponse.toMediaDetails(fallbackApiName: String): MediaDetailsDto {
    val episodesList = when (this) {
        is TvSeriesLoadResponse -> episodes.map { it.toEpisodeDto() }
        is AnimeLoadResponse -> {
            val multiple = episodes.size > 1
            episodes.entries.flatMap { (status, list) ->
                val suffix = if (multiple && status != DubStatus.None) "(${status.name})" else null
                list.map { it.toEpisodeDto(suffix) }
            }
        }
        else -> emptyList()
    }
    val movieDataVal = when (this) {
        is MovieLoadResponse -> dataUrl
        is LiveStreamLoadResponse -> dataUrl
        is TorrentLoadResponse -> magnet ?: torrent
        else -> null
    }
    return MediaDetailsDto(
        name = name,
        url = url,
        apiName = apiName.ifBlank { fallbackApiName },
        tvType = type.name,
        posterUrl = posterUrl,
        backgroundPosterUrl = backgroundPosterUrl ?: posterUrl,
        plot = plot,
        year = year,
        rating = normalizeRating(score, rating),
        durationMinutes = duration,
        tags = tags ?: emptyList(),
        actors = actors?.map { it.actor.name } ?: emptyList(),
        recommendations = recommendations?.map { it.toSearchItem(fallbackApiName) } ?: emptyList(),
        episodes = episodesList,
        movieData = movieDataVal,
        trailerUrl = trailers.firstOrNull()?.extractorUrl
    )
}

fun ExtractorLink.toStreamLinkDto(): StreamLinkDto {
    val mappedType = when {
        type == ExtractorLinkType.M3U8 || isM3u8 -> "M3u8"
        type == ExtractorLinkType.DASH || isDash -> "Dash"
        type == ExtractorLinkType.TORRENT -> "Torrent"
        type == ExtractorLinkType.MAGNET -> "Magnet"
        else -> "Video"
    }
    return StreamLinkDto(
        source = source,
        name = name,
        url = url,
        referer = referer.takeIf { it.isNotBlank() },
        quality = quality,
        linkType = mappedType,
        headers = headers,
        isDrm = false
    )
}

fun SubtitleFile.toSubtitleTrackDto(): SubtitleTrackDto {
    return SubtitleTrackDto(
        lang = lang,
        url = url,
        headers = headers ?: emptyMap()
    )
}
