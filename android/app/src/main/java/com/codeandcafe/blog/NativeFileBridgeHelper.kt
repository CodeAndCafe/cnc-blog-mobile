package com.codeandcafe.blog

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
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
 *   (API 29+ public Downloads dir; API 26-28 app external Downloads dir).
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
    const val HTTP_USER_AGENT = "CodeAndCafeMobile/1.0 (Android)"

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
                    val clipped = bodyTrimmed.take(
                        FileBridgeParsersAndValidators.MAX_PLAIN_ERROR_BODY_CHARS,
                    )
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

    internal class UploadCancelledException : IOException("Upload cancelled")

    internal fun generateUuidV7(): UUID = MultipartUploadStreamer.generateUuidV7()

    fun isTrustedUploadUrl(rawUrl: String?): Boolean =
        FileBridgeParsersAndValidators.isTrustedUploadUrl(rawUrl)

    fun isTrustedDownloadUrl(rawUrl: String?): Boolean =
        FileBridgeParsersAndValidators.isTrustedDownloadUrl(rawUrl)

    fun isTrustedApiHost(rawUrl: String?): Boolean =
        FileBridgeParsersAndValidators.isTrustedApiHost(rawUrl)

    fun sanitizeFileName(rawName: String?, fallback: String = "download"): String =
        FileBridgeParsersAndValidators.sanitizeFileName(rawName, fallback)

    fun extractFallbackFileNameFromUrl(rawUrl: String?): String =
        FileBridgeParsersAndValidators.extractFallbackFileNameFromUrl(rawUrl)

    fun parseAcceptToMimeTypes(accept: String?): Array<String> =
        FileBridgeParsersAndValidators.parseAcceptToMimeTypes(accept)

    fun parseAcceptTypesFromArray(acceptTypes: Array<String>?): Array<String> =
        FileBridgeParsersAndValidators.parseAcceptTypesFromArray(acceptTypes)

    fun isPhotoAndVideoAccept(accept: String?): Boolean =
        FileBridgeMediaPickerHelper.isPhotoAndVideoAccept(accept)

    fun isPhotoPickerSupported(sdkInt: Int, rExtensionVersion: Int = 0): Boolean =
        FileBridgeMediaPickerHelper.isPhotoPickerSupported(sdkInt, rExtensionVersion)

    fun resolvePickerLaunchPlan(
        accept: String?,
        sdkInt: Int,
        rExtensionVersion: Int = 0,
        photoPickerActivityAvailable: Boolean = true,
    ): PickerLaunchPlan = FileBridgeMediaPickerHelper.resolvePickerLaunchPlan(
        accept = accept,
        sdkInt = sdkInt,
        rExtensionVersion = rExtensionVersion,
        photoPickerActivityAvailable = photoPickerActivityAvailable,
    )

    internal fun <T> capAndDeduplicatePicked(
        items: List<T>,
        maxItems: Int = MAX_MULTI_UPLOAD_FILES,
    ): List<T> = FileBridgeMediaPickerHelper.capAndDeduplicatePicked(items, maxItems)

    fun buildOpenDocumentFallbackIntent(request: FilePickAndUploadRequest): Intent =
        FileBridgeMediaPickerHelper.buildOpenDocumentFallbackIntent(request)

    fun buildOpenDocumentFallbackIntentForAccept(accept: String?): Intent =
        FileBridgeMediaPickerHelper.buildOpenDocumentFallbackIntentForAccept(accept)

    fun buildPickerIntent(context: Context, request: FilePickAndUploadRequest): Intent =
        FileBridgeMediaPickerHelper.buildPickerIntent(context, request)

    fun buildPickerIntentForAccept(
        context: Context,
        accept: String?,
        maxFiles: Int = MAX_MULTI_UPLOAD_FILES,
    ): Intent = FileBridgeMediaPickerHelper.buildPickerIntentForAccept(context, accept, maxFiles)

    fun extractPickedUris(data: Intent?, maxItems: Int = MAX_MULTI_UPLOAD_FILES): List<Uri> =
        FileBridgeMediaPickerHelper.extractPickedUris(data, maxItems)

    fun parsePickAndUploadRequest(requestJson: String?): FilePickAndUploadRequest? =
        FileBridgeParsersAndValidators.parsePickAndUploadRequest(requestJson)

    fun parseStageMediaPickRequest(requestJson: String?): StagedMediaRegistry.StageMediaPickRequest? =
        FileBridgeParsersAndValidators.parseStageMediaPickRequest(requestJson)

    fun parseUploadStagedMediaRequest(
        requestJson: String?,
    ): StagedMediaRegistry.UploadStagedMediaRequest? =
        FileBridgeParsersAndValidators.parseUploadStagedMediaRequest(requestJson)

    fun parseCancelUploadRequestId(requestJson: String?): String? =
        FileBridgeParsersAndValidators.parseCancelUploadRequestId(requestJson)

    fun parseDiscardStagedMediaIds(requestJson: String?): List<String> =
        FileBridgeParsersAndValidators.parseDiscardStagedMediaIds(requestJson)

    fun parseDownloadRequest(requestJson: String?): FileDownloadRequest? =
        FileBridgeParsersAndValidators.parseDownloadRequest(requestJson)

    internal fun shouldUsePublicDownloadsDir(sdkInt: Int): Boolean {
        return sdkInt >= Build.VERSION_CODES.Q
    }

    internal fun resolveDownloadAuthHeader(
        url: String,
        requestToken: String?,
        fallbackApiToken: String?,
    ): String? = FileBridgeParsersAndValidators.resolveDownloadAuthHeader(
        url = url,
        requestToken = requestToken,
        fallbackApiToken = fallbackApiToken,
    )

    internal fun sanitizeMultipartHeaderToken(raw: String): String =
        FileBridgeParsersAndValidators.sanitizeMultipartHeaderToken(raw)

    internal fun guessMimeTypeFromFileName(fileName: String?): String? =
        FileBridgeParsersAndValidators.guessMimeTypeFromFileName(fileName)

    internal fun resolveUploadMimeType(rawMime: String?, safeFileName: String): String =
        FileBridgeParsersAndValidators.resolveUploadMimeType(rawMime, safeFileName)

    /**
     * Enqueues a trusted HTTPS file download via Android [DownloadManager].
     * Uses public `Downloads` on API 29+ (scoped storage, zero permissions) and app-scoped
     * external `Downloads` on API 26-28 (zero extra manifest permissions).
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
        onProgress: ((StagedMediaRegistry.UploadProgressPayload) -> Unit)? = null,
        onComplete: (FilePickAndUploadResult) -> Unit,
    ) {
        val appContext = context.applicationContext
        ioExecutor.execute {
            val result = uploadDocumentsStreaming(
                context = appContext,
                uris = uris,
                request = request,
                fallbackApiToken = fallbackApiToken,
                onProgress = onProgress,
            )
            onComplete(result)
        }
    }

    fun stageDocumentsAsync(
        context: Context,
        uris: List<Uri>,
        request: StagedMediaRegistry.StageMediaPickRequest,
        onComplete: (StagedMediaRegistry.StageMediaPickResult) -> Unit,
    ) {
        val appContext = context.applicationContext
        ioExecutor.execute {
            val result = MultipartUploadStreamer.stageDocuments(appContext, uris, request)
            onComplete(result)
        }
    }

    fun uploadStagedDocumentsAsync(
        context: Context,
        request: StagedMediaRegistry.UploadStagedMediaRequest,
        fallbackApiToken: String? = null,
        onProgress: ((StagedMediaRegistry.UploadProgressPayload) -> Unit)? = null,
        onComplete: (FilePickAndUploadResult) -> Unit,
    ) {
        val appContext = context.applicationContext
        ioExecutor.execute {
            val staged = StagedMediaRegistry.resolveStaged(request.stageIds)
            val uris = staged.mapNotNull { it.uri }
            if (uris.isEmpty()) {
                onComplete(
                    FilePickAndUploadResult.failure(request.requestId, "staged_media_not_found"),
                )
                return@execute
            }
            val uploadRequest = FilePickAndUploadRequest(
                requestId = request.requestId,
                uploadUrl = request.uploadUrl,
                token = request.token,
                fieldName = request.fieldName,
                accept = DEFAULT_ACCEPT,
                maxSizeBytes = request.maxSizeBytes,
                extraFields = request.extraFields,
            )
            val result = MultipartUploadStreamer.uploadDocumentsStreaming(
                context = appContext,
                uris = uris,
                request = uploadRequest,
                fallbackApiToken = fallbackApiToken,
                stageIds = staged.map { it.stageId },
                onProgress = onProgress,
            )
            if (result.ok) {
                StagedMediaRegistry.discardStaged(request.stageIds)
            }
            onComplete(result)
        }
    }

    fun cancelUpload(requestId: String): Boolean {
        return StagedMediaRegistry.cancelUpload(requestId)
    }

    fun discardStagedMedia(stageIds: List<String>): Int {
        return StagedMediaRegistry.discardStaged(stageIds)
    }

    fun uploadDocumentAsync(
        context: Context,
        uri: Uri,
        request: FilePickAndUploadRequest,
        fallbackApiToken: String? = null,
        onComplete: (FilePickAndUploadResult) -> Unit,
    ) {
        uploadDocumentsAsync(context, listOf(uri), request, fallbackApiToken, null, onComplete)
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
    ): Pair<String, MultipartFileSource?>? = MultipartUploadStreamer.validateMultipartSources(
        sources = sources,
        maxPerFileBytes = maxPerFileBytes,
        maxTotalBytes = maxTotalBytes,
    )

    internal fun writeMultipartRequestBody(
        out: OutputStream,
        boundary: String,
        extraFields: Map<String, String>,
        fieldName: String,
        sources: List<MultipartFileSource>,
        maxPerFileBytes: Long,
        maxTotalBytes: Long = MAX_TOTAL_UPLOAD_BYTES,
        isCancelled: () -> Boolean = { false },
        onProgress: ((loadedBytes: Long, totalBytes: Long, fileIndex: Int, fileCount: Int) -> Unit)? = null,
    ): MultipartWriteSummary = MultipartUploadStreamer.writeMultipartRequestBody(
        out = out,
        boundary = boundary,
        extraFields = extraFields,
        fieldName = fieldName,
        sources = sources,
        maxPerFileBytes = maxPerFileBytes,
        maxTotalBytes = maxTotalBytes,
        isCancelled = isCancelled,
        onProgress = onProgress,
    )

    internal fun uploadDocumentsStreaming(
        context: Context,
        uris: List<Uri>,
        request: FilePickAndUploadRequest,
        fallbackApiToken: String? = null,
        onProgress: ((StagedMediaRegistry.UploadProgressPayload) -> Unit)? = null,
    ): FilePickAndUploadResult = MultipartUploadStreamer.uploadDocumentsStreaming(
        context = context,
        uris = uris,
        request = request,
        fallbackApiToken = fallbackApiToken,
        onProgress = onProgress,
    )

    internal fun mapHttpErrorCode(statusCode: Int): String =
        FileBridgeParsersAndValidators.mapHttpErrorCode(statusCode)

    internal fun escapeJsonString(input: String): String =
        FileBridgeParsersAndValidators.escapeJsonString(input)

    internal fun isValidJsonContainer(raw: String): Boolean =
        FileBridgeParsersAndValidators.isValidJsonContainer(raw)
}
