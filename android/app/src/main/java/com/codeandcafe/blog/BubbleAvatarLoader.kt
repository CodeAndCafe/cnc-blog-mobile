package com.codeandcafe.blog

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.util.LruCache
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.URI
import java.net.URL
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.ThreadFactory
import java.util.concurrent.atomic.AtomicInteger

/**
 * Hardened async avatar loader for Android 11+ Native Chat Bubbles.
 *
 * Security & reliability guarantees:
 * - Strictly HTTPS URLs only; rejects userInfo, oversized URLs, `.svg`/`.svgz`, loopback/private/
 *   link-local/multicast/CGNAT/metadata hosts both syntactically and after DNS resolution.
 * - Manually follows at most 2 redirects, re-validating every redirect target URL and resolved IP.
 * - Rejects non-raster MIME types (including `image/svg+xml`) and payloads exceeding 2 MB.
 * - Uses bounded 3s connect/read timeouts and a small 2-thread daemon executor so UI/WebView
 *   threads never block.
 * - Center-crops and scales into a 192x192 Android Adaptive Icon bitmap (with safe-zone inset)
 *   and caches up to 24 bitmaps in an in-memory [LruCache].
 */
object BubbleAvatarLoader {

    const val MAX_AVATAR_BYTES = 2 * 1024 * 1024
    const val CONNECT_TIMEOUT_MS = 3_000
    const val READ_TIMEOUT_MS = 3_000
    const val ADAPTIVE_ICON_SIZE_PX = 192
    const val MAX_CACHE_ENTRIES = 24
    const val MAX_URL_LENGTH = 2048
    const val MAX_REDIRECTS = 2
    const val USER_AGENT = "cnc-blog-mobile/1.0"

    private val ALLOWED_RASTER_MIMES = setOf(
        "image/jpeg",
        "image/jpg",
        "image/png",
        "image/webp",
        "image/gif",
        "image/bmp",
        "image/x-ms-bmp",
    )

    private val cacheLock = Any()
    private val bitmapCache: LruCache<String, Bitmap> by lazy {
        object : LruCache<String, Bitmap>(MAX_CACHE_ENTRIES) {}
    }

    private val inFlightLock = Any()
    private val inFlightCallbacks = HashMap<String, MutableList<(Bitmap?) -> Unit>>()

    private val executorLock = Any()
    private var executor: ExecutorService? = null

    private fun getOrCreateExecutor(): ExecutorService {
        synchronized(executorLock) {
            val current = executor
            if (current != null && !current.isShutdown && !current.isTerminated) {
                return current
            }
            val threadIndex = AtomicInteger(1)
            val created = Executors.newFixedThreadPool(
                2,
                ThreadFactory { runnable ->
                    Thread(runnable, "cnc-bubble-avatar-${threadIndex.getAndIncrement()}").apply {
                        isDaemon = true
                    }
                },
            )
            executor = created
            return created
        }
    }

    fun getCached(rawUrl: String?): Bitmap? {
        val cleanUrl = validateAvatarUrl(rawUrl) ?: return null
        return synchronized(cacheLock) {
            val cached = bitmapCache.get(cleanUrl)
            if (cached != null && !cached.isRecycled) cached else null
        }
    }

    fun clearCache() {
        synchronized(cacheLock) {
            bitmapCache.evictAll()
        }
    }

    fun shutdown() {
        synchronized(inFlightLock) {
            inFlightCallbacks.clear()
        }
        synchronized(executorLock) {
            executor?.shutdownNow()
            executor = null
        }
        clearCache()
    }

