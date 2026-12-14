package com.lagradost.api

object Log {
    fun d(tag: String, message: String) {
        System.err.println("[D/$tag] $message")
    }

    fun d(tag: String, message: String, tr: Throwable?) {
        d(tag, message)
        tr?.printStackTrace(System.err)
    }

    fun i(tag: String, message: String) {
        System.err.println("[I/$tag] $message")
    }

    fun i(tag: String, message: String, tr: Throwable?) {
        i(tag, message)
        tr?.printStackTrace(System.err)
    }

    fun w(tag: String, message: String) {
        System.err.println("[W/$tag] $message")
    }

    fun w(tag: String, message: String, tr: Throwable?) {
        w(tag, message)
        tr?.printStackTrace(System.err)
    }

    fun e(tag: String, message: String) {
        System.err.println("[E/$tag] $message")
    }

    fun e(tag: String, message: String, tr: Throwable?) {
        e(tag, message)
        tr?.printStackTrace(System.err)
    }

    fun v(tag: String, message: String) {
        System.err.println("[V/$tag] $message")
    }

    fun v(tag: String, message: String, tr: Throwable?) {
        v(tag, message)
        tr?.printStackTrace(System.err)
    }
}
