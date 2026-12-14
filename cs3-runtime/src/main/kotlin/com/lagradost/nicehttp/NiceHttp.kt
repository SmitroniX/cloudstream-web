@file:JvmName("RequestsKt")

package com.lagradost.nicehttp

import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.FormBody
import okhttp3.Headers
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.ResponseBody
import org.jsoup.Jsoup
import org.jsoup.nodes.Document
import java.security.SecureRandom
import java.security.cert.X509Certificate
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager
import kotlin.reflect.KClass

interface ResponseParser {
    fun <T : Any> parse(text: String, kClass: KClass<T>): T
    fun <T : Any> parseSafe(text: String, kClass: KClass<T>): T?
    fun writeValueAsString(obj: Any): String
}

class JacksonParser(
    val mapper: ObjectMapper = jacksonObjectMapper()
        .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false)
        .configure(DeserializationFeature.ACCEPT_SINGLE_VALUE_AS_ARRAY, true)
) : ResponseParser {
    override fun <T : Any> parse(text: String, kClass: KClass<T>): T {
        return mapper.readValue(text, kClass.java)
    }

    override fun <T : Any> parseSafe(text: String, kClass: KClass<T>): T? {
        return try {
            mapper.readValue(text, kClass.java)
        } catch (_: Throwable) {
            null
        }
    }

    override fun writeValueAsString(obj: Any): String {
        return mapper.writeValueAsString(obj)
    }
}

data class NiceFile(
    val name: String,
    val fileName: String? = null,
    val content: ByteArray,
    val contentType: String? = null
)

class NiceResponse(
    val okhttpResponse: Response,
    val parser: ResponseParser? = defaultJacksonParser
) : AutoCloseable {
    val url: String = okhttpResponse.request.url.toString()
    val code: Int = okhttpResponse.code
    val isSuccessful: Boolean = okhttpResponse.isSuccessful
    val headers: Headers = okhttpResponse.headers
    val body: ResponseBody? get() = okhttpResponse.body

    private val cachedBytes: ByteArray by lazy {
        okhttpResponse.body?.use { it.bytes() } ?: ByteArray(0)
    }

    val text: String by lazy {
        String(cachedBytes, Charsets.UTF_8)
    }

    val document: Document by lazy {
        Jsoup.parse(text, url)
    }

    val size: Long by lazy {
        val len = headers["Content-Length"]?.toLongOrNull()
        len ?: cachedBytes.size.toLong()
    }

    val cookies: Map<String, String> by lazy {
        val map = linkedMapOf<String, String>()
        for (raw in headers.values("Set-Cookie")) {
            val first = raw.substringBefore(';').trim()
            val eq = first.indexOf('=')
            if (eq > 0) {
                map[first.substring(0, eq).trim()] = first.substring(eq + 1).trim()
            }
        }
        map
    }

    fun bodyAsBytes(): ByteArray = cachedBytes

    inline fun <reified T : Any> parsed(): T = parsed(T::class)

    inline fun <reified T : Any> parsedSafe(): T? = parsedSafe(T::class)

    fun <T : Any> parsed(kClass: KClass<T>): T {
        val p = parser ?: defaultJacksonParser
        return p.parse(text, kClass)
    }

    fun <T : Any> parsedSafe(kClass: KClass<T>): T? {
        val p = parser ?: defaultJacksonParser
        return p.parseSafe(text, kClass)
    }

    fun <T : Any> parsed(clazz: Class<T>): T = parsed(clazz.kotlin)

    fun <T : Any> parsedSafe(clazz: Class<T>): T? = parsedSafe(clazz.kotlin)

    override fun close() {
        okhttpResponse.close()
    }
}

