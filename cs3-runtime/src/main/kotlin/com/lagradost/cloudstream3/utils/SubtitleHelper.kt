package com.lagradost.cloudstream3.utils

object SubtitleHelper {
    data class Language639(
        val languageName: String,
        val iso639_1: String,
        val iso639_2: String,
        val ietf: String = iso639_1
    )

    val languages: List<Language639> = listOf(
        Language639("English", "en", "eng"),
        Language639("Spanish", "es", "spa"),
        Language639("French", "fr", "fre"),
        Language639("German", "de", "ger"),
        Language639("Italian", "it", "ita"),
        Language639("Portuguese", "pt", "por"),
        Language639("Portuguese (Brazil)", "pt", "pob", "pt-BR"),
        Language639("Russian", "ru", "rus"),
        Language639("Japanese", "ja", "jpn"),
        Language639("Korean", "ko", "kor"),
        Language639("Chinese", "zh", "chi"),
        Language639("Arabic", "ar", "ara"),
        Language639("Hindi", "hi", "hin"),
        Language639("Indonesian", "id", "ind"),
        Language639("Turkish", "tr", "tur"),
        Language639("Polish", "pl", "pol"),
        Language639("Dutch", "nl", "dut"),
        Language639("Swedish", "sv", "swe"),
        Language639("Norwegian", "no", "nor"),
        Language639("Danish", "da", "dan"),
        Language639("Finnish", "fi", "fin"),
        Language639("Czech", "cs", "cze"),
        Language639("Greek", "el", "gre"),
        Language639("Hebrew", "he", "heb"),
        Language639("Thai", "th", "tha"),
        Language639("Vietnamese", "vi", "vie"),
        Language639("Romanian", "ro", "rum"),
        Language639("Hungarian", "hu", "hun"),
        Language639("Ukrainian", "uk", "ukr"),
        Language639("Malay", "ms", "may"),
        Language639("Filipino", "tl", "tgl"),
        Language639("Bengali", "bn", "ben"),
        Language639("Tamil", "ta", "tam"),
        Language639("Telugu", "te", "tel"),
        Language639("Persian", "fa", "per")
    )

    @JvmStatic
    fun fromTwoLettersToLanguage(code: String?): String? {
        val norm = code?.trim()?.lowercase()?.substringBefore('-')?.substringBefore('_') ?: return null
        return languages.firstOrNull { it.iso639_1 == norm }?.languageName
    }

    @JvmStatic
    fun fromThreeLettersToLanguage(code: String?): String? {
        val norm = code?.trim()?.lowercase() ?: return null
        return languages.firstOrNull { it.iso639_2 == norm }?.languageName
    }

    @JvmStatic
    @JvmOverloads
    fun fromLanguageToTwoLetters(lang: String?, isTwo: Boolean = true): String? {
        val norm = lang?.trim()?.lowercase() ?: return null
        val match = languages.firstOrNull {
            it.languageName.equals(norm, ignoreCase = true) ||
                it.iso639_1 == norm ||
                it.iso639_2 == norm
        } ?: return null
        return if (isTwo) match.iso639_1 else match.iso639_2
    }

    @JvmStatic
    fun fromLanguageToTagIETF(lang: String?): String? {
        val norm = lang?.trim()?.lowercase() ?: return null
        return languages.firstOrNull {
            it.languageName.equals(norm, ignoreCase = true) ||
                it.iso639_1 == norm ||
                it.iso639_2 == norm ||
                it.ietf.equals(norm, ignoreCase = true)
        }?.ietf
    }

    @JvmStatic
    fun fromCodeToLangTagIETF(code: String?): String? {
        val norm = code?.trim()?.lowercase() ?: return null
        return languages.firstOrNull {
            it.iso639_1 == norm || it.iso639_2 == norm || it.ietf.equals(norm, ignoreCase = true)
        }?.ietf ?: norm.takeIf { it.isNotEmpty() }
    }

    @JvmStatic
    fun getFlagFromIso(iso: String?): String? {
        val norm = iso?.trim()?.uppercase() ?: return null
        if (norm.length != 2 || norm.any { it !in 'A'..'Z' }) return null
        val country = when (norm) {
            "EN" -> "US"
            "JA" -> "JP"
            "KO" -> "KR"
            "ZH" -> "CN"
            "AR" -> "SA"
            "HI" -> "IN"
            "EL" -> "GR"
            "HE" -> "IL"
            "UK" -> "UA"
            "VI" -> "VN"
            "CS" -> "CZ"
            "DA" -> "DK"
            "SV" -> "SE"
            "FA" -> "IR"
            else -> norm
        }
        val c1 = Character.codePointAt(country, 0) - 0x41 + 0x1F1E6
        val c2 = Character.codePointAt(country, 1) - 0x41 + 0x1F1E6
        return String(Character.toChars(c1)) + String(Character.toChars(c2))
    }
}
