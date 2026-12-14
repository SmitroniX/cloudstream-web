package com.lagradost.cloudstream3.utils

import java.util.regex.Pattern

class JsUnpacker(private val packedJS: String?) {
    fun detect(): Boolean {
        val js = packedJS ?: return false
        return PACKER_DETECT.matcher(js.replace(" ", "")).find()
    }

    fun unpack(): String? {
        val js = packedJS ?: return null
        return try {
            val m = PACKER_EXTRACT.matcher(js)
            if (!m.find()) return null
            val payload = m.group(1)
            val radix = m.group(2).toInt()
            val count = m.group(3).toInt()
            val symtab = m.group(4).split("|")
            if (symtab.size != count) {
                // Continue anyway using available symbols
            }
            val unbaser = Unbaser(radix)
            val wordPattern = Pattern.compile("\\b\\w+\\b")
            val wm = wordPattern.matcher(payload)
            val sb = StringBuffer()
            while (wm.find()) {
                val word = wm.group(0)
                val idx = unbaser.unbase(word)
                val replacement = if (idx in symtab.indices && symtab[idx].isNotEmpty()) {
                    symtab[idx]
                } else {
                    word
                }
                wm.appendReplacement(sb, java.util.regex.Matcher.quoteReplacement(replacement))
            }
            wm.appendTail(sb)
            sb.toString()
        } catch (_: Throwable) {
            null
        }
    }

    private class Unbaser(private val base: Int) {
        private val alphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"

        fun unbase(value: String): Int {
            if (base in 2..36) {
                return value.toIntOrNull(base) ?: -1
            }
            var result = 0
            for (ch in value) {
                val digit = alphabet.indexOf(ch)
                if (digit < 0 || digit >= base) return -1
                result = result * base + digit
            }
            return result
        }
    }

    companion object {
        private val PACKER_DETECT = Pattern.compile("eval\\(function\\(p,a,c,k,e,[rd]")
        private val PACKER_EXTRACT = Pattern.compile(
            "\\}\\('(.*)',\\s*(\\d+),\\s*(\\d+),\\s*'(.*?)'\\.split\\('\\|'\\)",
            Pattern.DOTALL
        )
    }
}
