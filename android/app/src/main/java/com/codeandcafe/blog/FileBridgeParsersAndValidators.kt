package com.codeandcafe.blog

import com.codeandcafe.blog.MiniJson.optObject
import com.codeandcafe.blog.MiniJson.optTrimmedString
import java.net.URI
import java.util.Locale

/**
 * Pure-Kotlin URL allowlist validation, filename sanitization, MIME resolution,
 * request JSON parsing, and RFC 8259 JSON container validation shared by [NativeFileBridgeHelper].
 */
internal object FileBridgeParsersAndValidators {

    const val MAX_RESPONSE_BODY_BYTES = 262_144 // 256 KB
    const val MAX_PLAIN_ERROR_BODY_CHARS = 512

    private const val MAX_REQUEST_ID_LENGTH = 128
    private const val MAX_URL_LENGTH = 2_048
    private const val MAX_FILENAME_LENGTH = 120
    private const val MAX_EXTENSION_LENGTH = 16
    private const val MAX_EXTRA_FIELDS = 16
    private const val MAX_EXTRA_FIELD_NAME_LENGTH = 64
    private const val MAX_EXTRA_FIELD_VALUE_LENGTH = 16_384
    private const val MAX_JSON_DEPTH = 32

    private val FIELD_NAME_REGEX = Regex("^[A-Za-z0-9_.-]{1,64}$")
    private val MIME_PATTERN_REGEX = Regex("^[a-z0-9!#$&^_.+-]+/([a-z0-9!#$&^_.+-]+|\\*)$")