    fun loadAsync(
        rawUrl: String?,
        bgColor: Int,
        authToken: String? = null,
        onComplete: (Bitmap?) -> Unit,
    ) {
        val cleanUrl = validateAvatarUrl(rawUrl)
        if (cleanUrl == null) {
            onComplete(null)
            return
        }

        getCached(cleanUrl)?.let { cached ->
            onComplete(cached)
            return
        }

        val shouldStartDownload = synchronized(inFlightLock) {
            val existing = inFlightCallbacks[cleanUrl]
            if (existing != null) {
                existing.add(onComplete)
                false
            } else {
                inFlightCallbacks[cleanUrl] = mutableListOf(onComplete)
                true
            }
        }
        if (!shouldStartDownload) {
            return
        }

        try {
            getOrCreateExecutor().execute {
                val loaded = try {
                    downloadAndDecodeAvatar(cleanUrl, bgColor, authToken)
                } catch (_: Throwable) {
                    null
                }
                if (loaded != null && !loaded.isRecycled) {
                    synchronized(cacheLock) {
                        bitmapCache.put(cleanUrl, loaded)
                    }
                }
                val callbacks = synchronized(inFlightLock) {
                    inFlightCallbacks.remove(cleanUrl) ?: emptyList()
                }
                for (cb in callbacks) {
                    try {
                        cb(loaded)
                    } catch (_: Throwable) {
                        // Isolate caller callback errors.
                    }
                }
            }
        } catch (_: Throwable) {
            val callbacks = synchronized(inFlightLock) {
                inFlightCallbacks.remove(cleanUrl) ?: emptyList()
            }
            for (cb in callbacks) {
                try {
                    cb(null)
                } catch (_: Throwable) {
                    // Ignore callback failures during teardown.
                }
            }
        }
    }

    private fun downloadAndDecodeAvatar(
        initialUrl: String,
        bgColor: Int,
        authToken: String?,
    ): Bitmap? {
        var currentUrl = initialUrl
        var redirects = 0

        while (redirects <= MAX_REDIRECTS) {
            val validated = validateAvatarUrl(currentUrl) ?: return null
            val host = extractNormalizedHost(validated) ?: return null
            val resolved = try {
                InetAddress.getAllByName(host)
            } catch (_: Throwable) {
                return null
            }
            if (resolved.isEmpty() || resolved.any { !isPublicInetAddress(it) }) {
                return null
            }

            var connection: HttpURLConnection? = null
            try {
                connection = (URL(validated).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    instanceFollowRedirects = false
                    connectTimeout = CONNECT_TIMEOUT_MS
                    readTimeout = READ_TIMEOUT_MS
                    useCaches = true
                    doInput = true
                    setRequestProperty("User-Agent", USER_AGENT)
                    setRequestProperty("Accept", "image/jpeg,image/png,image/webp,image/gif,*/*;q=0.1")
                    if (!authToken.isNullOrBlank() && isTrustedApiUrlForAuth(validated)) {
                        setRequestProperty("Authorization", "Bearer ${authToken.trim()}")
                    }
                }

                val code = connection.responseCode
                if (code == HttpURLConnection.HTTP_MOVED_PERM ||
                    code == HttpURLConnection.HTTP_MOVED_TEMP ||
                    code == HttpURLConnection.HTTP_SEE_OTHER ||
                    code == 307 ||
                    code == 308
                ) {
                    val location = connection.getHeaderField("Location")?.trim().orEmpty()
                    if (location.isEmpty() || redirects >= MAX_REDIRECTS) {
                        return null
                    }
                    val nextUrl = try {
                        URI(validated).resolve(location).toString()
                    } catch (_: Throwable) {
                        return null
                    }
                    currentUrl = nextUrl
                    redirects += 1
                    continue
                }

                if (code != HttpURLConnection.HTTP_OK) {
                    return null
                }

                if (!isAllowedRasterContentType(connection.contentType)) {
                    return null
                }

                val contentLength = connection.contentLengthLong
                if (contentLength > MAX_AVATAR_BYTES) {
                    return null
                }

                val bytes = readBoundedBytes(connection) ?: return null
                return decodeAdaptiveAvatarBitmap(bytes, bgColor)
            } catch (_: Throwable) {
                return null
            } finally {
                try {
                    connection?.disconnect()
                } catch (_: Throwable) {
                    // Ignore disconnect cleanup errors.
                }
            }
        }
        return null
    }

    private fun readBoundedBytes(connection: HttpURLConnection): ByteArray? {
        connection.inputStream.use { input ->
            val output = ByteArrayOutputStream()
            val buffer = ByteArray(8192)
            var total = 0
            while (true) {
                val read = input.read(buffer)
                if (read == -1) break
                total += read
                if (total > MAX_AVATAR_BYTES) {
                    return null
                }
                output.write(buffer, 0, read)
            }
            return if (total > 0) output.toByteArray() else null
        }
    }

    private fun decodeAdaptiveAvatarBitmap(bytes: ByteArray, bgColor: Int): Bitmap? {
        val boundsOpts = BitmapFactory.Options().apply {
            inJustDecodeBounds = true
        }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, boundsOpts)
        if (boundsOpts.outWidth <= 0 || boundsOpts.outHeight <= 0) {
            return null
        }

