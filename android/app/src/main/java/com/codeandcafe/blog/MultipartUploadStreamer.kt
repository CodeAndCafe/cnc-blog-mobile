package com.codeandcafe.blog

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.SecureRandom
import java.util.UUID

/**
 * Chunked streaming `multipart/form-data` uploader and document metadata reader
 * extracted from [NativeFileBridgeHelper].
 */
internal object MultipartUploadStreamer {

    private const val UPLOAD_CONNECT_TIMEOUT_MS = 15_000
    private const val UPLOAD_READ_TIMEOUT_MS = 120_000
    private val secureRandom = SecureRandom()

    private data class DocumentMetadata(
        val displayName: String?,
        val sizeBytes: Long?,
    )

    fun generateUuidV7(): UUID {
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

    fun validateMultipartSources(
        sources: List<NativeFileBridgeHelper.MultipartFileSource>,
        maxPerFileBytes: Long,
        maxTotalBytes: Long = NativeFileBridgeHelper.MAX_TOTAL_UPLOAD_BYTES,
    ): Pair<String, NativeFileBridgeHelper.MultipartFileSource?>? {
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

    fun writeMultipartRequestBody(
        out: OutputStream,
        boundary: String,
        extraFields: Map<String, String>,
        fieldName: String,
        sources: List<NativeFileBridgeHelper.MultipartFileSource>,
        maxPerFileBytes: Long,
        maxTotalBytes: Long = NativeFileBridgeHelper.MAX_TOTAL_UPLOAD_BYTES,
        isCancelled: () -> Boolean = { false },
        onProgress: ((loadedBytes: Long, totalBytes: Long, fileIndex: Int, fileCount: Int) -> Unit)? = null,
    ): NativeFileBridgeHelper.MultipartWriteSummary {
        if (sources.isEmpty()) {
            throw NativeFileBridgeHelper.EmptyFileException("upload.bin", "application/octet-stream")
        }
        if (isCancelled()) {
            throw NativeFileBridgeHelper.UploadCancelledException()
        }
        writeMultipartExtraFields(out, boundary, extraFields)

        val expectedTotalBytes = sources.sumOf { (it.reportedSize ?: 0L).coerceAtLeast(0L) }
        val buffer = ByteArray(NativeFileBridgeHelper.UPLOAD_CHUNK_SIZE_BYTES)
        var totalBytesAll = 0L
        val first = sources[0]

        onProgress?.invoke(0L, expectedTotalBytes, 0, sources.size)

        for ((fileIndex, source) in sources.withIndex()) {
            if (isCancelled()) {
                throw NativeFileBridgeHelper.UploadCancelledException()
            }
            val stream = try {
                source.openStream()
            } catch (_: Throwable) {
                null
            } ?: throw NativeFileBridgeHelper.FileReadException(
                source.fileName,
                source.mimeType,
                source.reportedSize,
            )

            stream.use { input ->
                val firstRead = input.read(buffer)
                if (isCancelled()) {
                    throw NativeFileBridgeHelper.UploadCancelledException()
                }
                if (firstRead <= 0) {
                    throw NativeFileBridgeHelper.EmptyFileException(source.fileName, source.mimeType)
                }
                var fileBytes = firstRead.toLong()
                if (fileBytes > maxPerFileBytes) {
                    throw NativeFileBridgeHelper.FileTooLargeException(
                        fileBytes,
                        source.fileName,
                        source.mimeType,
                    )
                }
                totalBytesAll += fileBytes
                if (totalBytesAll > maxTotalBytes) {
                    throw NativeFileBridgeHelper.TotalTooLargeException(
                        totalBytesAll,
                        source.fileName,
                        source.mimeType,
                    )
                }

                writeMultipartFileHeader(
                    out = out,
                    boundary = boundary,
                    fieldName = fieldName,
                    fileName = source.fileName,
                    mimeType = source.mimeType,
                )
                out.write(buffer, 0, firstRead)
                onProgress?.invoke(
                    totalBytesAll,
                    maxOf(expectedTotalBytes, totalBytesAll),
                    fileIndex,
                    sources.size,
                )

                while (true) {
                    if (isCancelled()) {
                        throw NativeFileBridgeHelper.UploadCancelledException()
                    }
                    val bytesRead = input.read(buffer)
                    if (bytesRead == -1) break
                    if (bytesRead == 0) continue
                    if (isCancelled()) {
                        throw NativeFileBridgeHelper.UploadCancelledException()
                    }
                    fileBytes += bytesRead.toLong()
                    if (fileBytes > maxPerFileBytes) {
                        throw NativeFileBridgeHelper.FileTooLargeException(
                            fileBytes,
                            source.fileName,
                            source.mimeType,
                        )
                    }
                    totalBytesAll += bytesRead.toLong()
                    if (totalBytesAll > maxTotalBytes) {
                        throw NativeFileBridgeHelper.TotalTooLargeException(
                            totalBytesAll,
                            source.fileName,
                            source.mimeType,
                        )
                    }
                    out.write(buffer, 0, bytesRead)
                    onProgress?.invoke(
                        totalBytesAll,
                        maxOf(expectedTotalBytes, totalBytesAll),
                        fileIndex,
                        sources.size,
                    )
                }
                out.write("\r\n".toByteArray(StandardCharsets.UTF_8))
            }
        }

        if (isCancelled()) {
            throw NativeFileBridgeHelper.UploadCancelledException()
        }
        out.write("--$boundary--\r\n".toByteArray(StandardCharsets.UTF_8))
        out.flush()
        onProgress?.invoke(totalBytesAll, maxOf(expectedTotalBytes, totalBytesAll), sources.size - 1, sources.size)
        return NativeFileBridgeHelper.MultipartWriteSummary(
            totalBytes = totalBytesAll,
            fileCount = sources.size,
            firstFileName = first.fileName,
            firstMimeType = first.mimeType,
        )
    }

    fun stageDocuments(
        context: Context,
        uris: List<Uri>,
        request: StagedMediaRegistry.StageMediaPickRequest,
    ): StagedMediaRegistry.StageMediaPickResult {
        val cappedUris = FileBridgeMediaPickerHelper.capAndDeduplicatePicked(
            uris,
            request.maxFiles.coerceIn(1, NativeFileBridgeHelper.MAX_MULTI_UPLOAD_FILES),
        )
        if (cappedUris.isEmpty()) {
            return StagedMediaRegistry.StageMediaPickResult.cancelled(request.requestId)
        }
        val resolver = context.contentResolver
        val items = ArrayList<StagedMediaRegistry.StagedMediaItem>(cappedUris.size)
        var knownTotalBytes = 0L

        for (uri in cappedUris) {
            val metadata = queryDocumentMetadata(context, uri)
            val rawMime = try {
                resolver.getType(uri)?.trim()?.takeIf { it.isNotEmpty() }
            } catch (_: Throwable) {
                null
            }
            val safeFileName = FileBridgeParsersAndValidators.sanitizeFileName(
                metadata.displayName,
                fallback = FileBridgeParsersAndValidators.defaultFileNameForMime(rawMime),
            )
            val effectiveMime =
                FileBridgeParsersAndValidators.resolveUploadMimeType(rawMime, safeFileName)
            val sizeBytes = metadata.sizeBytes ?: 0L
            if (metadata.sizeBytes != null) {
                if (metadata.sizeBytes == 0L) {
                    return StagedMediaRegistry.StageMediaPickResult.failure(
                        request.requestId,
                        "empty_file",
                    )
                }
                if (metadata.sizeBytes > request.maxSizeBytes) {
                    return StagedMediaRegistry.StageMediaPickResult.failure(
                        request.requestId,
                        "file_too_large",
                    )
                }
                knownTotalBytes += metadata.sizeBytes
                if (knownTotalBytes > NativeFileBridgeHelper.MAX_TOTAL_UPLOAD_BYTES) {
                    return StagedMediaRegistry.StageMediaPickResult.failure(
                        request.requestId,
                        "total_too_large",
                    )
                }
            }
            val kind = StagedMediaRegistry.classifyMediaKind(effectiveMime, safeFileName)
            val preview = StagedMediaRegistry.extractLocalPreviewMetadata(context, uri, kind)
            val stageId = "stg-${generateUuidV7()}"
            val entry = StagedMediaRegistry.registerStaged(
                StagedMediaRegistry.StagedMediaItem(
                    stageId = stageId,
                    uri = uri,
                    fileName = safeFileName,
                    mimeType = effectiveMime,
                    sizeBytes = sizeBytes,
                    kind = kind,
                    previewUrl = preview.previewUrl,
                    width = preview.width,
                    height = preview.height,
                    durationMs = preview.durationMs,
                ),
            )
            items.add(entry)
        }
        return StagedMediaRegistry.StageMediaPickResult(
            requestId = request.requestId,
            cancelled = false,
            ok = true,
            items = items,
        )
    }

    fun uploadDocumentsStreaming(
        context: Context,
        uris: List<Uri>,
        request: NativeFileBridgeHelper.FilePickAndUploadRequest,
        fallbackApiToken: String? = null,
        stageIds: List<String>? = null,
        onProgress: ((StagedMediaRegistry.UploadProgressPayload) -> Unit)? = null,
    ): NativeFileBridgeHelper.FilePickAndUploadResult {
        if (!FileBridgeParsersAndValidators.isTrustedUploadUrl(request.uploadUrl)) {
            return NativeFileBridgeHelper.FilePickAndUploadResult.failure(
                request.requestId,
                "invalid_url",
            )
        }

        val cappedUris = FileBridgeMediaPickerHelper.capAndDeduplicatePicked(
            uris,
            NativeFileBridgeHelper.MAX_MULTI_UPLOAD_FILES,
        )
        if (cappedUris.isEmpty()) {
            return NativeFileBridgeHelper.FilePickAndUploadResult.cancelled(request.requestId)
        }

        val resolver = context.contentResolver
        val sources = cappedUris.map { uri ->
            val metadata = queryDocumentMetadata(context, uri)
            val rawMime = try {
                resolver.getType(uri)?.trim()?.takeIf { it.isNotEmpty() }
            } catch (_: Throwable) {
                null
            }
            val safeFileName = FileBridgeParsersAndValidators.sanitizeFileName(
                metadata.displayName,
                fallback = FileBridgeParsersAndValidators.defaultFileNameForMime(rawMime),
            )
            val effectiveMime =
                FileBridgeParsersAndValidators.resolveUploadMimeType(rawMime, safeFileName)
            NativeFileBridgeHelper.MultipartFileSource(
                fileName = safeFileName,
                mimeType = effectiveMime,
                reportedSize = metadata.sizeBytes,
                openStream = { resolver.openInputStream(uri) },
            )
        }

        val precheckError = validateMultipartSources(
            sources = sources,
            maxPerFileBytes = request.maxSizeBytes,
            maxTotalBytes = NativeFileBridgeHelper.MAX_TOTAL_UPLOAD_BYTES,
        )
        if (precheckError != null) {
            val (errCode, culprit) = precheckError
            return NativeFileBridgeHelper.FilePickAndUploadResult.failure(
                requestId = request.requestId,
                error = errCode,
                fileName = culprit?.fileName,
                mimeType = culprit?.mimeType,
                sizeBytes = culprit?.reportedSize,
            )
        }

        val firstSource = sources[0]
        var connection: HttpURLConnection? = null
        var summary: NativeFileBridgeHelper.MultipartWriteSummary? = null
        var lastPercent = -1
        var lastEmitMs = 0L

        StagedMediaRegistry.registerActiveUpload(request.requestId)
        return try {
            if (StagedMediaRegistry.isUploadCancelled(request.requestId)) {
                return NativeFileBridgeHelper.FilePickAndUploadResult.cancelled(request.requestId)
            }
            val boundary = "----CncBlogBoundary${generateUuidV7().toString().replace("-", "")}"
            val effectiveToken = FileBridgeParsersAndValidators.sanitizeHeaderValue(request.token.orEmpty())
                .ifEmpty {
                    FileBridgeParsersAndValidators.sanitizeHeaderValue(fallbackApiToken.orEmpty())
                }

            connection = (URL(request.uploadUrl).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                doInput = true
                useCaches = false
                instanceFollowRedirects = false
                connectTimeout = UPLOAD_CONNECT_TIMEOUT_MS
                readTimeout = UPLOAD_READ_TIMEOUT_MS
                setChunkedStreamingMode(NativeFileBridgeHelper.UPLOAD_CHUNK_SIZE_BYTES)
                setRequestProperty("User-Agent", NativeFileBridgeHelper.HTTP_USER_AGENT)
                setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Connection", "close")
                if (effectiveToken.isNotEmpty()) {
                    setRequestProperty("Authorization", "Bearer $effectiveToken")
                }
            }

            val activeConn = connection!!
            StagedMediaRegistry.attachConnection(request.requestId, activeConn)

            BufferedOutputStream(
                activeConn.outputStream,
                NativeFileBridgeHelper.UPLOAD_CHUNK_SIZE_BYTES,
            ).use { out ->
                summary = writeMultipartRequestBody(
                    out = out,
                    boundary = boundary,
                    extraFields = request.extraFields,
                    fieldName = request.fieldName,
                    sources = sources,
                    maxPerFileBytes = request.maxSizeBytes,
                    maxTotalBytes = NativeFileBridgeHelper.MAX_TOTAL_UPLOAD_BYTES,
                    isCancelled = { StagedMediaRegistry.isUploadCancelled(request.requestId) },
                    onProgress = { loadedBytes, totalBytes, fileIndex, fileCount ->
                        if (onProgress != null) {
                            val nowMs = System.currentTimeMillis()
                            val pct = StagedMediaRegistry.computeUploadProgressPercent(
                                loadedBytes,
                                totalBytes,
                            )
                            if (StagedMediaRegistry.shouldEmitProgressUpdate(
                                    lastPercent = lastPercent,
                                    nextPercent = pct,
                                    lastEmitMs = lastEmitMs,
                                    nowMs = nowMs,
                                )
                            ) {
                                lastPercent = pct
                                lastEmitMs = nowMs
                                onProgress(
                                    StagedMediaRegistry.UploadProgressPayload(
                                        requestId = request.requestId,
                                        loadedBytes = loadedBytes,
                                        totalBytes = totalBytes,
                                        percent = pct,
                                        stageId = stageIds?.getOrNull(fileIndex),
                                        fileIndex = fileIndex,
                                        fileCount = fileCount,
                                    ),
                                )
                            }
                        }
                    },
                )
            }

            if (StagedMediaRegistry.isUploadCancelled(request.requestId)) {
                return NativeFileBridgeHelper.FilePickAndUploadResult.cancelled(request.requestId)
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
            val responseBody = readBoundedUtf8(
                responseStream,
                FileBridgeParsersAndValidators.MAX_RESPONSE_BODY_BYTES,
            )
            val ok = statusCode in 200..299
            val errorCode = if (ok) null else FileBridgeParsersAndValidators.mapHttpErrorCode(statusCode)

            NativeFileBridgeHelper.FilePickAndUploadResult(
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
        } catch (_: NativeFileBridgeHelper.UploadCancelledException) {
            NativeFileBridgeHelper.FilePickAndUploadResult.cancelled(request.requestId)
        } catch (empty: NativeFileBridgeHelper.EmptyFileException) {
            NativeFileBridgeHelper.FilePickAndUploadResult.failure(
                requestId = request.requestId,
                error = "empty_file",
                fileName = empty.fileName,
                mimeType = empty.mimeType,
                sizeBytes = 0L,
            )
        } catch (tooLarge: NativeFileBridgeHelper.FileTooLargeException) {
            NativeFileBridgeHelper.FilePickAndUploadResult.failure(
                requestId = request.requestId,
                error = "file_too_large",
                fileName = tooLarge.fileName ?: firstSource.fileName,
                mimeType = tooLarge.mimeType ?: firstSource.mimeType,
                sizeBytes = tooLarge.bytesRead,
            )
        } catch (totalLarge: NativeFileBridgeHelper.TotalTooLargeException) {
            NativeFileBridgeHelper.FilePickAndUploadResult.failure(
                requestId = request.requestId,
                error = "total_too_large",
                fileName = totalLarge.fileName ?: firstSource.fileName,
                mimeType = totalLarge.mimeType ?: firstSource.mimeType,
                sizeBytes = totalLarge.totalBytesRead,
            )
        } catch (readErr: NativeFileBridgeHelper.FileReadException) {
            NativeFileBridgeHelper.FilePickAndUploadResult.failure(
                requestId = request.requestId,
                error = "file_read_error",
                fileName = readErr.fileName,
                mimeType = readErr.mimeType,
                sizeBytes = readErr.reportedSize,
            )
        } catch (_: SecurityException) {
            NativeFileBridgeHelper.FilePickAndUploadResult.failure(
                requestId = request.requestId,
                error = "file_read_error",
                fileName = firstSource.fileName,
                mimeType = firstSource.mimeType,
                sizeBytes = summary?.totalBytes ?: firstSource.reportedSize,
            )
        } catch (_: Throwable) {
            if (StagedMediaRegistry.isUploadCancelled(request.requestId)) {
                NativeFileBridgeHelper.FilePickAndUploadResult.cancelled(request.requestId)
            } else {
                NativeFileBridgeHelper.FilePickAndUploadResult.failure(
                    requestId = request.requestId,
                    error = "network_error",
                    fileName = firstSource.fileName,
                    mimeType = firstSource.mimeType,
                    sizeBytes = summary?.totalBytes ?: firstSource.reportedSize,
                )
            }
        } finally {
            StagedMediaRegistry.completeUpload(request.requestId)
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
            val safeKey = FileBridgeParsersAndValidators.sanitizeMultipartHeaderToken(key)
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
        val safeField = FileBridgeParsersAndValidators.sanitizeMultipartHeaderToken(fieldName)
            .ifEmpty { NativeFileBridgeHelper.DEFAULT_FIELD_NAME }
        val safeName = FileBridgeParsersAndValidators.sanitizeMultipartHeaderToken(fileName)
            .ifEmpty { "upload" }
        val safeMime = FileBridgeParsersAndValidators.sanitizeHeaderValue(mimeType)
            .ifEmpty { "application/octet-stream" }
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
}
