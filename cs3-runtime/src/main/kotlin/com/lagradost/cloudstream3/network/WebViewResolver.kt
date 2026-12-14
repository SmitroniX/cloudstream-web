package com.lagradost.cloudstream3.network

import com.lagradost.cloudstream3.USER_AGENT
import com.lagradost.cloudstream3.app
import okhttp3.Headers.Companion.toHeaders
import okhttp3.Interceptor
import okhttp3.Request
import okhttp3.Response

class WebViewResolver @JvmOverloads constructor(
    val interceptUrl: Regex,
    val additionalUrls: List<Regex> = emptyList(),
    val userAgent: String? = USER_AGENT,
    val useOkhttp: Boolean = true,
    val script: String? = null,
    val scriptCallback: ((String) -> Unit)? = null,
    val timeout: Long = 30_000L
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val original = chain.request()
        val req = if (!userAgent.isNullOrBlank() && original.header("User-Agent") == null) {
            original.newBuilder().header("User-Agent", userAgent).build()
        } else {
            original
        }
        return chain.proceed(req)
    }

    suspend fun resolveUsingWebView(
        url: String,
        referer: String? = null,
        headers: Map<String, String> = emptyMap(),
        method: String = "GET",
        requestCallBack: (Request) -> Boolean = { true }
    ): Pair<Request?, List<Request>> {
        val reqHeaders = headers.toMutableMap()
        if (!userAgent.isNullOrBlank() && !reqHeaders.containsKey("User-Agent")) {
            reqHeaders["User-Agent"] = userAgent
        }
        if (!referer.isNullOrBlank() && !reqHeaders.containsKey("Referer")) {
            reqHeaders["Referer"] = referer
        }

        val initialReq = Request.Builder()
            .url(url)
            .headers(reqHeaders.toHeaders())
            .build()

        if (interceptUrl.containsMatchIn(url) && requestCallBack(initialReq)) {
            return initialReq to emptyList()
        }

        return try {
            val resp = app.custom(method = method, url = url, headers = reqHeaders, referer = referer)
            val body = resp.text
            val extraRequests = mutableListOf<Request>()
            val urlRegex = Regex("""https?://[^\s"'<>\\]+""")
            var primary: Request? = null
            for (match in urlRegex.findAll(body)) {
                val candidate = match.value
                val matchesAdditional = additionalUrls.any { it.containsMatchIn(candidate) }
                if (interceptUrl.containsMatchIn(candidate)) {
                    val req = Request.Builder().url(candidate).headers(reqHeaders.toHeaders()).build()
                    if (requestCallBack(req)) {
                        if (primary == null) primary = req else extraRequests.add(req)
                    }
                } else if (matchesAdditional) {
                    val req = Request.Builder().url(candidate).headers(reqHeaders.toHeaders()).build()
                    if (requestCallBack(req)) extraRequests.add(req)
                }
            }
            primary to extraRequests
        } catch (_: Throwable) {
            null to emptyList()
        }
    }
}
