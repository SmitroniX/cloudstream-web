package dev.cloudstream.desktop.runtime

import android.content.Context
import android.net.Uri
import android.text.Html
import android.util.Base64
import android.util.Log
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import com.lagradost.cloudstream3.app
import com.lagradost.cloudstream3.utils.JsUnpacker
import com.lagradost.cloudstream3.utils.M3u8Helper
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.PrintStream
import java.net.InetSocketAddress
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Path
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import javax.tools.ToolProvider
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class RuntimeTests {
    private val mapper = jacksonObjectMapper()

    private fun buildTestCs3Fixture(targetCs3: Path) {
        val workDir = Files.createTempDirectory("cs3-fixture-src")
        val srcDir = workDir.resolve("src")
        val outDir = workDir.resolve("out")
        Files.createDirectories(srcDir.resolve("com/test"))
        Files.createDirectories(outDir)

        val pluginSource = """
            package com.test;

            import android.content.Context;
            import android.net.Uri;
            import android.text.Html;
            import android.util.Base64;
            import android.util.Log;
            import com.lagradost.cloudstream3.*;
            import com.lagradost.cloudstream3.plugins.CloudstreamPlugin;
            import com.lagradost.cloudstream3.plugins.Plugin;
            import com.lagradost.cloudstream3.utils.ExtractorApi;
            import com.lagradost.cloudstream3.utils.ExtractorLink;
            import com.lagradost.cloudstream3.utils.ExtractorLinkType;
            import com.lagradost.cloudstream3.utils.Qualities;
            import com.lagradost.cloudstream3.utils.SubtitleFile;
            import kotlin.Unit;
            import kotlin.coroutines.Continuation;
            import kotlin.jvm.functions.Function1;

            import java.nio.charset.StandardCharsets;
            import java.util.*;

            @CloudstreamPlugin
            public class FixturePlugin extends Plugin {
                @Override
                public void load(Context context) {
                    System.out.println("NOISE FROM PLUGIN LOAD - MUST NOT CORRUPT NDJSON");
                    Log.i("FixturePlugin", "Loading in dir: " + context.getFilesDir().getAbsolutePath());
                    context.getSharedPreferences("fixture", Context.MODE_PRIVATE)
                           .edit().putString("greeting", "hello").apply();
                    registerMainAPI(new FixtureMainApi(context));
                    registerExtractorAPI(new FixtureExtractor());
                }
            }

            class FixtureExtractor extends ExtractorApi {
                @Override public String getName() { return "FixtureExtractor"; }
                @Override public String getMainUrl() { return "https://extract.example.com"; }
            }

            class FixtureMainApi extends MainAPI {
                private final Context ctx;

                FixtureMainApi(Context ctx) {
                    this.ctx = ctx;
                    setName("FixtureCinema");
                    setMainUrl("https://fixture.example.com");
                    setLang("en");
                    setHasMainPage(true);
                    setHasQuickSearch(true);
                    setSupportedTypes(new HashSet<>(Arrays.asList(TvType.Movie, TvType.TvSeries)));
                    setMainPage(Collections.singletonList(new MainPageData("Trending", "trending", false)));
                }

                @Override
                public Object getMainPage(int page, MainPageRequest request, Continuation<? super HomePageResponse> cont) {
                    System.out.println("NOISE DURING getMainPage");
                    String decoded = new String(Base64.decode("U2FtUGxl", Base64.DEFAULT), StandardCharsets.UTF_8);
                    Uri uri = Uri.parse("https://fixture.example.com/watch?id=42&tag=hd");
                    MovieSearchResponse item = new MovieSearchResponse(
                        decoded + " Movie " + uri.getQueryParameter("id") + " p" + page,
                        uri.toString(),
                        getName(),
                        TvType.Movie,
                        "https://fixture.example.com/poster.jpg",
                        2025,
                        null,
                        SearchQuality.FHD,
                        null,
                        Score.from10(8.7)
                    );
                    HomePageList list = new HomePageList(request.getName(), Collections.singletonList(item), false);
                    return new HomePageResponse(Collections.singletonList(list), page < 2);
                }

                @Override
                public Object search(String query, Continuation<? super List<? extends SearchResponse>> cont) {
                    System.out.println("NOISE DURING search: " + query);
                    TvSeriesSearchResponse item = new TvSeriesSearchResponse(
                        "Search Hit: " + query,
                        "https://fixture.example.com/show/" + Uri.encode(query),
                        getName(),
                        TvType.TvSeries,
                        "https://fixture.example.com/show.jpg",
                        2024,
                        10,
                        null,
                        SearchQuality.HD,
                        null,
                        Score.from10(9.1)
                    );
                    return Collections.singletonList(item);
                }

                @Override
                public Object quickSearch(String query, Continuation<? super List<? extends SearchResponse>> cont) {
                    MovieSearchResponse item = new MovieSearchResponse(
                        "Quick: " + query,
                        "https://fixture.example.com/quick/" + Uri.encode(query),
                        getName(),
                        TvType.Movie,
                        null,
                        2024,
                        null,
                        null,
                        null,
                        null
                    );
                    return Collections.singletonList(item);
                }

                @Override
                public Object load(String url, Continuation<? super LoadResponse> cont) {
                    String plot = Html.fromHtml("<p>A <b>thrilling</b> fixture test.</p>").toString();
                    String prefGreeting = ctx.getSharedPreferences("fixture", Context.MODE_PRIVATE)
                                             .getString("greeting", "");
                    Episode ep1 = new Episode(
                        "https://fixture.example.com/play/ep1",
                        "Pilot (" + prefGreeting + ")",
                        1,
                        1,
                        null,
                        8500,
                        "Opening episode",
                        null,
                        45,
                        null,
                        Score.from10(8.5)
                    );
                    return new TvSeriesLoadResponse(
                        "Fixture Series",
                        url,
                        getName(),
                        TvType.TvSeries,
                        Collections.singletonList(ep1),
                        "https://fixture.example.com/poster.jpg",
                        2024,
                        plot,
                        ShowStatus.Ongoing,
                        8500,
                        Arrays.asList("Action", "Sci-Fi"),
                        45,
                        new ArrayList<>(),
                        Collections.emptyList(),
                        Collections.singletonList(new ActorData(new Actor("Jane Doe", null), ActorRole.Main, null, null)),
                        false,
                        new HashMap<>(),
                        null,
                        "https://fixture.example.com/bg.jpg",
                        null,
                        url,
                        null,
                        Score.from10(8.5)
                    );
                }

                @Override
                public Object loadLinks(
                    String data,
                    boolean isCasting,
                    Function1<? super SubtitleFile, Unit> subtitleCallback,
                    Function1<? super ExtractorLink, Unit> callback,
                    Continuation<? super Boolean> cont
                ) {
                    subtitleCallback.invoke(new SubtitleFile("English", "https://fixture.example.com/subs/en.srt", Collections.emptyMap()));
                    callback.invoke(new ExtractorLink(
                        "FixtureCDN",
                        "FixtureCDN 1080p",
                        "https://fixture.example.com/master.m3u8",
                        "https://fixture.example.com/",
                        Qualities.P1080.getValue(),
                        ExtractorLinkType.M3U8,
                        Collections.singletonMap("X-Test", "1"),
                        null,
                        true,
                        false
                    ));
                    return Boolean.TRUE;
                }
            }
        """.trimIndent()

        val javaFile = srcDir.resolve("com/test/FixturePlugin.java")
        Files.writeString(javaFile, pluginSource, StandardCharsets.UTF_8)

        val compiler = ToolProvider.getSystemJavaCompiler()
        assertNotNull(compiler, "JDK javac compiler must be available during tests")
        val classpath = System.getProperty("java.class.path")
        val rc = compiler.run(null, System.err, System.err, "-cp", classpath, "-d", outDir.toString(), javaFile.toString())
        assertEquals(0, rc, "Fixture Java compilation must succeed")

        val manifestJson = """
            {
              "name": "FixturePlugin",
              "pluginClassName": "com.test.FixturePlugin",
              "version": 1
            }
        """.trimIndent()

        ZipOutputStream(Files.newOutputStream(targetCs3)).use { zos ->
            zos.putNextEntry(ZipEntry("manifest.json"))
            zos.write(manifestJson.toByteArray(StandardCharsets.UTF_8))
            zos.closeEntry()

            Files.walk(outDir).filter { Files.isRegularFile(it) }.forEach { clsFile ->
                val entryName = outDir.relativize(clsFile).toString().replace(File.separatorChar, '/')
                zos.putNextEntry(ZipEntry(entryName))
                zos.write(Files.readAllBytes(clsFile))
                zos.closeEntry()
            }
        }
    }

    @Test
    fun testCs3FixtureLoadAndFullRpcLifecycle() = runBlocking {
        val originalOut = System.out
        val capturedNoise = ByteArrayOutputStream()
        System.setOut(PrintStream(capturedNoise, true, StandardCharsets.UTF_8))
        try {
            val tempRoot = Files.createTempDirectory("cs3-runtime-test")
            val cs3Path = tempRoot.resolve("FixturePlugin.cs3")
            buildTestCs3Fixture(cs3Path)

            val loader = Cs3Loader(tempRoot.resolve("data"), tempRoot.resolve("cache"))
            var shutdownCalled = false
            val dispatcher = RpcDispatcher(loader = loader) { shutdownCalled = true }

            // 1. ping
            val pingResp = mapper.readTree(dispatcher.handleLine("""{"jsonrpc":"2.0","id":1,"method":"ping","params":{}}"""))
            assertTrue(pingResp["result"]["ok"].asBoolean())
            assertEquals(0, pingResp["result"]["loadedPlugins"].asInt())

            // 2. loadPlugin
            val loadPluginReq = mapper.writeValueAsString(
                mapOf(
                    "jsonrpc" to "2.0",
                    "id" to 2,
                    "method" to "loadPlugin",
                    "params" to mapOf("id" to "fixture_plugin", "path" to cs3Path.toString())
                )
            )
            val loadPluginResp = mapper.readTree(dispatcher.handleLine(loadPluginReq))
            assertTrue(loadPluginResp.has("result"), "loadPlugin error: $loadPluginResp")
            assertEquals("FixturePlugin", loadPluginResp["result"]["pluginName"].asText())
            assertEquals("FixtureCinema", loadPluginResp["result"]["providers"][0]["name"].asText())
            assertEquals("FixtureExtractor", loadPluginResp["result"]["extractors"][0].asText())

            // 3. listProviders
            val listResp = mapper.readTree(dispatcher.handleLine("""{"jsonrpc":"2.0","id":3,"method":"listProviders","params":{}}"""))
            assertEquals(1, listResp["result"].size())

            // 4. getMainPage
            val mainPageResp = mapper.readTree(
                dispatcher.handleLine("""{"jsonrpc":"2.0","id":4,"method":"getMainPage","params":{"apiName":"FixtureCinema","page":1}}""")
            )
            val section = mainPageResp["result"]["sections"][0]
            assertEquals("Trending", section["name"].asText())
            assertTrue(section["items"][0]["name"].asText().contains("SamPle Movie 42 p1"))
            assertTrue(mainPageResp["result"]["hasNext"].asBoolean())

            // 5. search & quickSearch
            val searchResp = mapper.readTree(
                dispatcher.handleLine("""{"jsonrpc":"2.0","id":5,"method":"search","params":{"apiName":"FixtureCinema","query":"inception","page":1}}""")
            )
            assertEquals("Search Hit: inception", searchResp["result"][0]["name"].asText())

            val quickResp = mapper.readTree(
                dispatcher.handleLine("""{"jsonrpc":"2.0","id":6,"method":"quickSearch","params":{"apiName":"FixtureCinema","query":"matrix"}}""")
            )
            assertEquals("Quick: matrix", quickResp["result"][0]["name"].asText())

            // 6. load
            val loadResp = mapper.readTree(
                dispatcher.handleLine("""{"jsonrpc":"2.0","id":7,"method":"load","params":{"apiName":"FixtureCinema","url":"https://fixture.example.com/show/1"}}""")
            )
            assertEquals("Fixture Series", loadResp["result"]["name"].asText())
            assertEquals("A thrilling fixture test.", loadResp["result"]["plot"].asText())
            assertEquals("Pilot (hello)", loadResp["result"]["episodes"][0]["name"].asText())

            // 7. loadLinks
            val linksResp = mapper.readTree(
                dispatcher.handleLine("""{"jsonrpc":"2.0","id":8,"method":"loadLinks","params":{"apiName":"FixtureCinema","data":"ep1"}}""")
            )
            assertEquals("M3u8", linksResp["result"]["links"][0]["linkType"].asText())
            assertEquals(1080, linksResp["result"]["links"][0]["quality"].asInt())
            assertEquals("English", linksResp["result"]["subtitles"][0]["lang"].asText())

            // 8. unloadPlugin
            val unloadResp = mapper.readTree(
                dispatcher.handleLine("""{"jsonrpc":"2.0","id":9,"method":"unloadPlugin","params":{"id":"fixture_plugin"}}""")
            )
            assertTrue(unloadResp["result"]["ok"].asBoolean())
            val emptyProviders = mapper.readTree(dispatcher.handleLine("""{"jsonrpc":"2.0","id":10,"method":"listProviders","params":{}}"""))
            assertEquals(0, emptyProviders["result"].size())

            // 9. shutdown
            val shutdownResp = mapper.readTree(dispatcher.handleLine("""{"jsonrpc":"2.0","id":11,"method":"shutdown","params":{}}"""))
            assertTrue(shutdownResp["result"]["ok"].asBoolean())
            assertTrue(shutdownCalled)

            // Verify plugin println() went to redirected System.out (capturedNoise)
            val noiseText = capturedNoise.toString(StandardCharsets.UTF_8)
            assertTrue(noiseText.contains("NOISE FROM PLUGIN LOAD"))
            assertTrue(noiseText.contains("NOISE DURING getMainPage"))
        } finally {
            System.setOut(originalOut)
        }
    }

    @Test
    fun testInvalidCs3AndErrorIsolation() = runBlocking {
        val tempRoot = Files.createTempDirectory("cs3-bad-test")
        val badZip = tempRoot.resolve("broken.cs3")
        ZipOutputStream(Files.newOutputStream(badZip)).use { zos ->
            zos.putNextEntry(ZipEntry("manifest.json"))
            zos.write("""{"name":"Broken","pluginClassName":"com.missing.NoSuchClass"}""".toByteArray())
            zos.closeEntry()
        }

        val loader = Cs3Loader(tempRoot.resolve("data"), tempRoot.resolve("cache"))
        val dispatcher = RpcDispatcher(loader)
        val req = mapper.writeValueAsString(
            mapOf(
                "jsonrpc" to "2.0",
                "id" to 99,
                "method" to "loadPlugin",
                "params" to mapOf("id" to "broken", "path" to badZip.toString())
            )
        )
        val resp = mapper.readTree(dispatcher.handleLine(req))
        assertTrue(resp.has("error"))
        assertEquals(-32000, resp["error"]["code"].asInt())
        assertEquals(99, resp["id"].asInt())
    }

    @Test
    fun testAndroidShimsAndJsUnpackerAndNiceHttp() = runBlocking {
        // Base64 & Uri & Html
        val encoded = Base64.encodeToString("hello world".toByteArray(StandardCharsets.UTF_8), Base64.NO_WRAP)
        assertEquals("hello world", String(Base64.decode(encoded, Base64.DEFAULT), StandardCharsets.UTF_8))
        val uri = Uri.parse("https://example.org/a/b?foo=bar&flag=1")
        assertEquals("example.org", uri.host)
        assertEquals("bar", uri.getQueryParameter("foo"))
        assertTrue(uri.getBooleanQueryParameter("flag", false))
        assertEquals("Bold text", Html.fromHtml("<b>Bold</b> text").toString())

        // JsUnpacker
        val packed = "eval(function(p,a,c,k,e,d){e=function(c){return c};if(!''.replace(/^/,String)){while(c--){d[c]=k[c]||c}k=[function(e){return d[e]}];e=function(){return'\\\\w+'};c=1};while(c--){if(k[c]){p=p.replace(new RegExp('\\\\b'+e(c)+'\\\\b','g'),k[c])}}return p}('0 1=\"2\";',3,3,'var|streamUrl|https://cdn.example/video.m3u8'.split('|'),0,{}))"
        val unpacker = JsUnpacker(packed)
        assertTrue(unpacker.detect())
        val unpacked = unpacker.unpack()
        assertNotNull(unpacked)
        assertTrue(unpacked.contains("https://cdn.example/video.m3u8"))

        // NiceHttp + M3u8Helper against local HttpServer
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/master.m3u8") { ex ->
            val body = """
                #EXTM3U
                #EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720
                /720p/index.m3u8
                #EXT-X-STREAM-INF:BANDWIDTH=6000000,RESOLUTION=1920x1080
                /1080p/index.m3u8
            """.trimIndent().toByteArray(StandardCharsets.UTF_8)
            ex.sendResponseHeaders(200, body.size.toLong())
            ex.responseBody.use { it.write(body) }
        }
        server.start()
        try {
            val baseUrl = "http://127.0.0.1:${server.address.port}"
            val resp = app.get("$baseUrl/master.m3u8")
            assertEquals(200, resp.code)
            assertFalse(resp.text.isBlank())

            val links = M3u8Helper.generateM3u8("LocalTest", "$baseUrl/master.m3u8", baseUrl)
            assertEquals(2, links.size)
            assertEquals(720, links[0].quality)
            assertEquals("$baseUrl/720p/index.m3u8", links[0].url)
            assertEquals(1080, links[1].quality)
            assertEquals("$baseUrl/1080p/index.m3u8", links[1].url)
        } finally {
            server.stop(0)
        }
    }
}
