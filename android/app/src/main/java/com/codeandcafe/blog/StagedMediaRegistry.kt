package com.codeandcafe.blog

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.util.Base64
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Thread-safe registry for staged pre-send media previews and cancellable in-flight uploads.
 * Pure-Kotlin state and JSON serialization allow direct JVM JUnit verification without Android
 * framework dependencies, while Android thumbnail extraction degrades safely on decode errors.
 */
object StagedMediaRegistry {

    const val MAX_STAGED_ENTRIES = 24
    const val PREVIEW_MAX_EDGE_PX = 180
    const val PREVIEW_JPEG_QUALITY = 72
    const val PROGRESS_MIN_DELTA_PERCENT = 2
    const val PROGRESS_MIN_INTERVAL_MS = 60L

    data class StagedMediaItem(
        val stageId: String,
        val uri: Uri?,
        val fileName: String,
        val mimeType: String,
        val sizeBytes: Long,
        val kind: String,
        val previewUrl: String? = null,
        val width: Int? = null,
        val height: Int? = null,
        val durationMs: Long? = null,
        val createdAtMs: Long = System.currentTimeMillis(),
    ) {
        fun toJsonObjectString(): String {
            val sb = StringBuilder(256)
            sb.append("{\"stageId\":\"").append(FileBridgeParsersAndValidators.escapeJsonString(stageId)).append('"')
            sb.append(",\"fileName\":\"").append(FileBridgeParsersAndValidators.escapeJsonString(fileName)).append('"')
            sb.append(",\"mimeType\":\"").append(FileBridgeParsersAndValidators.escapeJsonString(mimeType)).append('"')
            sb.append(",\"sizeBytes\":").append(sizeBytes.coerceAtLeast(0L))
            sb.append(",\"kind\":\"").append(FileBridgeParsersAndValidators.escapeJsonString(kind)).append('"')
            if (!previewUrl.isNullOrEmpty()) {
                sb.append(",\"previewUrl\":\"").append(FileBridgeParsersAndValidators.escapeJsonString(previewUrl)).append('"')
            }
            if (width != null && width > 0) {
                sb.append(",\"width\":").append(width)
            }
            if (height != null && height > 0) {
                sb.append(",\"height\":").append(height)
            }
            if (durationMs != null && durationMs > 0L) {
                sb.append(",\"durationMs\":").append(durationMs)
            }
            sb.append('}')
            return sb.toString()
        }
    }

    data class StageMediaPickRequest(
        val requestId: String,
        val accept: String,
        val maxFiles: Int,
        val maxSizeBytes: Long,
    )

    data class UploadStagedMediaRequest(
        val requestId: String,
        val stageIds: List<String>,
        val uploadUrl: String,
        val token: String?,
        val fieldName: String,
        val maxSizeBytes: Long,
        val extraFields: Map<String, String>,
    )

    data class StageMediaPickResult(
        val requestId: String,
        val cancelled: Boolean,
        val ok: Boolean,
        val error: String? = null,
        val items: List<StagedMediaItem> = emptyList(),
    ) {
        fun toJsonString(): String {
            val sb = StringBuilder(256)
            sb.append("{\"requestId\":\"").append(FileBridgeParsersAndValidators.escapeJsonString(requestId)).append('"')
            sb.append(",\"cancelled\":").append(cancelled)
            sb.append(",\"ok\":").append(ok)
            if (!error.isNullOrEmpty()) {
                sb.append(",\"error\":\"").append(FileBridgeParsersAndValidators.escapeJsonString(error)).append('"')
            }
            if (items.isNotEmpty()) {
                sb.append(",\"items\":[")
                for (i in items.indices) {
                    if (i > 0) sb.append(',')
                    sb.append(items[i].toJsonObjectString())
                }
                sb.append(']')
            }
            sb.append('}')
            return sb.toString()
        }

        companion object {
            fun cancelled(requestId: String): StageMediaPickResult =
                StageMediaPickResult(requestId = requestId, cancelled = true, ok = false)

            fun failure(requestId: String, error: String): StageMediaPickResult =
                StageMediaPickResult(requestId = requestId, cancelled = false, ok = false, error = error)
        }
    }