        val decodeOpts = BitmapFactory.Options().apply {
            inSampleSize = computeSampleSize(
                width = boundsOpts.outWidth,
                height = boundsOpts.outHeight,
                reqSize = ADAPTIVE_ICON_SIZE_PX,
            )
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, decodeOpts) ?: return null
        return try {
            createAdaptiveAvatarBitmap(decoded, bgColor)
        } finally {
            if (!decoded.isRecycled) {
                decoded.recycle()
            }
        }
    }

    /**
     * Scales and center-crops [source] into a 192x192 adaptive-icon canvas.
     * Android adaptive icons mask the center 72/108 (~66.7%) with parallax bleed up to 108/108.
     * Drawing the cropped square at 80% (~154px centered, 19px inset) over a subtle background
     * ensures the entire face/logo fits inside the circular mask while keeping crisp edges.
     */
    internal fun createAdaptiveAvatarBitmap(source: Bitmap, bgColor: Int): Bitmap {
        val size = ADAPTIVE_ICON_SIZE_PX
        val output = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(output)
        canvas.drawColor(bgColor)

        val srcW = source.width
        val srcH = source.height
        val cropSize = minOf(srcW, srcH)
        val srcLeft = (srcW - cropSize) / 2
        val srcTop = (srcH - cropSize) / 2
        val srcRect = Rect(srcLeft, srcTop, srcLeft + cropSize, srcTop + cropSize)

        val inset = size * 0.10f
        val dstRect = RectF(inset, inset, size - inset, size - inset)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        canvas.drawBitmap(source, srcRect, dstRect, paint)
        return output
    }

    internal fun validateAvatarUrl(rawUrl: String?): String? {
        val trimmed = rawUrl?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > MAX_URL_LENGTH) {
            return null
        }
        if (trimmed.any { it.code < 0x20 || it.code == 0x7F }) {
            return null
        }
        val uri = try {
            URI(trimmed)
        } catch (_: Throwable) {
            return null
        }
        if (!"https".equals(uri.scheme, ignoreCase = true)) {
            return null
        }
        if (!uri.userInfo.isNullOrEmpty()) {
            return null
        }
        val rawHost = uri.host?.trim()?.lowercase()?.trimEnd('.').orEmpty()
        if (rawHost.isEmpty()) {
            return null
        }
        if (isBlockedHostName(rawHost)) {
            return null
        }
        if (isBlockedIpLiteral(rawHost)) {
            return null
        }
        val rawPath = uri.rawPath.orEmpty()
        val pathLower = uri.path?.lowercase().orEmpty()
        if (rawHost == "api.dicebear.com" && pathLower.endsWith("/svg") && rawPath.length >= 4) {
            val pngPath = rawPath.substring(0, rawPath.length - 4) + "/png"
            val existingQuery = uri.rawQuery.orEmpty()
            val hasSize = existingQuery.split('&').any { param ->
                param.substringBefore('=').equals("size", ignoreCase = true) &&
                    param.substringAfter('=', "").isNotEmpty()
            }
            val nextQuery = when {
                existingQuery.isEmpty() -> "size=192"
                hasSize -> existingQuery
                else -> "$existingQuery&size=192"
            }
            val portPart = if (uri.port != -1) ":${uri.port}" else ""
            return "https://$rawHost$portPart$pngPath?$nextQuery"
        }
        if (pathLower.endsWith(".svg") || pathLower.endsWith(".svgz")) {
            return null
        }
        return trimmed
    }

    internal fun extractNormalizedHost(url: String): String? {
        return try {
            val host = URI(url).host?.trim()?.lowercase()?.trimEnd('.')
            if (host.isNullOrEmpty()) null else host
        } catch (_: Throwable) {
            null
        }
    }

    internal fun isTrustedApiUrlForAuth(url: String): Boolean {
        val host = extractNormalizedHost(url) ?: return false
        val apiHost = extractNormalizedHost(BuildConfig.API_BASE_URL)
        return host == "api.codeandcafe.com" || (apiHost != null && host == apiHost)
    }

    internal fun isAllowedRasterContentType(contentType: String?): Boolean {
        val base = contentType?.substringBefore(';')?.trim()?.lowercase().orEmpty()
        if (base.isEmpty() || base == "image/svg+xml") {
            return false
        }
        return base in ALLOWED_RASTER_MIMES
    }

    internal fun computeSampleSize(width: Int, height: Int, reqSize: Int): Int {
        if (width <= 0 || height <= 0 || reqSize <= 0) {
            return 1
        }
        var sampleSize = 1
        val halfH = height / 2
        val halfW = width / 2
        while ((halfH / sampleSize) >= reqSize && (halfW / sampleSize) >= reqSize) {
            sampleSize *= 2
        }
        return sampleSize.coerceAtLeast(1)
    }

    internal fun isBlockedHostName(host: String): Boolean {
        if (host == "localhost" ||
            host.endsWith(".localhost") ||
            host.endsWith(".local") ||
            host.endsWith(".internal") ||
            host == "metadata" ||
            host == "metadata.google.internal" ||
            host == "instance-data"
        ) {
            return true
        }
        return false
    }

    internal fun isBlockedIpLiteral(rawHost: String): Boolean {
        val host = rawHost.removePrefix("[").removeSuffix("]")
        val ipv4 = parseIpv4Literal(host)
        if (ipv4 != null) {
            return !isPublicIpv4Bytes(ipv4)
        }
        // Reject any bracketed/colon IPv6 literal if it resolves to non-public or cannot be verified safely.
        if (host.contains(':')) {
            return try {
                val addr = InetAddress.getByName(host)
                !isPublicInetAddress(addr)
            } catch (_: Throwable) {
                true
            }
        }
        return false
    }

    internal fun isPublicInetAddress(addr: InetAddress): Boolean {
        if (addr.isAnyLocalAddress ||
            addr.isLoopbackAddress ||
            addr.isLinkLocalAddress ||
            addr.isSiteLocalAddress ||
            addr.isMulticastAddress
        ) {
            return false
        }
        return when (addr) {
            is Inet4Address -> isPublicIpv4Bytes(addr.address)
            is Inet6Address -> {
                val bytes = addr.address
                if (bytes.size != 16) return false
                // Reject Unique Local IPv6 addresses (fc00::/7)
                val first = bytes[0].toInt() and 0xFF
                if ((first and 0xFE) == 0xFC) return false
                // Reject IPv4-mapped IPv6 addresses (::ffff:0:0/96) pointing to private IPv4
                val isV4Mapped = (0..9).all { bytes[it].toInt() == 0 } &&
                    (bytes[10].toInt() and 0xFF) == 0xFF &&
                    (bytes[11].toInt() and 0xFF) == 0xFF
                if (isV4Mapped) {
                    val v4 = byteArrayOf(bytes[12], bytes[13], bytes[14], bytes[15])
                    return isPublicIpv4Bytes(v4)
                }
                true
            }
            else -> false
        }
    }

    private fun parseIpv4Literal(host: String): ByteArray? {
        val parts = host.split('.')
        if (parts.size != 4) return null
        val bytes = ByteArray(4)
        for (i in 0 until 4) {
            val part = parts[i]
            if (part.isEmpty() || part.length > 3 || !part.all { it.isDigit() }) {
                return null
            }
            val value = part.toIntOrNull() ?: return null
            if (value !in 0..255) return null
            bytes[i] = value.toByte()
        }
        return bytes
    }

    private fun isPublicIpv4Bytes(bytes: ByteArray): Boolean {
        if (bytes.size != 4) return false
        val b0 = bytes[0].toInt() and 0xFF
        val b1 = bytes[1].toInt() and 0xFF
        val b2 = bytes[2].toInt() and 0xFF
        return when {
            b0 == 0 -> false // 0.0.0.0/8
            b0 == 10 -> false // 10.0.0.0/8
            b0 == 100 && b1 in 64..127 -> false // 100.64.0.0/10 (CGNAT)
            b0 == 127 -> false // 127.0.0.0/8 loopback
            b0 == 169 && b1 == 254 -> false // 169.254.0.0/16 link-local & cloud metadata
            b0 == 172 && b1 in 16..31 -> false // 172.16.0.0/12
            b0 == 192 && b1 == 0 && b2 == 0 -> false // 192.0.0.0/24
            b0 == 192 && b1 == 168 -> false // 192.168.0.0/16
            b0 == 198 && (b1 == 18 || b1 == 19) -> false // 198.18.0.0/15
            b0 >= 224 -> false // multicast & reserved
            else -> true
        }
    }
}
