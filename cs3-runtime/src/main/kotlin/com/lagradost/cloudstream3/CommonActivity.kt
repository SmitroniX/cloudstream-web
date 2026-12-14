package com.lagradost.cloudstream3

import android.app.Activity
import android.widget.Toast

object CommonActivity {
    private val stubActivity: Activity by lazy { MainActivity() }

    var activity: Activity? = null
        get() = field ?: stubActivity

    @JvmOverloads
    fun showToast(message: String?, duration: Int? = Toast.LENGTH_SHORT) {
        if (!message.isNullOrBlank()) {
            System.err.println("[Toast] $message")
        }
    }

    @JvmOverloads
    fun showToast(act: Activity?, message: String?, duration: Int? = Toast.LENGTH_SHORT) {
        showToast(message, duration)
    }

    @JvmOverloads
    fun showToast(act: Activity?, message: Int, duration: Int? = Toast.LENGTH_SHORT) {
        val text = act?.getString(message)?.takeIf { it.isNotBlank() } ?: "res:$message"
        showToast(text, duration)
    }
}
