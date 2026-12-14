package com.lagradost.cloudstream3

data class SubtitleFile(
    var lang: String,
    var url: String,
    var isZip: Boolean? = false,
    var headers: Map<String, String>? = null
) {
    constructor(lang: String, url: String) : this(lang, url, false, null)
    constructor(lang: String, url: String, isZip: Boolean?) : this(lang, url, isZip, null)
    constructor(lang: String, url: String, headers: Map<String, String>?) : this(lang, url, false, headers)
}
