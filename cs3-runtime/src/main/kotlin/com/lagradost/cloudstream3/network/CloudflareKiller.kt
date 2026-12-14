package com.lagradost.cloudstream3.network

import okhttp3.Interceptor
import okhttp3.Response
import java.util.concurrent.ConcurrentHashMap

class CloudflareKiller : Interceptor {
    val savedCookies: MutableMap<String, Map<String, String>> = ConcurrentHashMap()

    override fun intercept(chain: Interceptor.Chain): Response {
        val req = chain.request()
        val host = req.url.host
        val cookies = savedCookies[host]
        val finalReq = if (!cookies.isNullOrEmpty() && req.header("Cookie") == null) {
            val cookieStr = cookies.entries.joinToString("; ") { "${it.key}=${it.value}" }
            req.newBuilder().header("Cookie", cookieStr).build()
        } else {
            req
        }
        return chain.proceed(finalReq)
    }

    companion object {
        @JvmStatic
        fun parseCookieMap(cookie: String?): Map<String, String> {
            if (cookie.isNullOrBlank()) return emptyMap()
            return cookie.split(";").mapNotNull { part ->
                val idx = part.indexOf('=')
                if (idx <= 0) null
                else part.substring(0, idx).trim() to part.substring(idx + 1).trim()
            }.toMap()
        }
    }
}
