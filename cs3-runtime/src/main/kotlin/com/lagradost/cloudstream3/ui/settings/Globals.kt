package com.lagradost.cloudstream3.ui.settings

object Globals {
    const val PHONE = 1
    const val TV = 2
    const val EMULATOR = 4

    @JvmStatic
    var layout: Int = PHONE

    @JvmStatic
    fun isLayout(flag: Int): Boolean = (layout and flag) != 0
}
