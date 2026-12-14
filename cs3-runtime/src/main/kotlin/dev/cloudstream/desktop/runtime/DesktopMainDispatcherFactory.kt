package dev.cloudstream.desktop.runtime

import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.InternalCoroutinesApi
import kotlinx.coroutines.MainCoroutineDispatcher
import kotlinx.coroutines.Runnable
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.internal.MainDispatcherFactory
import java.util.concurrent.Executors
import kotlin.coroutines.CoroutineContext

@OptIn(InternalCoroutinesApi::class)
class DesktopMainDispatcherFactory : MainDispatcherFactory {
    override val loadPriority: Int = 0

    override fun createDispatcher(allFactories: List<MainDispatcherFactory>): MainCoroutineDispatcher {
        return DesktopMainDispatcher(isImmediate = false)
    }

    override fun hintOnError(): String = "CloudStream Desktop JVM Main dispatcher"
}

@OptIn(InternalCoroutinesApi::class)
private class DesktopMainDispatcher(
    private val isImmediate: Boolean
) : MainCoroutineDispatcher() {
    override val immediate: MainCoroutineDispatcher by lazy {
        if (isImmediate) this else DesktopMainDispatcher(isImmediate = true)
    }

    override fun isDispatchNeeded(context: CoroutineContext): Boolean {
        return !(isImmediate && Thread.currentThread() === mainThread)
    }

    override fun dispatch(context: CoroutineContext, block: Runnable) {
        delegate.dispatch(context, block)
    }

    override fun toString(): String = toStringInternalImpl()
        ?: if (isImmediate) "Dispatchers.Main.immediate" else "Dispatchers.Main"

    companion object {
        @Volatile
        private var mainThread: Thread? = null

        private val delegate: CoroutineDispatcher by lazy {
            Executors.newSingleThreadExecutor { runnable ->
                Thread(runnable, "cs3-main").apply {
                    isDaemon = true
                    mainThread = this
                }
            }.asCoroutineDispatcher()
        }
    }
}
