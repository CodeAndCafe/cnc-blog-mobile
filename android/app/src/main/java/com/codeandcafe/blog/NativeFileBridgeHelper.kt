package com.codeandcafe.blog

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.ext.SdkExtensions
import android.provider.MediaStore
import android.provider.OpenableColumns
import com.codeandcafe.blog.MiniJson.optObject
import com.codeandcafe.blog.MiniJson.optTrimmedString
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.SecureRandom
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.ThreadFactory
import java.util.concurrent.atomic.AtomicInteger

/**
 * Native Android file-transfer bridge helper shared by [MainActivity], [BubbleChatActivity],
 * and [MobileWebViewHost].
 *
 * Implements:
 * - Strict HTTPS host allowlists for uploads (`api.codeandcafe.com`) and downloads
 *   (`api.codeandcafe.com`, `s3.codeandcafe.com`, `codeandcafe.com`).
 * - Pure-Kotlin JSON request parsing, MIME filter parsing, filename sanitization, and
 *   compact JSON result serialization so logic is 100% identical in Android and JVM unit tests.
 * - Streaming `multipart/form-data` uploads using `HttpURLConnection.setChunkedStreamingMode`
 *   with a 64 KB buffer so 25 MB uploads never OOM.
 * - Authenticated `DownloadManager` enqueueing with zero extra manifest storage permissions
 *   (API 29+ public Downloads dir; API 26–28 app external Downloads dir).
 */
object NativeFileBridgeHelper {

    const val TRUSTED_API_HOST = "api.codeandcafe.com"
    val TRUSTED_DOWNLOAD_HOSTS: Set<String> = setOf(
        "api.codeandcafe.com",
        "s3.codeandcafe.com",
        "codeandcafe.com",
    )

    const val DEFAULT_FIELD_NAME = "file"
    const val DEFAULT_ACCEPT = "*/*"
    const val DEFAULT_MAX_UPLOAD_BYTES = 26_214_400L // 25 MB
    const val HARD_MAX_UPLOAD_BYTES = 52_428_800L // 50 MB hard ceiling per file
    const val MAX_MULTI_UPLOAD_FILES = 5
    const val MAX_TOTAL_UPLOAD_BYTES = 104_857_600L // 100 MB total across multi-file upload
    const val UPLOAD_CHUNK_SIZE_BYTES = 64 * 1024 // 64 KB streaming chunk
    private val secureRandom = SecureRandom()

    internal fun generateUuidV7(): UUID {
        val bytes = ByteArray(16)
        secureRandom.nextBytes(bytes)
        val ts = System.currentTimeMillis()
        bytes[0] = ((ts ushr 40) and 0xFF).toByte()
        bytes[1] = ((ts ushr 32) and 0xFF).toByte()
        bytes[2] = ((ts ushr 24) and 0xFF).toByte()
        bytes[3] = ((ts ushr 16) and 0xFF).toByte()
        bytes[4] = ((ts ushr 8) and 0xFF).toByte()
        bytes[5] = (ts and 0xFF).toByte()
        bytes[6] = ((bytes[6].toInt() and 0x0F) or 0x70).toByte()
        bytes[8] = ((bytes[8].toInt() and 0x3F) or 0x80).toByte()
        var msb = 0L
        var lsb = 0L
        for (i in 0 until 8) {
            msb = (msb shl 8) or (bytes[i].toLong() and 0xFFL)
        }
        for (i in 8 until 16) {
            lsb = (lsb shl 8) or (bytes[i].toLong() and 0xFFL)
        }
        return UUID(msb, lsb)
    }

    const val HTTP_USER_AGENT = "CodeAndCafeMobile/1.0 (Android)"

    private const val UPLOAD_CONNECT_TIMEOUT_MS = 15_000
    private const val UPLOAD_READ_TIMEOUT_MS = 120_000
    private const val MAX_RESPONSE_BODY_BYTES = 262_144 // 256 KB
    private const val MAX_PLAIN_ERROR_BODY_CHARS = 512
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

    private val ioThreadCounter = AtomicInteger(1)
    private val ioExecutor: ExecutorService = Executors.newFixedThreadPool(
        2,
        ThreadFactory { runnable ->
            Thread(runnable, "cnc-file-bridge-${ioThreadCounter.getAndIncrement()}").apply {
                isDaemon = true
            }
        },
    )

    data class FilePickAndUploadRequest(
        val requestId: String,
        val uploadUrl: String,
        val token: String?,
        val fieldName: String,
        val accept: String,
        val maxSizeBytes: Long,
        val extraFields: Map<String, String>,
    )

    data class FileDownloadRequest(
        val url: String,
        val filename: String,
        val mimeType: String?,
        val token: String?,
    )