private class InMemoryCookieJar : CookieJar {
    private val store = ConcurrentHashMap<String, MutableList<Cookie>>()

    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        val list = store.computeIfAbsent(url.host) { mutableListOf() }
        synchronized(list) {
            for (c in cookies) {
                list.removeAll { it.name == c.name && it.path == c.path }
                if (c.expiresAt > System.currentTimeMillis()) {
                    list.add(c)
                }
            }
        }
    }

    override fun loadForRequest(url: HttpUrl): List<Cookie> {
        val now = System.currentTimeMillis()
        val list = store[url.host] ?: return emptyList()
        synchronized(list) {
            list.removeAll { it.expiresAt <= now }
            return list.filter { it.matches(url) }
        }
    }
}

val defaultJacksonParser: ResponseParser = JacksonParser()

const val DEFAULT_USER_AGENT =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

private fun createUnsafeSslClient(base: OkHttpClient): OkHttpClient {
    return try {
        val trustAll = arrayOf<TrustManager>(object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {}
            override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {}
            override fun getAcceptedIssuers(): Array<X509Certificate> = arrayOf()
        })
        val sslContext = SSLContext.getInstance("TLS")
        sslContext.init(null, trustAll, SecureRandom())
        base.newBuilder()
            .sslSocketFactory(sslContext.socketFactory, trustAll[0] as X509TrustManager)
            .hostnameVerifier { _, _ -> true }
            .build()
    } catch (_: Throwable) {
        base
    }
}

