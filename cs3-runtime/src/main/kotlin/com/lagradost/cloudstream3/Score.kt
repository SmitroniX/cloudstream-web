package com.lagradost.cloudstream3

import java.util.Locale
import kotlin.math.roundToInt

class Score private constructor(private val max10: Double) {
    @JvmOverloads
    fun toDouble(max: Int = 10): Double = max10 * max / 10.0

    @JvmOverloads
    fun toFloat(max: Int = 10): Float = (max10 * max / 10.0).toFloat()

    @JvmOverloads
    fun toInt(max: Int = 10): Int = (max10 * max / 10.0).roundToInt()

    fun toString(maxScore: Int, decimals: Int = 2): String {
        return "%.${decimals}f".format(Locale.US, toDouble(maxScore))
    }

    override fun toString(): String = max10.toString()

    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is Score) return false
        return max10 == other.max10
    }

    override fun hashCode(): Int = max10.hashCode()

    companion object {
        private fun make(rawMax10: Double?): Score? {
            if (rawMax10 == null || rawMax10.isNaN() || rawMax10.isInfinite() || rawMax10 < 0.0) {
                return null
            }
            return Score(rawMax10)
        }

        private fun parseDouble(raw: String?): Double? {
            if (raw.isNullOrBlank()) return null
            val cleaned = raw.trim().replace(",", ".")
            return cleaned.toDoubleOrNull()
        }

        @JvmStatic
        fun from5(score: Int?): Score? = make(score?.toDouble()?.times(2.0))

        @JvmStatic
        fun from5(score: Double?): Score? = make(score?.times(2.0))

        @JvmStatic
        fun from5(score: Float?): Score? = make(score?.toDouble()?.times(2.0))

        @JvmStatic
        fun from5(score: String?): Score? = make(parseDouble(score)?.times(2.0))

        @JvmStatic
        fun from10(score: Int?): Score? = make(score?.toDouble())

        @JvmStatic
        fun from10(score: Double?): Score? = make(score)

        @JvmStatic
        fun from10(score: Float?): Score? = make(score?.toDouble())

        @JvmStatic
        fun from10(score: String?): Score? = make(parseDouble(score))

        @JvmStatic
        fun from100(score: Int?): Score? = make(score?.toDouble()?.div(10.0))

        @JvmStatic
        fun from100(score: Double?): Score? = make(score?.div(10.0))

        @JvmStatic
        fun from100(score: Float?): Score? = make(score?.toDouble()?.div(10.0))

        @JvmStatic
        fun from100(score: String?): Score? = make(parseDouble(score)?.div(10.0))

        @JvmStatic
        fun from(score: Double?, max: Int): Score? {
            if (max <= 0) return null
            return make(score?.let { it * 10.0 / max.toDouble() })
        }

        @JvmStatic
        fun from(score: String?): Score? {
            val d = parseDouble(score) ?: return null
            return if (d > 10.0) make(d / 10.0) else make(d)
        }
    }
}
