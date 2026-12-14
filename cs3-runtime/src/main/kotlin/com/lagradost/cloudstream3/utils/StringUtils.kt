package com.lagradost.cloudstream3.utils

import java.net.URLDecoder
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

object StringUtils {
    @JvmStatic
    fun String.encodeUri(): String = URLEncoder.encode(this, StandardCharsets.UTF_8.name())

    @JvmStatic
    fun String.decodeUri(): String = URLDecoder.decode(this, StandardCharsets.UTF_8.name())

    @JvmStatic
    fun String.capitalizeFirst(): String = replaceFirstChar {
        if (it.isLowerCase()) it.titlecase() else it.toString()
    }

    @JvmStatic
    fun readableTime(seconds: Long): String {
        val h = seconds / 3600
        val m = (seconds % 3600) / 60
        val s = seconds % 60
        return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%02d:%02d".format(m, s)
    }

    @JvmStatic
    fun splitQuery(query: String?): Map<String, List<String>> {
        if (query.isNullOrBlank()) return emptyMap()
        val result = linkedMapOf<String, MutableList<String>>()
        for (pair in query.trimStart('?').split('&')) {
            if (pair.isBlank()) continue
            val idx = pair.indexOf('=')
            val key = URLDecoder.decode(if (idx > 0) pair.substring(0, idx) else pair, StandardCharsets.UTF_8.name())
            val value = if (idx > 0 && idx + 1 < pair.length) {
                URLDecoder.decode(pair.substring(idx + 1), StandardCharsets.UTF_8.name())
            } else ""
            result.computeIfAbsent(key) { mutableListOf() }.add(value)
        }
        return result
    }
}
