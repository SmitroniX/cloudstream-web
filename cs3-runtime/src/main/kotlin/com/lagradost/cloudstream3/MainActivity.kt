@file:JvmName("MainActivityKt")

package com.lagradost.cloudstream3

import android.app.Activity
import com.lagradost.nicehttp.DnsProvider
import com.lagradost.nicehttp.Requests
import com.lagradost.nicehttp.buildConfiguredOkHttpClient
import com.lagradost.nicehttp.defaultJacksonParser

const val USER_AGENT =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

var app: Requests = Requests(
    baseClient = buildConfiguredOkHttpClient(),
    defaultHeaders = mapOf("User-Agent" to USER_AGENT),
    responseParser = defaultJacksonParser
)

var insecureApp: Requests = Requests(
    baseClient = buildConfiguredOkHttpClient(allowInsecureSsl = true),
    defaultHeaders = mapOf("User-Agent" to USER_AGENT),
    responseParser = defaultJacksonParser
)

fun configureRuntimeNetwork(
    dns: String? = null,
    userAgent: String? = null,
    proxyUrl: String? = null,
    allowInsecureSsl: Boolean = false
) {
    val provider = DnsProvider.fromString(dns)
    val ua = userAgent?.takeIf { it.isNotBlank() } ?: USER_AGENT
    val headers = mapOf("User-Agent" to ua)
    app = Requests(
        baseClient = buildConfiguredOkHttpClient(
            dnsProvider = provider,
            proxyUrl = proxyUrl,
            allowInsecureSsl = allowInsecureSsl
        ),
        defaultHeaders = headers,
        responseParser = defaultJacksonParser
    )
    insecureApp = Requests(
        baseClient = buildConfiguredOkHttpClient(
            dnsProvider = provider,
            proxyUrl = proxyUrl,
            allowInsecureSsl = true
        ),
        defaultHeaders = headers,
        responseParser = defaultJacksonParser
    )
}

open class MainActivity : Activity() {
    companion object {
        const val USER_AGENT: String = com.lagradost.cloudstream3.USER_AGENT
    }
}
