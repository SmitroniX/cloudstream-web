@file:JvmName("ArchComponentExtKt")

package com.lagradost.cloudstream3.mvvm

import com.lagradost.api.Log
import com.lagradost.cloudstream3.ErrorLoadingException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

const val DEBUG_EXCEPTION = "THIS IS A DEBUG EXCEPTION!"
const val DEBUG_PRINT = "DEBUG PRINT"

class DebugException(message: String) : Exception("$DEBUG_EXCEPTION\n$message")

inline fun debugException(message: () -> String) {
    // No-op in release desktop runtime unless assertions enabled
}

inline fun debugPrint(tag: String = DEBUG_PRINT, message: () -> String) {
    Log.d(tag, message.invoke())
}

inline fun debugWarning(message: () -> String) {
    Log.w(DEBUG_PRINT, message.invoke())
}

inline fun debugWarning(assert: () -> Boolean, message: () -> String) {
    if (assert.invoke()) {
        Log.w(DEBUG_PRINT, message.invoke())
    }
}

inline fun debugAssert(assert: () -> Boolean, message: () -> String) {
    if (assert.invoke()) {
        throw DebugException(message.invoke())
    }
}

sealed class Resource<out T> {
    data class Success<out T>(val value: T) : Resource<T>()
    data class Failure(
        val isNetworkError: Boolean,
        val errorString: String
    ) : Resource<Nothing>()
    data class Loading(val url: String? = null) : Resource<Nothing>()

    companion object {
        fun <T> fromResult(result: Result<T>): Resource<T> {
            val value = result.getOrNull()
            return if (value != null) {
                Success(value)
            } else {
                throwAbleToResource(result.exceptionOrNull() ?: Exception("Unknown error"))
            }
        }
    }
}

fun logError(throwable: Throwable) {
    Log.d("ApiError", "-------------------------------------------------------------------")
    Log.d("ApiError", "safeApiCall: " + throwable.message)
    throwable.printStackTrace(System.err)
    Log.d("ApiError", "-------------------------------------------------------------------")
}

fun <T> normalSafeApiCall(apiCall: () -> T): T? {
    return try {
        apiCall.invoke()
    } catch (e: CancellationException) {
        throw e
    } catch (throwable: Throwable) {
        logError(throwable)
        null
    }
}

fun <T> safe(apiCall: () -> T): T? {
    return try {
        apiCall.invoke()
    } catch (e: CancellationException) {
        throw e
    } catch (throwable: Throwable) {
        logError(throwable)
        null
    }
}

suspend fun <T> safeAsync(apiCall: suspend () -> T): T? {
    return try {
        apiCall.invoke()
    } catch (e: CancellationException) {
        throw e
    } catch (throwable: Throwable) {
        logError(throwable)
        null
    }
}

fun <T> throwAbleToResource(e: Throwable): Resource<T> {
    if (e is CancellationException) throw e
    logError(e)
    val isNet = e is java.io.IOException || e is java.net.SocketException || e is java.net.UnknownHostException
    val msg = when (e) {
        is ErrorLoadingException -> e.message ?: "Error loading"
        else -> e.message ?: e::class.java.simpleName
    }
    return Resource.Failure(isNetworkError = isNet, errorString = msg)
}

suspend fun <T> safeApiCall(apiCall: suspend () -> T): Resource<T> {
    return withContext(Dispatchers.IO) {
        try {
            Resource.Success(apiCall.invoke())
        } catch (e: CancellationException) {
            throw e
        } catch (throwable: Throwable) {
            throwAbleToResource(throwable)
        }
    }
}
