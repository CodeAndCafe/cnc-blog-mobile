package com.codeandcafe.blog

/**
 * Lightweight, zero-dependency RFC 8259 JSON object parser so pure Kotlin SSE helpers
 * behave identically in Android runtime and JVM unit tests (where `org.json` is stubbed).
 */
internal object MiniJson {
    private const val MAX_INPUT_LENGTH = 65_536
    private const val MAX_DEPTH = 16

    fun parseObject(raw: String): Map<String, Any?>? {
        if (raw.isBlank() || raw.length > MAX_INPUT_LENGTH) return null
        return try {
            val reader = Reader(raw)
            reader.skipWhitespace()
            val value = reader.parseValue(0)
            reader.skipWhitespace()
            if (!reader.isAtEnd()) return null
            @Suppress("UNCHECKED_CAST")
            value as? Map<String, Any?>
        } catch (_: Throwable) {
            null
        }
    }

    fun Map<*, *>?.optTrimmedString(key: String): String {
        val raw = this?.get(key) as? String ?: return ""
        return raw.trim()
    }

    fun Map<*, *>?.optObject(key: String): Map<*, *>? {
        return this?.get(key) as? Map<*, *>
    }

    private class Reader(private val src: String) {
        private var pos: Int = 0

        fun isAtEnd(): Boolean = pos >= src.length

        fun skipWhitespace() {
            while (pos < src.length && src[pos].isWhitespace()) {
                pos += 1
            }
        }

        fun parseValue(depth: Int): Any? {
            if (depth > MAX_DEPTH) throw IllegalArgumentException("JSON depth exceeded")
            skipWhitespace()
            if (isAtEnd()) throw IllegalArgumentException("Unexpected end of JSON")
            return when (src[pos]) {
                '{' -> parseObjectInternal(depth + 1)
                '[' -> parseArrayInternal(depth + 1)
                '"' -> parseStringInternal()
                't' -> parseLiteral("true", true)
                'f' -> parseLiteral("false", false)
                'n' -> parseLiteral("null", null)
                '-', in '0'..'9' -> parseNumberInternal()
                else -> throw IllegalArgumentException("Unexpected token at $pos")
            }
        }

        private fun parseObjectInternal(depth: Int): Map<String, Any?> {
            pos += 1 // '{'
            skipWhitespace()
            val map = LinkedHashMap<String, Any?>()
            if (!isAtEnd() && src[pos] == '}') {
                pos += 1
                return map
            }
            while (true) {
                skipWhitespace()
                if (isAtEnd() || src[pos] != '"') {
                    throw IllegalArgumentException("Expected object key at $pos")
                }
                val key = parseStringInternal()
                skipWhitespace()
                if (isAtEnd() || src[pos] != ':') {
                    throw IllegalArgumentException("Expected ':' at $pos")
                }
                pos += 1
                val value = parseValue(depth)
                map[key] = value
                skipWhitespace()
                if (isAtEnd()) throw IllegalArgumentException("Unterminated object")
                when (src[pos]) {
                    ',' -> pos += 1
                    '}' -> {
                        pos += 1
                        return map
                    }
                    else -> throw IllegalArgumentException("Expected ',' or '}' at $pos")
                }
            }
        }

        private fun parseArrayInternal(depth: Int): List<Any?> {
            pos += 1 // '['
            skipWhitespace()
            val list = ArrayList<Any?>()
            if (!isAtEnd() && src[pos] == ']') {
                pos += 1
                return list
            }
            while (true) {
                list.add(parseValue(depth))
                skipWhitespace()
                if (isAtEnd()) throw IllegalArgumentException("Unterminated array")
                when (src[pos]) {
                    ',' -> pos += 1
                    ']' -> {
                        pos += 1
                        return list
                    }
                    else -> throw IllegalArgumentException("Expected ',' or ']' at $pos")
                }
            }
        }

        private fun parseStringInternal(): String {
            pos += 1 // opening '"'
            val sb = StringBuilder()
            while (pos < src.length) {
                val ch = src[pos]
                pos += 1
                when (ch) {
                    '"' -> return sb.toString()
                    '\\' -> {
                        if (isAtEnd()) throw IllegalArgumentException("Unterminated escape")
                        val esc = src[pos]
                        pos += 1
                        when (esc) {
                            '"' -> sb.append('"')
                            '\\' -> sb.append('\\')
                            '/' -> sb.append('/')
                            'b' -> sb.append('\b')
                            'f' -> sb.append('\u000C')
                            'n' -> sb.append('\n')
                            'r' -> sb.append('\r')
                            't' -> sb.append('\t')
                            'u' -> {
                                if (pos + 4 > src.length) {
                                    throw IllegalArgumentException("Incomplete unicode escape")
                                }
                                val hex = src.substring(pos, pos + 4)
                                sb.append(hex.toInt(16).toChar())
                                pos += 4
                            }
                            else -> throw IllegalArgumentException("Invalid escape \\$esc")
                        }
                    }
                    else -> {
                        if (ch.code < 0x20) {
                            throw IllegalArgumentException("Unescaped control char")
                        }
                        sb.append(ch)
                    }
                }
            }
            throw IllegalArgumentException("Unterminated string")
        }

        private fun parseLiteral(expected: String, result: Any?): Any? {
            if (!src.startsWith(expected, pos)) {
                throw IllegalArgumentException("Expected $expected at $pos")
            }
            pos += expected.length
            return result
        }

        private fun parseNumberInternal(): Number {
            val start = pos
            if (src[pos] == '-') pos += 1
            if (isAtEnd() || !src[pos].isDigit()) {
                throw IllegalArgumentException("Invalid number at $start")
            }
            while (!isAtEnd() && src[pos].isDigit()) pos += 1
            var isFloat = false
            if (!isAtEnd() && src[pos] == '.') {
                isFloat = true
                pos += 1
                if (isAtEnd() || !src[pos].isDigit()) {
                    throw IllegalArgumentException("Invalid fraction at $pos")
                }
                while (!isAtEnd() && src[pos].isDigit()) pos += 1
            }
            if (!isAtEnd() && (src[pos] == 'e' || src[pos] == 'E')) {
                isFloat = true
                pos += 1
                if (!isAtEnd() && (src[pos] == '+' || src[pos] == '-')) pos += 1
                if (isAtEnd() || !src[pos].isDigit()) {
                    throw IllegalArgumentException("Invalid exponent at $pos")
                }
                while (!isAtEnd() && src[pos].isDigit()) pos += 1
            }
            val token = src.substring(start, pos)
            return if (isFloat) token.toDouble() else token.toLong()
        }
    }
}
