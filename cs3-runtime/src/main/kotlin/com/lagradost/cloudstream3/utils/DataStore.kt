package com.lagradost.cloudstream3.utils

import android.content.Context
import android.content.SharedPreferences
import com.lagradost.cloudstream3.CloudStreamApp

object DataStore {
    @JvmStatic
    fun getSharedPrefs(context: Context? = CloudStreamApp.context): SharedPreferences {
        val ctx = context ?: CloudStreamApp.context ?: Context()
        return ctx.getSharedPreferences(CloudStreamApp.PREF_NAME, Context.MODE_PRIVATE)
    }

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

    @JvmStatic
    fun removeKey(folder: String, path: String) = CloudStreamApp.removeKey(folder, path)
}
