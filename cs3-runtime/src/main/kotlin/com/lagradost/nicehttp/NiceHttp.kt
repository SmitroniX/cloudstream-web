@file:JvmName("RequestsKt")

package com.lagradost.nicehttp

import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Authenticator
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.Credentials
import okhttp3.Dns
import okhttp3.FormBody
import okhttp3.Headers
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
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
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.URI
import java.nio.ByteBuffer
import java.nio.charset.StandardCharsets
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

enum class DnsProvider(val id: String, val dohUrl: String?) {
    SYSTEM("system", null),
    CLOUDFLARE("cloudflare", "https://cloudflare-dns.com/dns-query"),
    GOOGLE("google", "https://dns.google/dns-query"),
    ADGUARD("adguard", "https://dns.adguard-dns.com/dns-query"),
    QUAD9("quad9", "https://dns.quad9.net/dns-query");

    fun toOkHttpDns(): Dns {
        val endpoint = dohUrl ?: return Dns.SYSTEM
        return DohDns(endpoint)
    }

    companion object {
        @JvmStatic
        fun fromString(value: String?): DnsProvider {
            val norm = value?.trim()?.lowercase() ?: return SYSTEM
            return entries.firstOrNull { it.id == norm } ?: SYSTEM
        }
    }
}

private class DohDns(private val dohUrl: String) : Dns {
    private val bootstrapClient = OkHttpClient.Builder()
        .dns(Dns.SYSTEM)
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(5, TimeUnit.SECONDS)
        .build()

    private val dnsMessageMediaType = "application/dns-message".toMediaType()
    private val cache = ConcurrentHashMap<String, Pair<Long, List<InetAddress>>>()

    override fun lookup(hostname: String): List<InetAddress> {
        val cached = cache[hostname]
        val now = System.currentTimeMillis()
        if (cached != null && now < cached.first && cached.second.isNotEmpty()) {
            return cached.second
        }

        val resolved = try {
            val a = queryRecord(hostname, 1) // A
            val aaaa = if (a.isEmpty()) queryRecord(hostname, 28) else emptyList() // AAAA
            (a + aaaa).distinct()
        } catch (_: Throwable) {
            emptyList()
        }

        if (resolved.isNotEmpty()) {
            cache[hostname] = (now + 60_000L) to resolved
            return resolved
        }
        return Dns.SYSTEM.lookup(hostname)
    }