    data class FilePickAndUploadResult(
        val requestId: String,
        val cancelled: Boolean,
        val ok: Boolean,
        val status: Int? = null,
        val error: String? = null,
        val fileName: String? = null,
        val mimeType: String? = null,
        val sizeBytes: Long? = null,
        val rawBodyJson: String? = null,
    ) {
        fun toJsonString(): String {
            val sb = StringBuilder(256)
            sb.append("{\"requestId\":\"").append(escapeJsonString(requestId)).append("\"")
            sb.append(",\"cancelled\":").append(cancelled)
            sb.append(",\"ok\":").append(ok)
            if (status != null) {
                sb.append(",\"status\":").append(status)
            }
            if (!error.isNullOrEmpty()) {
                sb.append(",\"error\":\"").append(escapeJsonString(error)).append("\"")
            }
            if (!fileName.isNullOrEmpty()) {
                sb.append(",\"fileName\":\"").append(escapeJsonString(fileName)).append("\"")
            }
            if (!mimeType.isNullOrEmpty()) {
                sb.append(",\"mimeType\":\"").append(escapeJsonString(mimeType)).append("\"")
            }
            if (sizeBytes != null) {
                sb.append(",\"sizeBytes\":").append(sizeBytes)
            }
            val bodyTrimmed = rawBodyJson?.trim().orEmpty()
            if (bodyTrimmed.isNotEmpty()) {
                if (isValidJsonContainer(bodyTrimmed)) {
                    sb.append(",\"body\":").append(bodyTrimmed)
                } else {
                    val clipped = bodyTrimmed.take(MAX_PLAIN_ERROR_BODY_CHARS)
                    sb.append(",\"body\":\"").append(escapeJsonString(clipped)).append("\"")
                }
            }
            sb.append('}')
            return sb.toString()
        }

        companion object {
            fun cancelled(requestId: String): FilePickAndUploadResult {
                return FilePickAndUploadResult(
                    requestId = requestId,
                    cancelled = true,
                    ok = false,
                )
            }

            fun failure(
                requestId: String,
                error: String,
                status: Int? = null,
                fileName: String? = null,
                mimeType: String? = null,
                sizeBytes: Long? = null,
                rawBodyJson: String? = null,
            ): FilePickAndUploadResult {
                return FilePickAndUploadResult(
                    requestId = requestId,
                    cancelled = false,
                    ok = false,
                    status = status,
                    error = error,
                    fileName = fileName,
                    mimeType = mimeType,
                    sizeBytes = sizeBytes,
                    rawBodyJson = rawBodyJson,
                )
            }
        }
    }

    private data class DocumentMetadata(
        val displayName: String?,
        val sizeBytes: Long?,
    )

    enum class PickerMode {
        PHOTO_AND_VIDEO_PICKER,
        OPEN_DOCUMENT_MEDIA_MULTI,
        OPEN_DOCUMENT_SINGLE,
    }

    data class PickerLaunchPlan(
        val mode: PickerMode,
        val mimeTypes: List<String>,
        val maxItems: Int,
        val allowMultiple: Boolean,
    )

    internal data class MultipartFileSource(
        val fileName: String,
        val mimeType: String,
        val reportedSize: Long?,
        val openStream: () -> InputStream?,
    )

    internal data class MultipartWriteSummary(
        val totalBytes: Long,
        val fileCount: Int,
        val firstFileName: String,
        val firstMimeType: String,
    )

    internal class FileTooLargeException(
        val bytesRead: Long,
        val fileName: String? = null,
        val mimeType: String? = null,
    ) : IOException("File exceeds maximum allowed size")

    internal class TotalTooLargeException(
        val totalBytesRead: Long,
        val fileName: String? = null,
        val mimeType: String? = null,
    ) : IOException("Total upload size exceeds maximum allowed size")

    internal class EmptyFileException(
        val fileName: String,
        val mimeType: String,
    ) : IOException("File is empty")

    internal class FileReadException(
        val fileName: String,
        val mimeType: String,
        val reportedSize: Long? = null,
    ) : IOException("Could not open file input stream")

    fun isTrustedUploadUrl(rawUrl: String?): Boolean {
        val uri = parseStrictHttpsUri(rawUrl) ?: return false
        val host = uri.host?.lowercase(Locale.ROOT) ?: return false
        if (host != TRUSTED_API_HOST) return false
        val path = uri.rawPath.orEmpty()
        return path.startsWith("/") && path.length > 1
    }

