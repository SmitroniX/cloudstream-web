package com.lagradost.cloudstream3

import android.content.Context
import com.lagradost.cloudstream3.utils.AppUtils
import com.lagradost.nicehttp.Requests

open class CloudStreamApp {
    companion object {
        @JvmStatic
        var context: Context? = null

        @PublishedApi
        internal const val PREF_NAME = "cloudstream_keys"

        @JvmStatic
        fun <T> getKey(path: String, folder: String, defVal: T?): T? {
            return getKey("$folder/$path", defVal)
        }

        @JvmStatic
        fun <T> getKey(path: String, defVal: T?): T? {
            val ctx = context ?: return defVal
            val prefs = ctx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(path, null) ?: return defVal
            return try {
                @Suppress("UNCHECKED_CAST")
                when (defVal) {
                    is String -> raw as T
                    is Int -> raw.toIntOrNull() as T? ?: defVal
                    is Long -> raw.toLongOrNull() as T? ?: defVal
                    is Boolean -> raw.toBooleanStrictOrNull() as T? ?: defVal
                    is Float -> raw.toFloatOrNull() as T? ?: defVal
                    is Double -> raw.toDoubleOrNull() as T? ?: defVal
                    else -> defVal
                }
            } catch (_: Throwable) {
                defVal
            }
        }

        @JvmStatic
        inline fun <reified T : Any> getKey(path: String): T? {
            val ctx = context ?: return null
            val prefs = ctx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(path, null) ?: return null
            if (T::class == String::class) return raw as T
            return AppUtils.tryParseJson<T>(raw)
        }

        @JvmStatic
        fun setKey(path: String, value: Any?) {
            val ctx = context ?: return
            val editor = ctx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE).edit()
            if (value == null) {
                editor.remove(path).apply()
            } else {
                val serialized = when (value) {
                    is String, is Number, is Boolean -> value.toString()
                    else -> AppUtils.toJson(value)
                }
                editor.putString(path, serialized).apply()
            }
        }

        @JvmStatic
        fun setKey(folder: String, path: String, value: Any?) {
            setKey("$folder/$path", value)
        }

        @JvmStatic
        fun removeKey(path: String) {
            context?.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)?.edit()?.remove(path)?.apply()
        }

        @JvmStatic
        fun removeKey(folder: String, path: String) {
            removeKey("$folder/$path")
        }

        @JvmStatic
        fun getActivity(): Any? = null
    }
}

open class AcraApplication : CloudStreamApp() {
    companion object {
        @JvmStatic
        var context: Context?
            get() = CloudStreamApp.context
            set(value) { CloudStreamApp.context = value }

        @JvmStatic
        fun <T> getKey(path: String, defVal: T?): T? = CloudStreamApp.getKey(path, defVal)

        @JvmStatic
        fun <T> getKey(path: String, folder: String, defVal: T?): T? = CloudStreamApp.getKey(path, folder, defVal)

        @JvmStatic
        fun setKey(path: String, value: Any?) = CloudStreamApp.setKey(path, value)

        @JvmStatic
        fun setKey(folder: String, path: String, value: Any?) = CloudStreamApp.setKey(folder, path, value)

        @JvmStatic
        fun removeKey(path: String) = CloudStreamApp.removeKey(path)
    }
}
