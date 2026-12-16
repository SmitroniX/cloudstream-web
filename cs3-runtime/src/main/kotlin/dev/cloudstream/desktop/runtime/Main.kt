package dev.cloudstream.desktop.runtime

import com.lagradost.cloudstream3.configureRuntimeNetwork
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.io.BufferedOutputStream
import java.io.BufferedReader
import java.io.FileDescriptor
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.io.PrintStream
import java.nio.charset.StandardCharsets
import java.nio.file.Path
import java.util.concurrent.atomic.AtomicBoolean

fun main(args: Array<String>) {
    // Line 1: capture real stdout for NDJSON JSON-RPC and redirect System.out -> System.err
    val rpcOut = PrintStream(BufferedOutputStream(FileOutputStream(FileDescriptor.out)), false, StandardCharsets.UTF_8)
    System.setOut(System.err)

    var dataDir = Path.of(System.getProperty("java.io.tmpdir"), "cs3-runtime-data")
    var cacheDir = Path.of(System.getProperty("java.io.tmpdir"), "cs3-runtime-cache")
    var dnsProvider = "system"
    var customUserAgent: String? = null
    var proxyUrl: String? = null
    var allowInsecureSsl = false

    var i = 0
    while (i < args.size) {
        when (args[i]) {
            "--data-dir" -> if (i + 1 < args.size) {
                dataDir = Path.of(args[++i])
            }
            "--cache-dir" -> if (i + 1 < args.size) {
                cacheDir = Path.of(args[++i])
            }
            "--dns" -> if (i + 1 < args.size) {
                dnsProvider = args[++i]
            }
            "--user-agent" -> if (i + 1 < args.size) {
                customUserAgent = args[++i]
            }
            "--proxy" -> if (i + 1 < args.size) {
                proxyUrl = args[++i]
            }
            "--insecure-ssl" -> {
                val next = args.getOrNull(i + 1)
                if (next != null && (next.equals("true", ignoreCase = true) || next.equals("false", ignoreCase = true))) {
                    allowInsecureSsl = next.equals("true", ignoreCase = true)
                    i++
                } else {
                    allowInsecureSsl = true
                }
            }
        }
        i++
    }

    configureRuntimeNetwork(
        dns = dnsProvider,
        userAgent = customUserAgent,
        proxyUrl = proxyUrl,
        allowInsecureSsl = allowInsecureSsl
    )

    val outLock = Any()

    fun sendLine(json: String) {
        synchronized(outLock) {
            rpcOut.print(json)
            rpcOut.print('\n')
            rpcOut.flush()
        }
    }

    val loader = Cs3Loader(dataDir = dataDir, cacheDir = cacheDir)
    val running = AtomicBoolean(true)
    val dispatcher = RpcDispatcher(
        loader = loader,
        emitNotification = ::sendLine,
        onShutdown = { running.set(false) }
    )

    val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    val inFlight = java.util.Collections.synchronizedSet(mutableSetOf<kotlinx.coroutines.Job>())

    val shutdownPattern = Regex("\"method\"\\s*:\\s*\"shutdown\"")
    val reader = BufferedReader(InputStreamReader(System.`in`, StandardCharsets.UTF_8))
    try {
        while (running.get()) {
            val line = reader.readLine() ?: break
            if (line.isBlank()) continue

            // Drain active requests then handle shutdown synchronously so responses flush cleanly
            if (shutdownPattern.containsMatchIn(line)) {
                val pending = synchronized(inFlight) { inFlight.toList() }
                kotlinx.coroutines.runBlocking {
                    pending.forEach { it.join() }
                    val resp = dispatcher.handleLine(line)
                    if (resp != null) sendLine(resp)
                }
                if (!running.get()) break
                continue
            }

            val job = scope.launch {
                val resp = dispatcher.handleLine(line)
                if (resp != null) {
                    sendLine(resp)
                }
            }
            inFlight.add(job)
            job.invokeOnCompletion { inFlight.remove(job) }
        }

        val remaining = synchronized(inFlight) { inFlight.toList() }
        if (remaining.isNotEmpty()) {
            kotlinx.coroutines.runBlocking {
                remaining.forEach { it.join() }
            }
        }
    } finally {
        scope.cancel()
        loader.unloadAll()
        rpcOut.flush()
    }
}