    private val EXTENSION_TO_MIME: Map<String, String> = mapOf(
        ".jpg" to "image/jpeg",
        ".jpeg" to "image/jpeg",
        ".png" to "image/png",
        ".gif" to "image/gif",
        ".webp" to "image/webp",
        ".avif" to "image/avif",
        ".bmp" to "image/bmp",
        ".svg" to "image/svg+xml",
        ".heic" to "image/heic",
        ".heif" to "image/heif",
        ".pdf" to "application/pdf",
        ".txt" to "text/plain",
        ".md" to "text/markdown",
        ".csv" to "text/csv",
        ".json" to "application/json",
        ".xml" to "application/xml",
        ".zip" to "application/zip",
        ".gz" to "application/gzip",
        ".tar" to "application/x-tar",
        ".7z" to "application/x-7z-compressed",
        ".rar" to "application/vnd.rar",
        ".mp4" to "video/mp4",
        ".webm" to "video/webm",
        ".mov" to "video/quicktime",
        ".m4v" to "video/x-m4v",
        ".3gp" to "video/3gpp",
        ".mkv" to "video/x-matroska",
        ".ogv" to "video/ogg",
        ".mp3" to "audio/mpeg",
        ".m4a" to "audio/mp4",
        ".ogg" to "audio/ogg",
        ".wav" to "audio/wav",
        ".doc" to "application/msword",
        ".docx" to "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ".xls" to "application/vnd.ms-excel",
        ".xlsx" to "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ".ppt" to "application/vnd.ms-powerpoint",
        ".pptx" to "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    )

    fun isTrustedUploadUrl(rawUrl: String?): Boolean {
        val uri = parseStrictHttpsUri(rawUrl) ?: return false
        val host = uri.host?.lowercase(Locale.ROOT) ?: return false
        if (host != NativeFileBridgeHelper.TRUSTED_API_HOST) return false
        val path = uri.rawPath.orEmpty()
        return path.startsWith("/") && path.length > 1
    }

    fun isTrustedDownloadUrl(rawUrl: String?): Boolean {
        val uri = parseStrictHttpsUri(rawUrl) ?: return false
        val host = uri.host?.lowercase(Locale.ROOT) ?: return false
        if (host !in NativeFileBridgeHelper.TRUSTED_DOWNLOAD_HOSTS) return false
        val path = uri.rawPath.orEmpty()
        return path.startsWith("/") && path.length > 1
    }

    fun isTrustedApiHost(rawUrl: String?): Boolean {
        val uri = parseStrictHttpsUri(rawUrl) ?: return false
        return uri.host?.lowercase(Locale.ROOT) == NativeFileBridgeHelper.TRUSTED_API_HOST
    }

    fun sanitizeFileName(rawName: String?, fallback: String = "download"): String {
        val safeFallback = fallback.trim().ifEmpty { "download" }
        val trimmed = rawName?.trim().orEmpty()
        if (trimmed.isEmpty()) return safeFallback

        // Extract basename after any Unix or Windows path separator.
        val lastSlash = maxOf(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
        val base = if (lastSlash >= 0) trimmed.substring(lastSlash + 1) else trimmed

        val cleaned = StringBuilder(base.length)
        for (ch in base) {
            when {
                ch.code < 0x20 || ch.code == 0x7F -> Unit // Strip ASCII control characters.
                ch == '\u202E' || ch == '\u202D' || ch == '\u200E' || ch == '\u200F' -> Unit
                ch == '/' || ch == '\\' || ch == ':' || ch == '*' ||
                    ch == '?' || ch == '"' || ch == '<' || ch == '>' || ch == '|' -> cleaned.append('_')
                else -> cleaned.append(ch)
            }
        }

        // Remove leading dots/spaces and trailing dots/spaces to prevent ".", "..", or hidden files.
        val normalized = cleaned.toString()
            .trim()
            .trimStart('.', ' ')
            .trimEnd('.', ' ')

        if (normalized.isEmpty()) return safeFallback
        if (normalized.length <= MAX_FILENAME_LENGTH) return normalized

        // Preserve file extension when truncating long filenames.
        val dotIndex = normalized.lastIndexOf('.')
        if (dotIndex > 0) {
            val ext = normalized.substring(dotIndex)
            if (ext.length in 2..MAX_EXTENSION_LENGTH) {
                val maxStem = (MAX_FILENAME_LENGTH - ext.length).coerceAtLeast(1)
                val stem = normalized.substring(0, dotIndex).take(maxStem).trimEnd('.', ' ')
                if (stem.isNotEmpty()) {
                    return stem + ext
                }
            }
        }
        return normalized.take(MAX_FILENAME_LENGTH).trimEnd('.', ' ').ifEmpty { safeFallback }
    }

    fun extractFallbackFileNameFromUrl(rawUrl: String?): String {
        val uri = parseStrictHttpsUri(rawUrl) ?: return "download"
        val path = uri.path.orEmpty().trimEnd('/')
        if (path.isEmpty()) return "download"
        val segment = path.substringAfterLast('/')
        if (segment.isBlank() || segment.equals("download", ignoreCase = true)) {
            return "download"
        }
        return sanitizeFileName(segment, fallback = "download")
    }

    fun parseAcceptToMimeTypes(accept: String?): Array<String> {
        val raw = accept?.trim().orEmpty()
        if (raw.isEmpty() || raw == "*" || raw == "*/*") {
            return arrayOf(NativeFileBridgeHelper.DEFAULT_ACCEPT)
        }

        val resolved = LinkedHashSet<String>()
        val tokens = raw.split(',')
        for (rawToken in tokens) {
            val token = rawToken.trim().lowercase(Locale.ROOT)
            if (token.isEmpty()) continue
            if (token == "*" || token == "*/*") {
                return arrayOf(NativeFileBridgeHelper.DEFAULT_ACCEPT)
            }
            if (token.startsWith(".")) {
                val mapped = EXTENSION_TO_MIME[token]
                if (mapped != null) {
                    resolved.add(mapped)
                } else {
                    // Do not lock out unknown extensions in the Android document picker.
                    return arrayOf(NativeFileBridgeHelper.DEFAULT_ACCEPT)
                }
            } else if (MIME_PATTERN_REGEX.matches(token)) {
                resolved.add(token)
            }
        }
        return if (resolved.isEmpty()) {
            arrayOf(NativeFileBridgeHelper.DEFAULT_ACCEPT)
        } else {
            resolved.toTypedArray()
        }
    }

    fun parseAcceptTypesFromArray(acceptTypes: Array<String>?): Array<String> {
        if (acceptTypes.isNullOrEmpty()) return arrayOf(NativeFileBridgeHelper.DEFAULT_ACCEPT)
        val joined = acceptTypes.asSequence()
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .joinToString(",")
        return parseAcceptToMimeTypes(joined)
    }

    fun parsePickAndUploadRequest(
        requestJson: String?,
    ): NativeFileBridgeHelper.FilePickAndUploadRequest? {
        if (requestJson.isNullOrBlank()) return null
        val root = MiniJson.parseObject(requestJson) ?: return null

        val requestId = root.optTrimmedString("requestId")
        if (requestId.isEmpty() || requestId.length > MAX_REQUEST_ID_LENGTH) return null

        val uploadUrl = root.optTrimmedString("uploadUrl")
        if (uploadUrl.isEmpty() || uploadUrl.length > MAX_URL_LENGTH) return null

        val token = sanitizeHeaderValue(root.optTrimmedString("token")).takeIf { it.isNotEmpty() }

        val rawFieldName = root.optTrimmedString("fieldName")
        val fieldName = if (rawFieldName.isNotEmpty() && FIELD_NAME_REGEX.matches(rawFieldName)) {
            rawFieldName
        } else {
            NativeFileBridgeHelper.DEFAULT_FIELD_NAME
        }

        val accept = root.optTrimmedString("accept").ifEmpty { NativeFileBridgeHelper.DEFAULT_ACCEPT }

        val rawMaxSize = (root["maxSizeBytes"] as? Number)?.toLong()
        val maxSizeBytes = if (rawMaxSize != null && rawMaxSize > 0L) {
            rawMaxSize.coerceIn(1L, NativeFileBridgeHelper.HARD_MAX_UPLOAD_BYTES)
        } else {
            NativeFileBridgeHelper.DEFAULT_MAX_UPLOAD_BYTES
        }

        val extraFields = LinkedHashMap<String, String>()
        val extraObj = root.optObject("extraFields")
        if (extraObj != null) {
            for ((rawKey, rawVal) in extraObj) {
                if (extraFields.size >= MAX_EXTRA_FIELDS) break
                val key = (rawKey as? String)?.trim().orEmpty()
                if (key.isEmpty() || key.length > MAX_EXTRA_FIELD_NAME_LENGTH) continue
                if (!FIELD_NAME_REGEX.matches(key)) continue
                if (rawVal == null) continue
                val strVal = when (rawVal) {
                    is String -> rawVal
                    is Number, is Boolean -> rawVal.toString()
                    else -> continue
                }
                extraFields[key] = strVal.take(MAX_EXTRA_FIELD_VALUE_LENGTH)
            }
        }

        return NativeFileBridgeHelper.FilePickAndUploadRequest(
            requestId = requestId,
            uploadUrl = uploadUrl,
            token = token,
            fieldName = fieldName,
            accept = accept,
            maxSizeBytes = maxSizeBytes,
            extraFields = extraFields,
        )
    }

    fun parseStageMediaPickRequest(
        requestJson: String?,
    ): StagedMediaRegistry.StageMediaPickRequest? {
        if (requestJson.isNullOrBlank()) return null
        val root = MiniJson.parseObject(requestJson) ?: return null

        val requestId = root.optTrimmedString("requestId")
        if (requestId.isEmpty() || requestId.length > MAX_REQUEST_ID_LENGTH) return null

        val accept = root.optTrimmedString("accept").ifEmpty { NativeFileBridgeHelper.DEFAULT_ACCEPT }
        val rawMaxFiles = (root["maxFiles"] as? Number)?.toInt()
        val maxFiles = if (rawMaxFiles != null && rawMaxFiles > 0) {
            rawMaxFiles.coerceIn(1, NativeFileBridgeHelper.MAX_MULTI_UPLOAD_FILES)
        } else {
            NativeFileBridgeHelper.MAX_MULTI_UPLOAD_FILES
        }
        val rawMaxSize = (root["maxSizeBytes"] as? Number)?.toLong()
        val maxSizeBytes = if (rawMaxSize != null && rawMaxSize > 0L) {
            rawMaxSize.coerceIn(1L, NativeFileBridgeHelper.HARD_MAX_UPLOAD_BYTES)
        } else {
            NativeFileBridgeHelper.DEFAULT_MAX_UPLOAD_BYTES
        }
        return StagedMediaRegistry.StageMediaPickRequest(
            requestId = requestId,
            accept = accept,
            maxFiles = maxFiles,
            maxSizeBytes = maxSizeBytes,
        )
    }

    fun parseUploadStagedMediaRequest(
        requestJson: String?,
    ): StagedMediaRegistry.UploadStagedMediaRequest? {
        if (requestJson.isNullOrBlank()) return null
        val root = MiniJson.parseObject(requestJson) ?: return null

        val requestId = root.optTrimmedString("requestId")
        if (requestId.isEmpty() || requestId.length > MAX_REQUEST_ID_LENGTH) return null

        val uploadUrl = root.optTrimmedString("uploadUrl")
        if (uploadUrl.isEmpty() || uploadUrl.length > MAX_URL_LENGTH) return null

        val rawStageIds = root["stageIds"] as? List<*> ?: return null
        val stageIds = ArrayList<String>(rawStageIds.size)
        val seen = HashSet<String>()
        for (rawId in rawStageIds) {
            if (stageIds.size >= NativeFileBridgeHelper.MAX_MULTI_UPLOAD_FILES) break
            val cleanId = (rawId as? String)?.trim().orEmpty()
            if (cleanId.isNotEmpty() && cleanId.length <= MAX_REQUEST_ID_LENGTH && seen.add(cleanId)) {
                stageIds.add(cleanId)
            }
        }
        if (stageIds.isEmpty()) return null

        val token = sanitizeHeaderValue(root.optTrimmedString("token")).takeIf { it.isNotEmpty() }
        val rawFieldName = root.optTrimmedString("fieldName")
        val fieldName = if (rawFieldName.isNotEmpty() && FIELD_NAME_REGEX.matches(rawFieldName)) {
            rawFieldName
        } else {
            NativeFileBridgeHelper.DEFAULT_FIELD_NAME
        }
        val rawMaxSize = (root["maxSizeBytes"] as? Number)?.toLong()
        val maxSizeBytes = if (rawMaxSize != null && rawMaxSize > 0L) {
            rawMaxSize.coerceIn(1L, NativeFileBridgeHelper.HARD_MAX_UPLOAD_BYTES)
        } else {
            NativeFileBridgeHelper.DEFAULT_MAX_UPLOAD_BYTES
        }

        val extraFields = LinkedHashMap<String, String>()
        val extraObj = root.optObject("extraFields")
        if (extraObj != null) {
            for ((rawKey, rawVal) in extraObj) {
                if (extraFields.size >= MAX_EXTRA_FIELDS) break
                val key = (rawKey as? String)?.trim().orEmpty()
                if (key.isEmpty() || key.length > MAX_EXTRA_FIELD_NAME_LENGTH) continue
                if (!FIELD_NAME_REGEX.matches(key)) continue
                if (rawVal == null) continue
                val strVal = when (rawVal) {
                    is String -> rawVal
                    is Number, is Boolean -> rawVal.toString()
                    else -> continue
                }
                extraFields[key] = strVal.take(MAX_EXTRA_FIELD_VALUE_LENGTH)
            }
        }

        return StagedMediaRegistry.UploadStagedMediaRequest(
            requestId = requestId,
            stageIds = stageIds,
            uploadUrl = uploadUrl,
            token = token,
            fieldName = fieldName,
            maxSizeBytes = maxSizeBytes,
            extraFields = extraFields,
        )
    }

    fun parseCancelUploadRequestId(requestJson: String?): String? {
        if (requestJson.isNullOrBlank()) return null
        val trimmed = requestJson.trim()
        if (!trimmed.startsWith("{")) {
            return trimmed.takeIf { it.length <= MAX_REQUEST_ID_LENGTH }
        }
        val root = MiniJson.parseObject(trimmed) ?: return null
        val id = root.optTrimmedString("requestId")
            .ifEmpty { root.optTrimmedString("uploadId") }
        return id.takeIf { it.isNotEmpty() && it.length <= MAX_REQUEST_ID_LENGTH }
    }

    fun parseDiscardStagedMediaIds(requestJson: String?): List<String> {
        if (requestJson.isNullOrBlank()) return emptyList()
        val root = MiniJson.parseObject(requestJson) ?: return emptyList()
        val rawStageIds = root["stageIds"] as? List<*> ?: return emptyList()
        val out = ArrayList<String>(rawStageIds.size)
        for (raw in rawStageIds) {
            val id = (raw as? String)?.trim().orEmpty()
            if (id.isNotEmpty() && id.length <= MAX_REQUEST_ID_LENGTH) {
                out.add(id)
            }
        }
        return out
    }

    fun parseDownloadRequest(requestJson: String?): NativeFileBridgeHelper.FileDownloadRequest? {
        if (requestJson.isNullOrBlank()) return null
        val root = MiniJson.parseObject(requestJson) ?: return null

        val url = root.optTrimmedString("url")
        if (url.isEmpty() || url.length > MAX_URL_LENGTH) return null

        val rawFilename = root.optTrimmedString("filename")
            .ifEmpty { root.optTrimmedString("fileName") }
        val filename = sanitizeFileName(
            rawFilename,
            fallback = extractFallbackFileNameFromUrl(url),
        )

        val rawMime = sanitizeHeaderValue(root.optTrimmedString("mimeType")).lowercase(Locale.ROOT)
        val mimeType = rawMime.takeIf {
            it.isNotEmpty() && MIME_PATTERN_REGEX.matches(it) && !it.endsWith("/*")
        }

        val token = sanitizeHeaderValue(root.optTrimmedString("token")).takeIf { it.isNotEmpty() }

        return NativeFileBridgeHelper.FileDownloadRequest(
            url = url,
            filename = filename,
            mimeType = mimeType,
            token = token,
        )
    }

    fun resolveDownloadAuthHeader(
        url: String,
        requestToken: String?,
        fallbackApiToken: String?,
    ): String? {
        if (!isTrustedApiHost(url)) return null
        val token = sanitizeHeaderValue(requestToken.orEmpty())
            .ifEmpty { sanitizeHeaderValue(fallbackApiToken.orEmpty()) }
        return if (token.isNotEmpty()) "Bearer $token" else null
    }

    fun sanitizeMultipartHeaderToken(raw: String): String {
        val out = StringBuilder(raw.length)
        for (ch in raw) {
            if (ch.code >= 0x20 && ch.code != 0x7F && ch != '"' && ch != '\\') {
                out.append(ch)
            }
        }
        return out.toString()
    }

    fun sanitizeHeaderValue(raw: String): String {
        if (raw.isEmpty()) return ""
        val sb = StringBuilder(raw.length)
        for (ch in raw.trim()) {
            if (ch.code >= 0x20 && ch.code != 0x7F) {
                sb.append(ch)
            }
        }
        return sb.toString()
    }

    fun guessMimeTypeFromFileName(fileName: String?): String? {
        val clean = fileName?.trim()?.lowercase(Locale.ROOT).orEmpty()
        val dotIndex = clean.lastIndexOf('.')
        if (dotIndex < 0) return null
        val ext = clean.substring(dotIndex)
        return EXTENSION_TO_MIME[ext]
    }

    fun resolveUploadMimeType(rawMime: String?, safeFileName: String): String {
        val normalizedBase = sanitizeHeaderValue(rawMime.orEmpty())
            .substringBefore(';')
            .trim()
            .lowercase(Locale.ROOT)
        val mapped = when (normalizedBase) {
            "image/jpg" -> "image/jpeg"
            else -> normalizedBase
        }
        val effective = if (mapped.isEmpty() || mapped == "application/octet-stream") {
            guessMimeTypeFromFileName(safeFileName) ?: "application/octet-stream"
        } else {
            mapped
        }
        return sanitizeHeaderValue(effective).ifEmpty { "application/octet-stream" }
    }

    fun defaultFileNameForMime(mimeType: String?): String {
        val clean = mimeType?.trim()?.lowercase(Locale.ROOT).orEmpty()
        return when {
            clean == "image/jpeg" -> "image.jpg"
            clean == "image/png" -> "image.png"
            clean == "image/webp" -> "image.webp"
            clean == "image/gif" -> "image.gif"
            clean == "image/heic" -> "image.heic"
            clean == "image/heif" -> "image.heif"
            clean == "video/webm" -> "video.webm"
            clean == "video/quicktime" -> "video.mov"
            clean == "video/x-m4v" -> "video.m4v"
            clean == "video/3gpp" -> "video.3gp"
            clean == "video/x-matroska" -> "video.mkv"
            clean == "video/ogg" -> "video.ogv"
            clean == "application/pdf" -> "document.pdf"
            clean.startsWith("image/") -> "image.bin"
            clean.startsWith("video/") -> "video.mp4"
            clean.startsWith("audio/") -> "audio.mp3"
            else -> "upload.bin"
        }
    }

    fun mapHttpErrorCode(statusCode: Int): String {
        return when (statusCode) {
            413 -> "file_too_large"
            401, 403 -> "unauthorized"
            400 -> "bad_request"
            else -> "http_$statusCode"
        }
    }

    fun escapeJsonString(input: String): String {
        val base = CallNotificationManager.escapeJsonString(input)
        if (!base.contains('\u2028') && !base.contains('\u2029')) {
            return base
        }
        return base.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    }

    /**
     * Validates that [raw] is a syntactically valid RFC 8259 JSON object or array
     * so parsed backend responses can be embedded cleanly as `"body": {...}` without `org.json`.
     */
    fun isValidJsonContainer(raw: String): Boolean {
        if (raw.length < 2 || raw.length > MAX_RESPONSE_BODY_BYTES) return false
        val first = raw[0]
        if (first != '{' && first != '[') return false
        return try {
            val validator = JsonValidator(raw)
            validator.validateValue(0)
            validator.skipWhitespace()
            validator.isAtEnd()
        } catch (_: Throwable) {
            false
        }
    }

    private fun parseStrictHttpsUri(rawUrl: String?): URI? {
        val trimmed = rawUrl?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > MAX_URL_LENGTH) return null
        for (ch in trimmed) {
            if (ch.code <= 0x20 || ch.code == 0x7F) return null
        }
        val uri = try {
            URI(trimmed)
        } catch (_: Throwable) {
            return null
        }
        if (!uri.scheme.equals("https", ignoreCase = true)) return null
        if (uri.userInfo != null) return null
        if (uri.port != -1 && uri.port != 443) return null
        val host = uri.host
        if (host.isNullOrBlank()) return null
        return uri
    }

    private class JsonValidator(private val src: String) {
        private var pos = 0

        fun isAtEnd(): Boolean = pos >= src.length

        fun skipWhitespace() {
            while (pos < src.length && (src[pos] == ' ' || src[pos] == '\t' || src[pos] == '\n' || src[pos] == '\r')) {
                pos += 1
            }
        }

        fun validateValue(depth: Int) {
            if (depth > MAX_JSON_DEPTH) throw IllegalArgumentException("JSON depth exceeded")
            skipWhitespace()
            if (isAtEnd()) throw IllegalArgumentException("Unexpected end")
            when (src[pos]) {
                '{' -> validateObject(depth + 1)
                '[' -> validateArray(depth + 1)
                '"' -> validateString()
                't' -> expectLiteral("true")
                'f' -> expectLiteral("false")
                'n' -> expectLiteral("null")
                '-', in '0'..'9' -> validateNumber()
                else -> throw IllegalArgumentException("Unexpected token")
            }
        }

        private fun validateObject(depth: Int) {
            pos += 1
            skipWhitespace()
            if (!isAtEnd() && src[pos] == '}') {
                pos += 1
                return
            }
            while (true) {
                skipWhitespace()
                if (isAtEnd() || src[pos] != '"') throw IllegalArgumentException("Expected key")
                validateString()
                skipWhitespace()
                if (isAtEnd() || src[pos] != ':') throw IllegalArgumentException("Expected ':'")
                pos += 1
                validateValue(depth)
                skipWhitespace()
                if (isAtEnd()) throw IllegalArgumentException("Unterminated object")
                when (src[pos]) {
                    ',' -> pos += 1
                    '}' -> {
                        pos += 1
                        return
                    }
                    else -> throw IllegalArgumentException("Expected ',' or '}'")
                }
            }
        }

        private fun validateArray(depth: Int) {
            pos += 1
            skipWhitespace()
            if (!isAtEnd() && src[pos] == ']') {
                pos += 1
                return
            }
            while (true) {
                validateValue(depth)
                skipWhitespace()
                if (isAtEnd()) throw IllegalArgumentException("Unterminated array")
                when (src[pos]) {
                    ',' -> pos += 1
                    ']' -> {
                        pos += 1
                        return
                    }
                    else -> throw IllegalArgumentException("Expected ',' or ']'")
                }
            }
        }

        private fun validateString() {
            pos += 1 // '"'
            while (pos < src.length) {
                val ch = src[pos]
                pos += 1
                when (ch) {
                    '"' -> return
                    '\\' -> {
                        if (isAtEnd()) throw IllegalArgumentException("Unterminated escape")
                        val esc = src[pos]
                        pos += 1
                        when (esc) {
                            '"', '\\', '/', 'b', 'f', 'n', 'r', 't' -> Unit
                            'u' -> {
                                if (pos + 4 > src.length) throw IllegalArgumentException("Short unicode escape")
                                for (i in 0 until 4) {
                                    val h = src[pos + i]
                                    val isHex = h in '0'..'9' || h in 'a'..'f' || h in 'A'..'F'
                                    if (!isHex) throw IllegalArgumentException("Invalid hex")
                                }
                                pos += 4
                            }
                            else -> throw IllegalArgumentException("Invalid escape")
                        }
                    }
                    else -> if (ch.code < 0x20) throw IllegalArgumentException("Unescaped control char")
                }
            }
            throw IllegalArgumentException("Unterminated string")
        }

        private fun expectLiteral(expected: String) {
            if (!src.startsWith(expected, pos)) throw IllegalArgumentException("Expected $expected")
            pos += expected.length
        }

        private fun validateNumber() {
            if (src[pos] == '-') pos += 1
            if (isAtEnd() || !src[pos].isDigit()) throw IllegalArgumentException("Invalid number")
            if (src[pos] == '0') {
                pos += 1
            } else {
                while (!isAtEnd() && src[pos].isDigit()) pos += 1
            }
            if (!isAtEnd() && src[pos] == '.') {
                pos += 1
                if (isAtEnd() || !src[pos].isDigit()) throw IllegalArgumentException("Invalid fraction")
                while (!isAtEnd() && src[pos].isDigit()) pos += 1
            }
            if (!isAtEnd() && (src[pos] == 'e' || src[pos] == 'E')) {
                pos += 1
                if (!isAtEnd() && (src[pos] == '+' || src[pos] == '-')) pos += 1
                if (isAtEnd() || !src[pos].isDigit()) throw IllegalArgumentException("Invalid exponent")
                while (!isAtEnd() && src[pos].isDigit()) pos += 1
            }
        }
    }
}