    private fun queryRecord(hostname: String, qtype: Int): List<InetAddress> {
        val packet = buildDnsQuery(hostname, qtype)
        val req = Request.Builder()
            .url(dohUrl)
            .header("Accept", "application/dns-message")
            .post(packet.toRequestBody(dnsMessageMediaType))
            .build()
        bootstrapClient.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) return emptyList()
            val bytes = resp.body?.bytes() ?: return emptyList()
            return parseDnsResponse(bytes)
        }
    }

    private fun buildDnsQuery(hostname: String, qtype: Int): ByteArray {
        val baos = ByteArrayOutputStream()
        val dos = DataOutputStream(baos)
        dos.writeShort(0x1234) // ID
        dos.writeShort(0x0100) // Standard query, recursion desired
        dos.writeShort(1) // QDCOUNT
        dos.writeShort(0) // ANCOUNT
        dos.writeShort(0) // NSCOUNT
        dos.writeShort(0) // ARCOUNT
        for (label in hostname.trimEnd('.').split('.')) {
            val lb = label.toByteArray(StandardCharsets.UTF_8)
            dos.writeByte(lb.size)
            dos.write(lb)
        }
        dos.writeByte(0)
        dos.writeShort(qtype)
        dos.writeShort(1) // IN
        dos.flush()
        return baos.toByteArray()
    }

    private fun parseDnsResponse(bytes: ByteArray): List<InetAddress> {
        if (bytes.size < 12) return emptyList()
        val buf = ByteBuffer.wrap(bytes)
        buf.getShort() // ID
        buf.getShort() // flags
        val qdCount = buf.getShort().toInt() and 0xFFFF
        val anCount = buf.getShort().toInt() and 0xFFFF
        buf.getShort() // NSCOUNT
        buf.getShort() // ARCOUNT

        repeat(qdCount) {
            skipDnsName(buf)
            if (buf.remaining() < 4) return emptyList()
            buf.getShort()
            buf.getShort()
        }

        val out = mutableListOf<InetAddress>()
        repeat(anCount) {
            if (!buf.hasRemaining()) return out
            skipDnsName(buf)
            if (buf.remaining() < 10) return out
            val type = buf.getShort().toInt() and 0xFFFF
            buf.getShort() // class
            buf.getInt() // ttl
            val rdLength = buf.getShort().toInt() and 0xFFFF
            if (buf.remaining() < rdLength) return out
            val rdata = ByteArray(rdLength)
            buf.get(rdata)
            if ((type == 1 && rdLength == 4) || (type == 28 && rdLength == 16)) {
                out.add(InetAddress.getByAddress(rdata))
            }
        }
        return out
    }

    private fun skipDnsName(buf: ByteBuffer) {
        while (buf.hasRemaining()) {
            val len = buf.get().toInt() and 0xFF
            if (len == 0) break
            if ((len and 0xC0) == 0xC0) {
                if (buf.hasRemaining()) buf.get()
                break
            }
            val skip = minOf(len, buf.remaining())
            buf.position(buf.position() + skip)
        }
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

fun createUnsafeSslClient(base: OkHttpClient): OkHttpClient {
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

fun buildConfiguredOkHttpClient(
    dnsProvider: DnsProvider = DnsProvider.SYSTEM,
    proxyUrl: String? = null,
    allowInsecureSsl: Boolean = false
): OkHttpClient {
    val builder = OkHttpClient.Builder()
        .cookieJar(InMemoryCookieJar())
        .followRedirects(true)
        .followSslRedirects(true)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .dns(dnsProvider.toOkHttpDns())

    val trimmedProxy = proxyUrl?.trim()
    if (!trimmedProxy.isNullOrEmpty()) {
        try {
            val normalized = if ("://" in trimmedProxy) trimmedProxy else "http://$trimmedProxy"
            val uri = URI(normalized)
            val host = uri.host
            val port = if (uri.port > 0) uri.port else if (uri.scheme?.startsWith("socks") == true) 1080 else 8080
            if (!host.isNullOrBlank()) {
                val proxyType = if (uri.scheme?.startsWith("socks", ignoreCase = true) == true) {
                    Proxy.Type.SOCKS
                } else {
                    Proxy.Type.HTTP
                }
                builder.proxy(Proxy(proxyType, InetSocketAddress(host, port)))
                val userInfo = uri.userInfo
                if (!userInfo.isNullOrBlank() && ':' in userInfo) {
                    val user = userInfo.substringBefore(':')
                    val pass = userInfo.substringAfter(':')
                    val cred = Credentials.basic(user, pass)
                    builder.proxyAuthenticator(Authenticator { _, response ->
                        response.request.newBuilder()
                            .header("Proxy-Authorization", cred)
                            .build()
                    })
                }
            }
        } catch (t: Throwable) {
            System.err.println("[NiceHttp] Invalid proxy URL '$trimmedProxy': ${t.message}")
        }
    }

    val client = builder.build()
    return if (allowInsecureSsl) createUnsafeSslClient(client) else client
}

open class Requests @JvmOverloads constructor(
    var baseClient: OkHttpClient = buildConfiguredOkHttpClient(),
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
        verify: Boolean = true,
        responseParser: ResponseParser? = null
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
        verify = verify,
        responseParser = responseParser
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
        verify: Boolean = true,
        responseParser: ResponseParser? = null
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
        verify = verify,
        responseParser = responseParser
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
        verify: Boolean = true,
        responseParser: ResponseParser? = null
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
        verify = verify,
        responseParser = responseParser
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
        verify: Boolean = true,
        responseParser: ResponseParser? = null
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
        verify = verify,
        responseParser = responseParser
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
        verify: Boolean = true,
        responseParser: ResponseParser? = null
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
        verify = verify,
        responseParser = responseParser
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
        verify: Boolean = true,
        responseParser: ResponseParser? = null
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
        verify = verify,
        responseParser = responseParser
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
        verify: Boolean = true,
        responseParser: ResponseParser? = null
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

        val activeParser = responseParser ?: this@Requests.responseParser ?: defaultJacksonParser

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
                    else -> activeParser.writeValueAsString(json)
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
        NiceResponse(response, activeParser).also {
            it.bodyAsBytes()
        }
    }
}

open class NiceHttp : Requests()