    data class UploadProgressPayload(
        val requestId: String,
        val loadedBytes: Long,
        val totalBytes: Long,
        val percent: Int,
        val stageId: String? = null,
        val fileIndex: Int? = null,
        val fileCount: Int? = null,
    ) {
        fun toJsonString(): String {
            val sb = StringBuilder(160)
            sb.append("{\"requestId\":\"").append(FileBridgeParsersAndValidators.escapeJsonString(requestId)).append('"')
            sb.append(",\"loadedBytes\":").append(loadedBytes.coerceAtLeast(0L))
            sb.append(",\"totalBytes\":").append(totalBytes.coerceAtLeast(0L))
            sb.append(",\"percent\":").append(percent.coerceIn(0, 100))
            if (!stageId.isNullOrEmpty()) {
                sb.append(",\"stageId\":\"").append(FileBridgeParsersAndValidators.escapeJsonString(stageId)).append('"')
            }
            if (fileIndex != null && fileIndex >= 0) {
                sb.append(",\"fileIndex\":").append(fileIndex)
            }
            if (fileCount != null && fileCount > 0) {
                sb.append(",\"fileCount\":").append(fileCount)
            }
            sb.append('}')
            return sb.toString()
        }
    }

    internal data class PreviewMetadata(
        val previewUrl: String? = null,
        val width: Int? = null,
        val height: Int? = null,
        val durationMs: Long? = null,
    )

    internal class ActiveUploadHandle {
        val cancelled = AtomicBoolean(false)
        val connection = AtomicReference<HttpURLConnection?>(null)
        val onCancelCallback = AtomicReference<(() -> Unit)?>(null)
    }

    private val stagedItems = ConcurrentHashMap<String, StagedMediaItem>()
    private val activeUploads = ConcurrentHashMap<String, ActiveUploadHandle>()

    fun classifyMediaKind(mimeType: String?, fileName: String?): String {
        val resolved = FileBridgeParsersAndValidators.resolveUploadMimeType(
            rawMime = mimeType,
            safeFileName = fileName.orEmpty(),
        ).lowercase(Locale.ROOT)
        return when {
            resolved.startsWith("image/") -> "image"
            resolved.startsWith("video/") -> "video"
            else -> "file"
        }
    }

    fun computeUploadProgressPercent(loadedBytes: Long, totalBytes: Long): Int {
        if (loadedBytes <= 0L) return 0
        if (totalBytes <= 0L) return 0
        val raw = ((loadedBytes.toDouble() / totalBytes.toDouble()) * 100.0).roundToInt()
        return raw.coerceIn(0, 100)
    }

    fun shouldEmitProgressUpdate(
        lastPercent: Int,
        nextPercent: Int,
        lastEmitMs: Long,
        nowMs: Long,
    ): Boolean {
        val clampedNext = nextPercent.coerceIn(0, 100)
        if (lastPercent < 0) return true
        if (clampedNext == 100 && lastPercent < 100) return true
        if (clampedNext == lastPercent) return false
        if (clampedNext - lastPercent >= PROGRESS_MIN_DELTA_PERCENT) return true
        return (nowMs - lastEmitMs) >= PROGRESS_MIN_INTERVAL_MS
    }

    fun registerStaged(item: StagedMediaItem): StagedMediaItem {
        if (stagedItems.size >= MAX_STAGED_ENTRIES) {
            val oldestKey = stagedItems.entries
                .minByOrNull { it.value.createdAtMs }
                ?.key
            if (oldestKey != null) {
                stagedItems.remove(oldestKey)
            }
        }
        stagedItems[item.stageId] = item
        return item
    }

    fun resolveStaged(stageIds: List<String>): List<StagedMediaItem> {
        if (stageIds.isEmpty()) return emptyList()
        val resolved = ArrayList<StagedMediaItem>(stageIds.size)
        val seen = HashSet<String>()
        for (rawId in stageIds) {
            val id = rawId.trim()
            if (id.isEmpty() || !seen.add(id)) continue
            stagedItems[id]?.let { resolved.add(it) }
        }
        return resolved
    }

    fun discardStaged(stageIds: List<String>): Int {
        var removed = 0
        for (rawId in stageIds) {
            val id = rawId.trim()
            if (id.isNotEmpty() && stagedItems.remove(id) != null) {
                removed += 1
            }
        }
        return removed
    }

    fun stagedCount(): Int = stagedItems.size

    internal fun registerActiveUpload(requestId: String, onCancel: (() -> Unit)? = null): ActiveUploadHandle {
        val handle = ActiveUploadHandle()
        handle.onCancelCallback.set(onCancel)
        activeUploads[requestId] = handle
        return handle
    }

    fun attachConnection(requestId: String, conn: HttpURLConnection) {
        val handle = activeUploads[requestId] ?: return
        handle.connection.set(conn)
        if (handle.cancelled.get()) {
            try {
                conn.disconnect()
            } catch (_: Throwable) {
                // Ignore disconnect errors during cancellation.
            }
        }
    }

    fun isUploadCancelled(requestId: String): Boolean {
        return activeUploads[requestId]?.cancelled?.get() == true
    }