open class Requests @JvmOverloads constructor(
    var baseClient: OkHttpClient = OkHttpClient.Builder()
        .cookieJar(InMemoryCookieJar())
        .followRedirects(true)
        .followSslRedirects(true)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .build(),
    var defaultHeaders: Map<String, String> = mapOf("User-Agent" to DEFAULT_USER_AGENT),
    var defaultCacheTime: Int = 0,
    var defaultCacheTimeUnit: TimeUnit = TimeUnit.MINUTES,
    var defaultTimeOut: Long = 15L,
    var responseParser: ResponseParser? = defaultJacksonParser
) {
    private val unsafeClient: OkHttpClient by lazy { createUnsafeSslClient(baseClient) }

    @JvmOverloads
    suspend fun get(
        url: String,
        headers: Map<String, String> = emptyMap(),
        referer: String? = null,
        params: Map<String, String> = emptyMap(),
        cookies: Map<String, String> = emptyMap(),
        allowRedirects: Boolean = true,
        cacheTime: Int = defaultCacheTime,
        cacheUnit: TimeUnit = defaultCacheTimeUnit,
        timeout: Long = defaultTimeOut,
        interceptor: Interceptor? = null,
        verify: Boolean = true
    ): NiceResponse = custom(
        method = "GET",
        url = url,
        headers = headers,
        referer = referer,
        params = params,
        cookies = cookies,
        allowRedirects = allowRedirects,
        cacheTime = cacheTime,
        cacheUnit = cacheUnit,
        timeout = timeout,
        interceptor = interceptor,
        verify = verify
    )

    @JvmOverloads
    suspend fun post(
        url: String,
        headers: Map<String, String> = emptyMap(),
        referer: String? = null,
        params: Map<String, String> = emptyMap(),
        cookies: Map<String, String> = emptyMap(),
        data: Map<String, String> = emptyMap(),
        files: List<NiceFile> = emptyList(),
        json: Any? = null,
        requestBody: RequestBody? = null,
        allowRedirects: Boolean = true,
        cacheTime: Int = defaultCacheTime,
        cacheUnit: TimeUnit = defaultCacheTimeUnit,
        timeout: Long = defaultTimeOut,
        interceptor: Interceptor? = null,
        verify: Boolean = true
    ): NiceResponse = custom(
        method = "POST",
        url = url,
        headers = headers,
        referer = referer,
        params = params,
        cookies = cookies,
        data = data,
        files = files,
        json = json,
        requestBody = requestBody,
        allowRedirects = allowRedirects,
        cacheTime = cacheTime,
        cacheUnit = cacheUnit,
        timeout = timeout,
        interceptor = interceptor,
        verify = verify
    )

    @JvmOverloads
    suspend fun put(
        url: String,
        headers: Map<String, String> = emptyMap(),
        referer: String? = null,
        params: Map<String, String> = emptyMap(),
        cookies: Map<String, String> = emptyMap(),
        data: Map<String, String> = emptyMap(),
        files: List<NiceFile> = emptyList(),
        json: Any? = null,
        requestBody: RequestBody? = null,
        allowRedirects: Boolean = true,
        cacheTime: Int = defaultCacheTime,
        cacheUnit: TimeUnit = defaultCacheTimeUnit,
        timeout: Long = defaultTimeOut,
        interceptor: Interceptor? = null,
        verify: Boolean = true
    ): NiceResponse = custom(
        method = "PUT",
        url = url,
        headers = headers,
        referer = referer,
        params = params,
        cookies = cookies,
        data = data,
        files = files,
        json = json,
        requestBody = requestBody,
        allowRedirects = allowRedirects,
        cacheTime = cacheTime,
        cacheUnit = cacheUnit,
        timeout = timeout,
        interceptor = interceptor,
        verify = verify
    )

    @JvmOverloads
    suspend fun delete(
        url: String,
        headers: Map<String, String> = emptyMap(),
        referer: String? = null,
        params: Map<String, String> = emptyMap(),
        cookies: Map<String, String> = emptyMap(),
        data: Map<String, String> = emptyMap(),
        json: Any? = null,
        requestBody: RequestBody? = null,
        allowRedirects: Boolean = true,
        cacheTime: Int = defaultCacheTime,
        cacheUnit: TimeUnit = defaultCacheTimeUnit,
        timeout: Long = defaultTimeOut,
        interceptor: Interceptor? = null,
        verify: Boolean = true
    ): NiceResponse = custom(
        method = "DELETE",
        url = url,
        headers = headers,
        referer = referer,
        params = params,
        cookies = cookies,
        data = data,
        json = json,
        requestBody = requestBody,
        allowRedirects = allowRedirects,
        cacheTime = cacheTime,
        cacheUnit = cacheUnit,
        timeout = timeout,
        interceptor = interceptor,
        verify = verify
    )

    @JvmOverloads
    suspend fun head(
        url: String,
        headers: Map<String, String> = emptyMap(),
        referer: String? = null,
        params: Map<String, String> = emptyMap(),
        cookies: Map<String, String> = emptyMap(),
        allowRedirects: Boolean = true,
        cacheTime: Int = defaultCacheTime,
        cacheUnit: TimeUnit = defaultCacheTimeUnit,
        timeout: Long = defaultTimeOut,
        interceptor: Interceptor? = null,
        verify: Boolean = true
    ): NiceResponse = custom(
        method = "HEAD",
        url = url,
        headers = headers,
        referer = referer,
        params = params,
        cookies = cookies,
        allowRedirects = allowRedirects,
        cacheTime = cacheTime,
        cacheUnit = cacheUnit,
        timeout = timeout,
        interceptor = interceptor,
        verify = verify
    )

    @JvmOverloads
    suspend fun patch(
        url: String,
        headers: Map<String, String> = emptyMap(),
        referer: String? = null,
        params: Map<String, String> = emptyMap(),
        cookies: Map<String, String> = emptyMap(),
        data: Map<String, String> = emptyMap(),
        json: Any? = null,
        requestBody: RequestBody? = null,
        allowRedirects: Boolean = true,
        cacheTime: Int = defaultCacheTime,
        cacheUnit: TimeUnit = defaultCacheTimeUnit,
        timeout: Long = defaultTimeOut,
        interceptor: Interceptor? = null,
        verify: Boolean = true
    ): NiceResponse = custom(
        method = "PATCH",
        url = url,
        headers = headers,
        referer = referer,
        params = params,
        cookies = cookies,
        data = data,
        json = json,
        requestBody = requestBody,
        allowRedirects = allowRedirects,
        cacheTime = cacheTime,
        cacheUnit = cacheUnit,
        timeout = timeout,
        interceptor = interceptor,
        verify = verify
    )

    @JvmOverloads
    suspend fun custom(
        method: String,
        url: String,
        headers: Map<String, String> = emptyMap(),
        referer: String? = null,
        params: Map<String, String> = emptyMap(),
        cookies: Map<String, String> = emptyMap(),
        data: Map<String, String> = emptyMap(),
        files: List<NiceFile> = emptyList(),
        json: Any? = null,
        requestBody: RequestBody? = null,
        allowRedirects: Boolean = true,
        cacheTime: Int = defaultCacheTime,
        cacheUnit: TimeUnit = defaultCacheTimeUnit,
        timeout: Long = defaultTimeOut,
        interceptor: Interceptor? = null,
        verify: Boolean = true
    ): NiceResponse = withContext(Dispatchers.IO) {
        val parsedUrl = url.toHttpUrlOrNull()
            ?: throw IllegalArgumentException("Invalid URL: $url")

        val finalUrl = if (params.isEmpty()) {
            parsedUrl
        } else {
            parsedUrl.newBuilder().apply {
                for ((k, v) in params) {
                    addQueryParameter(k, v)
                }
            }.build()
        }

        val body: RequestBody? = when {
            requestBody != null -> requestBody
            files.isNotEmpty() -> {
                MultipartBody.Builder().setType(MultipartBody.FORM).apply {
                    for ((k, v) in data) {
                        addFormDataPart(k, v)
                    }
                    for (f in files) {
                        val mt = (f.contentType ?: "application/octet-stream").toMediaTypeOrNull()
                        addFormDataPart(f.name, f.fileName, f.content.toRequestBody(mt))
                    }
                }.build()
            }
            json != null -> {
                val jsonStr = when (json) {
                    is String -> json
                    else -> (responseParser ?: defaultJacksonParser).writeValueAsString(json)
                }
                jsonStr.toRequestBody("application/json; charset=utf-8".toMediaTypeOrNull())
            }
            data.isNotEmpty() -> {
                FormBody.Builder().apply {
                    for ((k, v) in data) {
                        add(k, v)
                    }
                }.build()
            }
            method in setOf("POST", "PUT", "PATCH") -> ByteArray(0).toRequestBody(null)
            else -> null
        }

        val reqBuilder = Request.Builder().url(finalUrl).method(method, body)

        val mergedHeaders = linkedMapOf<String, String>()
        mergedHeaders.putAll(defaultHeaders)
        mergedHeaders.putAll(headers)
        if (!referer.isNullOrBlank()) {
            mergedHeaders["Referer"] = referer
        }
        if (cookies.isNotEmpty()) {
            val cookieStr = cookies.entries.joinToString("; ") { "${it.key}=${it.value}" }
            val existing = mergedHeaders["Cookie"]
            mergedHeaders["Cookie"] = if (existing.isNullOrBlank()) cookieStr else "$existing; $cookieStr"
        }
        for ((k, v) in mergedHeaders) {
            reqBuilder.header(k, v)
        }

        val rootClient = if (verify) baseClient else unsafeClient
        val client = rootClient.newBuilder()
            .followRedirects(allowRedirects)
            .followSslRedirects(allowRedirects)
            .connectTimeout(timeout, TimeUnit.SECONDS)
            .readTimeout(timeout.coerceAtLeast(30L), TimeUnit.SECONDS)
            .apply {
                if (interceptor != null) addInterceptor(interceptor)
            }
            .build()

        val response = client.newCall(reqBuilder.build()).execute()
        // Materialize response text/bytes before closing or letting caller read
        NiceResponse(response, responseParser).also {
            it.bodyAsBytes()
        }
    }
}

open class NiceHttp : Requests()
