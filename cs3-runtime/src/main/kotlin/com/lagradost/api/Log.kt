package com.lagradost.api

object Log {
    @JvmStatic
    fun d(tag: String, message: String) {
        System.err.println("[D/$tag] $message")
    }

    @JvmStatic
    fun d(tag: String, message: String, tr: Throwable?) {
        d(tag, message)
        tr?.printStackTrace(System.err)
    }

    @JvmStatic
    fun i(tag: String, message: String) {
        System.err.println("[I/$tag] $message")
    }

    @JvmStatic
    fun i(tag: String, message: String, tr: Throwable?) {
        i(tag, message)
        tr?.printStackTrace(System.err)
    }

    @JvmStatic
    fun w(tag: String, message: String) {
        System.err.println("[W/$tag] $message")
    }

    @JvmStatic
    fun w(tag: String, message: String, tr: Throwable?) {
        w(tag, message)
        tr?.printStackTrace(System.err)
    }

    @JvmStatic
    fun e(tag: String, message: String) {
        System.err.println("[E/$tag] $message")
    }

    @JvmStatic
    fun e(tag: String, message: String, tr: Throwable?) {
        e(tag, message)
        tr?.printStackTrace(System.err)
    }

    @JvmStatic
    fun v(tag: String, message: String) {
        System.err.println("[V/$tag] $message")
    }

    @JvmStatic
    fun v(tag: String, message: String, tr: Throwable?) {
        v(tag, message)
        tr?.printStackTrace(System.err)
    }
}