    fun cancelUpload(requestId: String): Boolean {
        val cleanId = requestId.trim()
        if (cleanId.isEmpty()) return false
        val handle = activeUploads[cleanId] ?: return false
        val firstCancel = handle.cancelled.compareAndSet(false, true)
        handle.connection.getAndSet(null)?.let { conn ->
            try {
                conn.disconnect()
            } catch (_: Throwable) {
                // Ignore disconnect errors during cancellation.
            }
        }
        handle.onCancelCallback.getAndSet(null)?.let { cb ->
            try {
                cb()
            } catch (_: Throwable) {
                // Ignore callback errors during cancellation.
            }
        }
        return firstCancel || handle.cancelled.get()
    }

    fun completeUpload(requestId: String) {
        activeUploads.remove(requestId)
    }

    fun hasActiveUpload(requestId: String): Boolean = activeUploads.containsKey(requestId)

    internal fun clearAllForTest() {
        stagedItems.clear()
        activeUploads.clear()
    }

    internal fun extractLocalPreviewMetadata(
        context: Context,
        uri: Uri,
        kind: String,
    ): PreviewMetadata {
        return when (kind) {
            "image" -> extractImagePreviewMetadata(context, uri)
            "video" -> extractVideoPreviewMetadata(context, uri)
            else -> PreviewMetadata()
        }
    }

    private fun extractImagePreviewMetadata(context: Context, uri: Uri): PreviewMetadata {
        return try {
            val resolver = context.contentResolver
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            resolver.openInputStream(uri)?.use { stream ->
                BitmapFactory.decodeStream(stream, null, bounds)
            }
            val origW = bounds.outWidth.takeIf { it > 0 }
            val origH = bounds.outHeight.takeIf { it > 0 }
            val maxEdge = max(origW ?: 0, origH ?: 0)
            var sampleSize = 1
            while (maxEdge / sampleSize > PREVIEW_MAX_EDGE_PX * 2) {
                sampleSize *= 2
            }
            val decodeOpts = BitmapFactory.Options().apply {
                inSampleSize = sampleSize
                inPreferredConfig = Bitmap.Config.RGB_565
            }
            val decoded = resolver.openInputStream(uri)?.use { stream ->
                BitmapFactory.decodeStream(stream, null, decodeOpts)
            }
            val dataUrl = decoded?.let { bmp ->
                try {
                    encodeScaledThumbnailDataUrl(bmp)
                } finally {
                    bmp.recycle()
                }
            }
            PreviewMetadata(
                previewUrl = dataUrl,
                width = origW,
                height = origH,
            )
        } catch (_: Throwable) {
            PreviewMetadata()
        }
    }

    private fun extractVideoPreviewMetadata(context: Context, uri: Uri): PreviewMetadata {
        val retriever = MediaMetadataRetriever()
        return try {
            retriever.setDataSource(context, uri)
            val width = retriever
                .extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)
                ?.toIntOrNull()
                ?.takeIf { it > 0 }
            val height = retriever
                .extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)
                ?.toIntOrNull()
                ?.takeIf { it > 0 }
            val durationMs = retriever
                .extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
                ?.toLongOrNull()
                ?.takeIf { it > 0L }
            val frame = retriever.getFrameAtTime(0L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
            val dataUrl = frame?.let { bmp ->
                try {
                    encodeScaledThumbnailDataUrl(bmp)
                } finally {
                    bmp.recycle()
                }
            }
            PreviewMetadata(
                previewUrl = dataUrl,
                width = width,
                height = height,
                durationMs = durationMs,
            )
        } catch (_: Throwable) {
            PreviewMetadata()
        } finally {
            try {
                retriever.release()
            } catch (_: Throwable) {
                // Ignore retriever release errors.
            }
        }
    }

    private fun encodeScaledThumbnailDataUrl(bitmap: Bitmap): String? {
        val w = bitmap.width
        val h = bitmap.height
        if (w <= 0 || h <= 0) return null
        val maxSide = max(w, h)
        val target = if (maxSide > PREVIEW_MAX_EDGE_PX) {
            val scale = PREVIEW_MAX_EDGE_PX.toFloat() / maxSide.toFloat()
            val scaledW = (w * scale).roundToInt().coerceAtLeast(1)
            val scaledH = (h * scale).roundToInt().coerceAtLeast(1)
            Bitmap.createScaledBitmap(bitmap, scaledW, scaledH, true)
        } else {
            bitmap
        }
        return try {
            val baos = ByteArrayOutputStream()
            target.compress(Bitmap.CompressFormat.JPEG, PREVIEW_JPEG_QUALITY, baos)
            val encoded = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
            "data:image/jpeg;base64,$encoded"
        } catch (_: Throwable) {
            null
        } finally {
            if (target !== bitmap) {
                target.recycle()
            }
        }
    }
}
