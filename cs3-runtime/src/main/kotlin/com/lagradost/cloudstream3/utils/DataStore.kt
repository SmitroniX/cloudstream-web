package com.lagradost.cloudstream3.utils

import android.content.Context
import android.content.SharedPreferences
import com.lagradost.cloudstream3.CloudStreamApp

object DataStore {
    @JvmOverloads
    fun getSharedPrefs(context: Context? = CloudStreamApp.context): SharedPreferences {
        val ctx = context ?: CloudStreamApp.context ?: Context()
        return ctx.getSharedPreferences(CloudStreamApp.PREF_NAME, Context.MODE_PRIVATE)
    }

    fun <T> getKey(path: String, defVal: T?): T? = CloudStreamApp.getKey(path, defVal)

    fun <T> getKey(path: String, folder: String, defVal: T?): T? = CloudStreamApp.getKey(path, folder, defVal)

    fun setKey(path: String, value: Any?) = CloudStreamApp.setKey(path, value)

    fun setKey(folder: String, path: String, value: Any?) = CloudStreamApp.setKey(folder, path, value)

    fun removeKey(path: String) = CloudStreamApp.removeKey(path)

    fun removeKey(folder: String, path: String) = CloudStreamApp.removeKey(folder, path)
}
