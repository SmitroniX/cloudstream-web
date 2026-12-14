package com.lagradost.cloudstream3.utils

import com.fasterxml.jackson.core.type.TypeReference
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import com.fasterxml.jackson.module.kotlin.readValue

object AppUtils {
    val mapper: ObjectMapper = jacksonObjectMapper()
        .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false)
        .configure(DeserializationFeature.ACCEPT_SINGLE_VALUE_AS_ARRAY, true)

    @JvmStatic
    fun <T> parseJson(text: String, clazz: Class<T>): T {
        return mapper.readValue(text, clazz)
    }

    @JvmStatic
    fun <T> tryParseJson(text: String?, clazz: Class<T>): T? {
        if (text.isNullOrBlank()) return null
        return try {
            mapper.readValue(text, clazz)
        } catch (_: Throwable) {
            null
        }
    }

    inline fun <reified T> parseJson(text: String): T {
        return mapper.readValue(text)
    }

    inline fun <reified T> tryParseJson(text: String?): T? {
        if (text.isNullOrBlank()) return null
        return try {
            mapper.readValue(text)
        } catch (_: Throwable) {
            null
        }
    }

    @JvmStatic
    fun <T> parseJson(text: String, typeRef: TypeReference<T>): T {
        return mapper.readValue(text, typeRef)
    }

    @JvmStatic
    fun toJson(obj: Any): String {
        return mapper.writeValueAsString(obj)
    }
}