    fun isTrustedDownloadUrl(rawUrl: String?): Boolean {
        val uri = parseStrictHttpsUri(rawUrl) ?: return false
        val host = uri.host?.lowercase(Locale.ROOT) ?: return false
        if (host !in TRUSTED_DOWNLOAD_HOSTS) return false
        val path = uri.rawPath.orEmpty()
        return path.startsWith("/") && path.length > 1
    }

    fun isTrustedApiHost(rawUrl: String?): Boolean {
        val uri = parseStrictHttpsUri(rawUrl) ?: return false
        return uri.host?.lowercase(Locale.ROOT) == TRUSTED_API_HOST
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
            return arrayOf(DEFAULT_ACCEPT)
        }

        val resolved = LinkedHashSet<String>()
        val tokens = raw.split(',')
        for (rawToken in tokens) {
            val token = rawToken.trim().lowercase(Locale.ROOT)
            if (token.isEmpty()) continue
            if (token == "*" || token == "*/*") {
                return arrayOf(DEFAULT_ACCEPT)
            }
            if (token.startsWith(".")) {
                val mapped = EXTENSION_TO_MIME[token]
                if (mapped != null) {
                    resolved.add(mapped)
                } else {
                    // Do not lock out unknown extensions in the Android document picker.
                    return arrayOf(DEFAULT_ACCEPT)
                }
            } else if (MIME_PATTERN_REGEX.matches(token)) {
                resolved.add(token)
            }
        }
        return if (resolved.isEmpty()) arrayOf(DEFAULT_ACCEPT) else resolved.toTypedArray()
    }

    fun parseAcceptTypesFromArray(acceptTypes: Array<String>?): Array<String> {
        if (acceptTypes.isNullOrEmpty()) return arrayOf(DEFAULT_ACCEPT)
        val joined = acceptTypes.asSequence()
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .joinToString(",")
        return parseAcceptToMimeTypes(joined)
    }

    // Returns true when accept strictly targets Photos and Videos (for example image/*,video/*)
    // without general wildcard or non-media document types.
    fun isPhotoAndVideoAccept(accept: String?): Boolean {
        val mimes = parseAcceptToMimeTypes(accept)
        if (mimes.isEmpty()) return false
        var hasImage = false
        var hasVideo = false
        for (mime in mimes) {
            val lower = mime.lowercase(Locale.ROOT)
            if (lower == DEFAULT_ACCEPT) return false
            when {
                lower.startsWith("image/") -> hasImage = true
                lower.startsWith("video/") -> hasVideo = true
                else -> return false
            }
        }
        return hasImage && hasVideo
    }

    fun isPhotoPickerSupported(sdkInt: Int, rExtensionVersion: Int = 0): Boolean {
        return sdkInt >= Build.VERSION_CODES.TIRAMISU ||
            (sdkInt >= Build.VERSION_CODES.R && rExtensionVersion >= 2)
    }

    fun resolvePickerLaunchPlan(
        accept: String?,
        sdkInt: Int,
        rExtensionVersion: Int = 0,
        photoPickerActivityAvailable: Boolean = true,
    ): PickerLaunchPlan {
        if (isPhotoAndVideoAccept(accept)) {
            val mediaMimes = listOf("image/*", "video/*")
            return if (isPhotoPickerSupported(sdkInt, rExtensionVersion) && photoPickerActivityAvailable) {
                PickerLaunchPlan(
                    mode = PickerMode.PHOTO_AND_VIDEO_PICKER,
                    mimeTypes = mediaMimes,
                    maxItems = MAX_MULTI_UPLOAD_FILES,
                    allowMultiple = true,
                )
            } else {
                PickerLaunchPlan(
                    mode = PickerMode.OPEN_DOCUMENT_MEDIA_MULTI,
                    mimeTypes = mediaMimes,
                    maxItems = MAX_MULTI_UPLOAD_FILES,
                    allowMultiple = true,
                )
            }
        }
        return PickerLaunchPlan(
            mode = PickerMode.OPEN_DOCUMENT_SINGLE,
            mimeTypes = parseAcceptToMimeTypes(accept).toList(),
            maxItems = 1,
            allowMultiple = false,
        )
    }

    internal fun <T> capAndDeduplicatePicked(
        items: List<T>,
        maxItems: Int = MAX_MULTI_UPLOAD_FILES,
    ): List<T> {
        if (items.isEmpty() || maxItems <= 0) return emptyList()
        val seen = LinkedHashSet<T>()
        for (item in items) {
            if (seen.size >= maxItems) break
            seen.add(item)
        }
        return seen.toList()
    }

    private fun readRExtensionVersion(): Int {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                SdkExtensions.getExtensionVersion(Build.VERSION_CODES.R)
            } catch (_: Throwable) {
                0
            }
        } else {
            0
        }
    }

    fun buildOpenDocumentFallbackIntent(request: FilePickAndUploadRequest): Intent {
        val isMediaMulti = isPhotoAndVideoAccept(request.accept)
        val mimeTypes = if (isMediaMulti) {
            arrayOf("image/*", "video/*")
        } else {
            parseAcceptToMimeTypes(request.accept)
        }
        return Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = DEFAULT_ACCEPT
            putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes)
            if (isMediaMulti) {
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            }
        }
    }

    @SuppressLint("InlinedApi")
    fun buildPickerIntent(context: Context, request: FilePickAndUploadRequest): Intent {
        val sdkInt = Build.VERSION.SDK_INT
        val rExt = readRExtensionVersion()
        val photoPickerIntent = Intent(MediaStore.ACTION_PICK_IMAGES)
        val canResolvePhotoPicker = isPhotoPickerSupported(sdkInt, rExt) && try {
            photoPickerIntent.resolveActivity(context.packageManager) != null
        } catch (_: Throwable) {
            false
        }
        val plan = resolvePickerLaunchPlan(
            accept = request.accept,
            sdkInt = sdkInt,
            rExtensionVersion = rExt,
            photoPickerActivityAvailable = canResolvePhotoPicker,
        )
        return when (plan.mode) {
            PickerMode.PHOTO_AND_VIDEO_PICKER -> {
                val maxLimit = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    try {
                        minOf(plan.maxItems, MediaStore.getPickImagesMaxLimit()).coerceAtLeast(1)
                    } catch (_: Throwable) {
                        plan.maxItems
                    }
                } else {
                    plan.maxItems
                }
                // Leaving intent.type unset on ACTION_PICK_IMAGES displays both Photos and Videos.
                photoPickerIntent.apply {
                    if (maxLimit > 1) {
                        putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, maxLimit)
                    }
                }
            }
            PickerMode.OPEN_DOCUMENT_MEDIA_MULTI -> {
                Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = DEFAULT_ACCEPT
                    putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/*", "video/*"))
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }
            }
            PickerMode.OPEN_DOCUMENT_SINGLE -> {
                Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = DEFAULT_ACCEPT
                    putExtra(Intent.EXTRA_MIME_TYPES, plan.mimeTypes.toTypedArray())
                }
            }
        }
    }

    fun extractPickedUris(data: Intent?, maxItems: Int = MAX_MULTI_UPLOAD_FILES): List<Uri> {
        if (data == null) return emptyList()
        val collected = ArrayList<Uri>()
        val clip = data.clipData
        if (clip != null && clip.itemCount > 0) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { collected.add(it) }
            }
        } else {
            data.data?.let { collected.add(it) }
        }
        return capAndDeduplicatePicked(collected, maxItems)
    }

    fun parsePickAndUploadRequest(requestJson: String?): FilePickAndUploadRequest? {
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
            DEFAULT_FIELD_NAME
        }

        val accept = root.optTrimmedString("accept").ifEmpty { DEFAULT_ACCEPT }

        val rawMaxSize = (root["maxSizeBytes"] as? Number)?.toLong()
        val maxSizeBytes = if (rawMaxSize != null && rawMaxSize > 0L) {
            rawMaxSize.coerceIn(1L, HARD_MAX_UPLOAD_BYTES)
        } else {
            DEFAULT_MAX_UPLOAD_BYTES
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

        return FilePickAndUploadRequest(
            requestId = requestId,
            uploadUrl = uploadUrl,
            token = token,
            fieldName = fieldName,
            accept = accept,
            maxSizeBytes = maxSizeBytes,
            extraFields = extraFields,
        )
    }

    fun parseDownloadRequest(requestJson: String?): FileDownloadRequest? {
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
        val mimeType = rawMime.takeIf { it.isNotEmpty() && MIME_PATTERN_REGEX.matches(it) && !it.endsWith("/*") }

        val token = sanitizeHeaderValue(root.optTrimmedString("token")).takeIf { it.isNotEmpty() }

        return FileDownloadRequest(
            url = url,
            filename = filename,
            mimeType = mimeType,
            token = token,
        )
    }

    internal fun shouldUsePublicDownloadsDir(sdkInt: Int): Boolean {
        return sdkInt >= Build.VERSION_CODES.Q
    }

    internal fun resolveDownloadAuthHeader(url: String, requestToken: String?, fallbackApiToken: String?): String? {
        if (!isTrustedApiHost(url)) return null
        val token = sanitizeHeaderValue(requestToken.orEmpty())
            .ifEmpty { sanitizeHeaderValue(fallbackApiToken.orEmpty()) }
        return if (token.isNotEmpty()) "Bearer $token" else null
    }

    internal fun sanitizeMultipartHeaderToken(raw: String): String {
        val out = StringBuilder(raw.length)
        for (ch in raw) {
            if (ch.code >= 0x20 && ch.code != 0x7F && ch != '"' && ch != '\\') {
                out.append(ch)
            }
        }
        return out.toString()
    }

    internal fun guessMimeTypeFromFileName(fileName: String?): String? {
        val clean = fileName?.trim()?.lowercase(Locale.ROOT).orEmpty()
        val dotIndex = clean.lastIndexOf('.')
        if (dotIndex < 0) return null
        val ext = clean.substring(dotIndex)
        return EXTENSION_TO_MIME[ext]
    }

    internal fun resolveUploadMimeType(rawMime: String?, safeFileName: String): String {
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

    /**
     * Enqueues a trusted HTTPS file download via Android [DownloadManager].
     * Uses public `Downloads` on API 29+ (scoped storage, zero permissions) and app-scoped
     * external `Downloads` on API 26–28 (zero extra manifest permissions).
     */
    fun enqueueDownload(
        context: Context,
        request: FileDownloadRequest,
        fallbackApiToken: String? = null,
    ): Boolean {
        if (!isTrustedDownloadUrl(request.url)) return false
        val appContext = context.applicationContext
        val downloadManager =
            appContext.getSystemService(Context.DOWNLOAD_SERVICE) as? DownloadManager ?: return false

        val safeName = sanitizeFileName(
            request.filename,
            fallback = extractFallbackFileNameFromUrl(request.url),
        )

        return try {
            val dmRequest = DownloadManager.Request(Uri.parse(request.url)).apply {
                setTitle(safeName)
                setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                setAllowedOverMetered(true)
                setAllowedOverRoaming(true)
                addRequestHeader("User-Agent", HTTP_USER_AGENT)
                request.mimeType?.takeIf { it.isNotBlank() }?.let { setMimeType(it) }

                resolveDownloadAuthHeader(
                    url = request.url,
                    requestToken = request.token,
                    fallbackApiToken = fallbackApiToken,
                )?.let { authHeader ->
                    addRequestHeader("Authorization", authHeader)
                }

                if (shouldUsePublicDownloadsDir(Build.VERSION.SDK_INT)) {
                    setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeName)
                } else {
                    setDestinationInExternalFilesDir(appContext, Environment.DIRECTORY_DOWNLOADS, safeName)
                }
            }
            downloadManager.enqueue(dmRequest)
            true
        } catch (_: Throwable) {
            false
        }
    }

    fun enqueueDownloadFromJson(
        context: Context,
        requestJson: String?,
        fallbackApiToken: String? = null,
    ): Boolean {
        val parsed = parseDownloadRequest(requestJson) ?: return false
        return enqueueDownload(context, parsed, fallbackApiToken)
    }

    fun enqueueDownloadAsync(
        context: Context,
        request: FileDownloadRequest,
        fallbackApiToken: String? = null,
    ) {
        val appContext = context.applicationContext
        ioExecutor.execute {
            enqueueDownload(appContext, request, fallbackApiToken)
        }
    }

    /**
     * Streams one or more picked document/media URIs (up to [MAX_MULTI_UPLOAD_FILES]) to the
     * trusted API upload endpoint in a single chunked multipart POST on a background I/O thread
     * and invokes [onComplete] with a compact [FilePickAndUploadResult].
     */
    fun uploadDocumentsAsync(
        context: Context,
        uris: List<Uri>,
        request: FilePickAndUploadRequest,
        fallbackApiToken: String? = null,
        onComplete: (FilePickAndUploadResult) -> Unit,
    ) {
        val appContext = context.applicationContext
        ioExecutor.execute {
            val result = uploadDocumentsStreaming(appContext, uris, request, fallbackApiToken)
            onComplete(result)
        }
    }

    fun uploadDocumentAsync(
        context: Context,
        uri: Uri,
        request: FilePickAndUploadRequest,
        fallbackApiToken: String? = null,
        onComplete: (FilePickAndUploadResult) -> Unit,
    ) {
        uploadDocumentsAsync(context, listOf(uri), request, fallbackApiToken, onComplete)
    }

    internal fun uploadDocumentStreaming(
        context: Context,
        uri: Uri,
        request: FilePickAndUploadRequest,
        fallbackApiToken: String? = null,
    ): FilePickAndUploadResult {
        return uploadDocumentsStreaming(context, listOf(uri), request, fallbackApiToken)
    }

    internal fun validateMultipartSources(
        sources: List<MultipartFileSource>,
        maxPerFileBytes: Long,
        maxTotalBytes: Long = MAX_TOTAL_UPLOAD_BYTES,
    ): Pair<String, MultipartFileSource?>? {
        if (sources.isEmpty()) {
            return "empty_file" to null
        }
        var knownTotalBytes = 0L
        for (source in sources) {
            val reportedSize = source.reportedSize ?: continue
            if (reportedSize == 0L) {
                return "empty_file" to source
            }
            if (reportedSize > maxPerFileBytes) {
                return "file_too_large" to source
            }
            knownTotalBytes += reportedSize
            if (knownTotalBytes > maxTotalBytes) {
                return "total_too_large" to source
            }
        }
        return null
    }

    internal fun writeMultipartRequestBody(
        out: OutputStream,
        boundary: String,
        extraFields: Map<String, String>,
        fieldName: String,
        sources: List<MultipartFileSource>,
        maxPerFileBytes: Long,
        maxTotalBytes: Long = MAX_TOTAL_UPLOAD_BYTES,
    ): MultipartWriteSummary {
        if (sources.isEmpty()) {
            throw EmptyFileException("upload.bin", "application/octet-stream")
        }
        writeMultipartExtraFields(out, boundary, extraFields)

        val buffer = ByteArray(UPLOAD_CHUNK_SIZE_BYTES)
        var totalBytesAll = 0L
        val first = sources[0]

        for (source in sources) {
            val stream = try {
                source.openStream()
            } catch (_: Throwable) {
                null
            } ?: throw FileReadException(source.fileName, source.mimeType, source.reportedSize)

            stream.use { input ->
                val firstRead = input.read(buffer)
                if (firstRead <= 0) {
                    throw EmptyFileException(source.fileName, source.mimeType)
                }
                var fileBytes = firstRead.toLong()
                if (fileBytes > maxPerFileBytes) {
                    throw FileTooLargeException(fileBytes, source.fileName, source.mimeType)
                }
                totalBytesAll += fileBytes
                if (totalBytesAll > maxTotalBytes) {
                    throw TotalTooLargeException(totalBytesAll, source.fileName, source.mimeType)
                }

                writeMultipartFileHeader(
                    out = out,
                    boundary = boundary,
                    fieldName = fieldName,
                    fileName = source.fileName,
                    mimeType = source.mimeType,
                )
                out.write(buffer, 0, firstRead)

                while (true) {
                    val bytesRead = input.read(buffer)
                    if (bytesRead == -1) break
                    if (bytesRead == 0) continue
                    fileBytes += bytesRead.toLong()
                    if (fileBytes > maxPerFileBytes) {
                        throw FileTooLargeException(fileBytes, source.fileName, source.mimeType)
                    }
                    totalBytesAll += bytesRead.toLong()
                    if (totalBytesAll > maxTotalBytes) {
                        throw TotalTooLargeException(totalBytesAll, source.fileName, source.mimeType)
                    }
                    out.write(buffer, 0, bytesRead)
                }
                out.write("\r\n".toByteArray(StandardCharsets.UTF_8))
            }
        }

        out.write("--$boundary--\r\n".toByteArray(StandardCharsets.UTF_8))
        out.flush()
        return MultipartWriteSummary(
            totalBytes = totalBytesAll,
            fileCount = sources.size,
            firstFileName = first.fileName,
            firstMimeType = first.mimeType,
        )
    }

    internal fun uploadDocumentsStreaming(
        context: Context,
        uris: List<Uri>,
        request: FilePickAndUploadRequest,
        fallbackApiToken: String? = null,
    ): FilePickAndUploadResult {
        if (!isTrustedUploadUrl(request.uploadUrl)) {
            return FilePickAndUploadResult.failure(request.requestId, "invalid_url")
        }

        val cappedUris = capAndDeduplicatePicked(uris, MAX_MULTI_UPLOAD_FILES)
        if (cappedUris.isEmpty()) {
            return FilePickAndUploadResult.cancelled(request.requestId)
        }

        val resolver = context.contentResolver
        val sources = cappedUris.map { uri ->
            val metadata = queryDocumentMetadata(context, uri)
            val rawMime = try {
                resolver.getType(uri)?.trim()?.takeIf { it.isNotEmpty() }
            } catch (_: Throwable) {
                null
            }
            val safeFileName = sanitizeFileName(
                metadata.displayName,
                fallback = defaultFileNameForMime(rawMime),
            )
            val effectiveMime = resolveUploadMimeType(rawMime, safeFileName)
            MultipartFileSource(
                fileName = safeFileName,
                mimeType = effectiveMime,
                reportedSize = metadata.sizeBytes,
                openStream = { resolver.openInputStream(uri) },
            )
        }

        val precheckError = validateMultipartSources(
            sources = sources,
            maxPerFileBytes = request.maxSizeBytes,
            maxTotalBytes = MAX_TOTAL_UPLOAD_BYTES,
        )
        if (precheckError != null) {
            val (errCode, culprit) = precheckError
            return FilePickAndUploadResult.failure(
                requestId = request.requestId,
                error = errCode,
                fileName = culprit?.fileName,
                mimeType = culprit?.mimeType,
                sizeBytes = culprit?.reportedSize,
            )
        }

        // Pre-validate that every URI opens and has at least 1 byte before establishing the HTTP stream
        // so empty or unreadable files fail fast without sending a partial multipart body.
        val firstSource = sources[0]
        var connection: HttpURLConnection? = null
        var summary: MultipartWriteSummary? = null
        return try {
            val boundary = "----CncBlogBoundary${generateUuidV7().toString().replace("-", "")}"
            val effectiveToken = sanitizeHeaderValue(request.token.orEmpty())
                .ifEmpty { sanitizeHeaderValue(fallbackApiToken.orEmpty()) }

            connection = (URL(request.uploadUrl).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                doInput = true
                useCaches = false
                instanceFollowRedirects = false
                connectTimeout = UPLOAD_CONNECT_TIMEOUT_MS
                readTimeout = UPLOAD_READ_TIMEOUT_MS
                setChunkedStreamingMode(UPLOAD_CHUNK_SIZE_BYTES)
                setRequestProperty("User-Agent", HTTP_USER_AGENT)
                setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Connection", "close")
                if (effectiveToken.isNotEmpty()) {
                    setRequestProperty("Authorization", "Bearer $effectiveToken")
                }
            }

            val activeConn = connection!!
            BufferedOutputStream(activeConn.outputStream, UPLOAD_CHUNK_SIZE_BYTES).use { out ->
                summary = writeMultipartRequestBody(
                    out = out,
                    boundary = boundary,
                    extraFields = request.extraFields,
                    fieldName = request.fieldName,
                    sources = sources,
                    maxPerFileBytes = request.maxSizeBytes,
                    maxTotalBytes = MAX_TOTAL_UPLOAD_BYTES,
                )
            }

            val statusCode = activeConn.responseCode
            val responseStream = try {
                if (statusCode in 200..299) {
                    activeConn.inputStream
                } else {
                    activeConn.errorStream ?: activeConn.inputStream
                }
            } catch (_: Throwable) {
                activeConn.errorStream
            }
            val responseBody = readBoundedUtf8(responseStream, MAX_RESPONSE_BODY_BYTES)
            val ok = statusCode in 200..299
            val errorCode = if (ok) null else mapHttpErrorCode(statusCode)

            FilePickAndUploadResult(
                requestId = request.requestId,
                cancelled = false,
                ok = ok,
                status = statusCode,
                error = errorCode,
                fileName = summary?.firstFileName ?: firstSource.fileName,
                mimeType = summary?.firstMimeType ?: firstSource.mimeType,
                sizeBytes = summary?.totalBytes,
                rawBodyJson = responseBody.takeIf { it.isNotBlank() },
            )
        } catch (empty: EmptyFileException) {
            FilePickAndUploadResult.failure(
                requestId = request.requestId,
                error = "empty_file",
                fileName = empty.fileName,
                mimeType = empty.mimeType,
                sizeBytes = 0L,
            )
        } catch (tooLarge: FileTooLargeException) {
            FilePickAndUploadResult.failure(
                requestId = request.requestId,
                error = "file_too_large",
                fileName = tooLarge.fileName ?: firstSource.fileName,
                mimeType = tooLarge.mimeType ?: firstSource.mimeType,
                sizeBytes = tooLarge.bytesRead,
            )
        } catch (totalLarge: TotalTooLargeException) {
            FilePickAndUploadResult.failure(
                requestId = request.requestId,
                error = "total_too_large",
                fileName = totalLarge.fileName ?: firstSource.fileName,
                mimeType = totalLarge.mimeType ?: firstSource.mimeType,
                sizeBytes = totalLarge.totalBytesRead,
            )
        } catch (readErr: FileReadException) {
            FilePickAndUploadResult.failure(
                requestId = request.requestId,
                error = "file_read_error",
                fileName = readErr.fileName,
                mimeType = readErr.mimeType,
                sizeBytes = readErr.reportedSize,
            )
        } catch (_: SecurityException) {
            FilePickAndUploadResult.failure(
                requestId = request.requestId,
                error = "file_read_error",
                fileName = firstSource.fileName,
                mimeType = firstSource.mimeType,
                sizeBytes = summary?.totalBytes ?: firstSource.reportedSize,
            )
        } catch (_: Throwable) {
            FilePickAndUploadResult.failure(
                requestId = request.requestId,
                error = "network_error",
                fileName = firstSource.fileName,
                mimeType = firstSource.mimeType,
                sizeBytes = summary?.totalBytes ?: firstSource.reportedSize,
            )
        } finally {
            try {
                connection?.disconnect()
            } catch (_: Throwable) {
                // Ignore disconnect cleanup errors.
            }
        }
    }

    private fun queryDocumentMetadata(context: Context, uri: Uri): DocumentMetadata {
        return try {
            val projection = arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
            context.contentResolver.query(uri, projection, null, null, null)?.use { cursor ->
                if (!cursor.moveToFirst()) {
                    DocumentMetadata(displayName = null, sizeBytes = null)
                } else {
                    val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
                    val name = if (nameIndex >= 0 && !cursor.isNull(nameIndex)) {
                        cursor.getString(nameIndex)
                    } else {
                        null
                    }
                    val size = if (sizeIndex >= 0 && !cursor.isNull(sizeIndex)) {
                        cursor.getLong(sizeIndex).takeIf { it >= 0L }
                    } else {
                        null
                    }
                    DocumentMetadata(displayName = name, sizeBytes = size)
                }
            } ?: DocumentMetadata(displayName = null, sizeBytes = null)
        } catch (_: Throwable) {
            DocumentMetadata(displayName = null, sizeBytes = null)
        }
    }

    private fun writeMultipartExtraFields(
        out: OutputStream,
        boundary: String,
        extraFields: Map<String, String>,
    ) {
        if (extraFields.isEmpty()) return
        for ((key, value) in extraFields) {
            val safeKey = sanitizeMultipartHeaderToken(key)
            if (safeKey.isEmpty()) continue
            val partHeader = StringBuilder(128)
                .append("--").append(boundary).append("\r\n")
                .append("Content-Disposition: form-data; name=\"").append(safeKey).append("\"\r\n")
                .append("Content-Type: text/plain; charset=UTF-8\r\n\r\n")
                .toString()
            out.write(partHeader.toByteArray(StandardCharsets.UTF_8))
            out.write(value.toByteArray(StandardCharsets.UTF_8))
            out.write("\r\n".toByteArray(StandardCharsets.UTF_8))
        }
    }

    private fun writeMultipartFileHeader(
        out: OutputStream,
        boundary: String,
        fieldName: String,
        fileName: String,
        mimeType: String,
    ) {
        val safeField = sanitizeMultipartHeaderToken(fieldName).ifEmpty { DEFAULT_FIELD_NAME }
        val safeName = sanitizeMultipartHeaderToken(fileName).ifEmpty { "upload" }
        val safeMime = sanitizeHeaderValue(mimeType).ifEmpty { "application/octet-stream" }
        val header = StringBuilder(256)
            .append("--").append(boundary).append("\r\n")
            .append("Content-Disposition: form-data; name=\"").append(safeField)
            .append("\"; filename=\"").append(safeName).append("\"\r\n")
            .append("Content-Type: ").append(safeMime).append("\r\n\r\n")
            .toString()
        out.write(header.toByteArray(StandardCharsets.UTF_8))
    }

    private fun readBoundedUtf8(stream: InputStream?, maxBytes: Int): String {
        if (stream == null) return ""
        return try {
            stream.use { input ->
                val out = ByteArrayOutputStream()
                val buf = ByteArray(4_096)
                var remaining = maxBytes
                while (remaining > 0) {
                    val toRead = minOf(buf.size, remaining)
                    val n = input.read(buf, 0, toRead)
                    if (n <= 0) break
                    out.write(buf, 0, n)
                    remaining -= n
                }
                out.toString(StandardCharsets.UTF_8.name())
            }
        } catch (_: Throwable) {
            ""
        }
    }

    internal fun mapHttpErrorCode(statusCode: Int): String {
        return when (statusCode) {
            413 -> "file_too_large"
            401, 403 -> "unauthorized"
            400 -> "bad_request"
            else -> "http_$statusCode"
        }
    }

    private fun defaultFileNameForMime(mimeType: String?): String {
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

    private fun sanitizeHeaderValue(raw: String): String {
        if (raw.isEmpty()) return ""
        val sb = StringBuilder(raw.length)
        for (ch in raw.trim()) {
            if (ch.code >= 0x20 && ch.code != 0x7F) {
                sb.append(ch)
            }
        }
        return sb.toString()
    }

    internal fun escapeJsonString(input: String): String {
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
    internal fun isValidJsonContainer(raw: String): Boolean {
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
