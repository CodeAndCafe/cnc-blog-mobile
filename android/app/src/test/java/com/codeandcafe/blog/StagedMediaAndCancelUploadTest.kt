package com.codeandcafe.blog

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

class StagedMediaAndCancelUploadTest {

    @Before
    fun setUp() {
        StagedMediaRegistry.clearAllForTest()
    }

    @After
    fun tearDown() {
        StagedMediaRegistry.clearAllForTest()
    }

    @Test
    fun parsesStageUploadCancelAndDiscardRequestsSafely() {
        val stageReq = NativeFileBridgeHelper.parseStageMediaPickRequest(
            """{"requestId":"stg-req-1","accept":"image/*,video/*","maxFiles":4,"maxSizeBytes":20971520}""",
        )
        assertNotNull(stageReq)
        assertEquals("stg-req-1", stageReq!!.requestId)
        assertEquals("image/*,video/*", stageReq.accept)
        assertEquals(4, stageReq.maxFiles)
        assertEquals(20_971_520L, stageReq.maxSizeBytes)

        // Clamps oversized maxFiles and maxSizeBytes
        val clampedStage = NativeFileBridgeHelper.parseStageMediaPickRequest(
            """{"requestId":"stg-req-2","maxFiles":99,"maxSizeBytes":9999999999}""",
        )
        assertNotNull(clampedStage)
        assertEquals(NativeFileBridgeHelper.MAX_MULTI_UPLOAD_FILES, clampedStage!!.maxFiles)
        assertEquals(NativeFileBridgeHelper.HARD_MAX_UPLOAD_BYTES, clampedStage.maxSizeBytes)
        assertNull(NativeFileBridgeHelper.parseStageMediaPickRequest("""{"accept":"image/*"}"""))

        val uploadReq = NativeFileBridgeHelper.parseUploadStagedMediaRequest(
            """
            {
              "requestId": "up-1",
              "stageIds": ["s1", "s2", "s1"],
              "uploadUrl": "https://api.codeandcafe.com/api/chat/conversations/c1/attachments",
              "token": "jwt-123",
              "fieldName": "file",
              "extraFields": {"content": "Check this out"}
            }
            """.trimIndent(),
        )
        assertNotNull(uploadReq)
        assertEquals("up-1", uploadReq!!.requestId)
        assertEquals(listOf("s1", "s2"), uploadReq.stageIds)
        assertEquals("jwt-123", uploadReq.token)
        assertEquals(mapOf("content" to "Check this out"), uploadReq.extraFields)

        // Empty stageIds rejected
        assertNull(
            NativeFileBridgeHelper.parseUploadStagedMediaRequest(
                """{"requestId":"up-2","stageIds":[],"uploadUrl":"https://api.codeandcafe.com/api/upload"}""",
            ),
        )

        // Cancel request parses requestId, uploadId alias, and raw string ID
        assertEquals("req-9", NativeFileBridgeHelper.parseCancelUploadRequestId("""{"requestId":"req-9"}"""))
        assertEquals("req-10", NativeFileBridgeHelper.parseCancelUploadRequestId("""{"uploadId":"req-10"}"""))
        assertEquals("req-raw", NativeFileBridgeHelper.parseCancelUploadRequestId("req-raw"))
        assertNull(NativeFileBridgeHelper.parseCancelUploadRequestId(""))

        // Discard stageIds
        assertEquals(
            listOf("a", "b"),
            NativeFileBridgeHelper.parseDiscardStagedMediaIds("""{"stageIds":["a"," ","b"]}"""),
        )
    }

    @Test
    fun stagedMediaRegistry_tracksStagesDeduplicatesEvictsAndSerializesValidJson() {
        assertEquals("image", StagedMediaRegistry.classifyMediaKind("image/jpeg", "pic.jpg"))
        assertEquals("video", StagedMediaRegistry.classifyMediaKind("video/mp4", "clip.mp4"))
        assertEquals("image", StagedMediaRegistry.classifyMediaKind("application/octet-stream", "shot.webp"))
        assertEquals("file", StagedMediaRegistry.classifyMediaKind("application/pdf", "spec.pdf"))

        val item1 = StagedMediaRegistry.registerStaged(
            StagedMediaRegistry.StagedMediaItem(
                stageId = "stg-1",
                uri = null,
                fileName = "coffee.jpg",
                mimeType = "image/jpeg",
                sizeBytes = 123_456L,
                kind = "image",
                previewUrl = "data:image/jpeg;base64,AAAA",
                width = 1200,
                height = 900,
                createdAtMs = 1000L,
            ),
        )
        val item2 = StagedMediaRegistry.registerStaged(
            StagedMediaRegistry.StagedMediaItem(
                stageId = "stg-2",
                uri = null,
                fileName = "demo.mp4",
                mimeType = "video/mp4",
                sizeBytes = 2_048_000L,
                kind = "video",
                previewUrl = "data:image/jpeg;base64,BBBB",
                width = 1920,
                height = 1080,
                durationMs = 8500L,
                createdAtMs = 2000L,
            ),
        )

        val resolved = StagedMediaRegistry.resolveStaged(listOf("stg-1", "stg-1", "missing", "stg-2"))
        assertEquals(listOf(item1, item2), resolved)

        val resultJson = StagedMediaRegistry.StageMediaPickResult(
            requestId = "pick-42",
            cancelled = false,
            ok = true,
            items = resolved,
        ).toJsonString()
        val parsed = MiniJson.parseObject(resultJson)
        assertNotNull(parsed)
        assertEquals("pick-42", parsed!!["requestId"])
        assertEquals(true, parsed["ok"])
        assertEquals(false, parsed["cancelled"])
        val parsedItems = parsed["items"] as? List<*>
        assertNotNull(parsedItems)
        assertEquals(2, parsedItems!!.size)
        val firstMap = parsedItems[0] as Map<*, *>
        assertEquals("stg-1", firstMap["stageId"])
        assertEquals("image", firstMap["kind"])
        assertEquals(1200L, firstMap["width"])
        val secondMap = parsedItems[1] as Map<*, *>
        assertEquals(8500L, secondMap["durationMs"])

        assertEquals(1, StagedMediaRegistry.discardStaged(listOf("stg-1", "nonexistent")))
        assertEquals(1, StagedMediaRegistry.stagedCount())
    }

    @Test
    fun uploadProgress_computesPercentThrottlesAndSerializesCleanJson() {
        assertEquals(0, StagedMediaRegistry.computeUploadProgressPercent(0L, 1000L))
        assertEquals(50, StagedMediaRegistry.computeUploadProgressPercent(500L, 1000L))
        assertEquals(100, StagedMediaRegistry.computeUploadProgressPercent(1200L, 1000L))
        assertEquals(0, StagedMediaRegistry.computeUploadProgressPercent(500L, 0L))

        assertTrue(StagedMediaRegistry.shouldEmitProgressUpdate(-1, 0, 0L, 10L))
        assertFalse(StagedMediaRegistry.shouldEmitProgressUpdate(10, 10, 100L, 500L))
        assertFalse(StagedMediaRegistry.shouldEmitProgressUpdate(10, 11, 100L, 120L))
        assertTrue(StagedMediaRegistry.shouldEmitProgressUpdate(10, 12, 100L, 120L))
        assertTrue(StagedMediaRegistry.shouldEmitProgressUpdate(10, 11, 100L, 165L))
        assertTrue(StagedMediaRegistry.shouldEmitProgressUpdate(99, 100, 100L, 105L))

        val progressJson = StagedMediaRegistry.UploadProgressPayload(
            requestId = "up-77",
            loadedBytes = 512_000L,
            totalBytes = 1_024_000L,
            percent = 50,
            stageId = "stg-1",
            fileIndex = 0,
            fileCount = 2,
        ).toJsonString()
        val parsed = MiniJson.parseObject(progressJson)
        assertNotNull(parsed)
        assertEquals("up-77", parsed!!["requestId"])
        assertEquals(50L, parsed["percent"])
        assertEquals("stg-1", parsed["stageId"])
        assertEquals(2L, parsed["fileCount"])
    }

    @Test
    fun cancellableUploadRegistry_abortsMultipartStreamingMidFlightAndInvokesCancelCallback() {
        val requestId = "cancel-stream-1"
        val cancelHookFired = AtomicBoolean(false)
        StagedMediaRegistry.registerActiveUpload(requestId) {
            cancelHookFired.set(true)
        }
        assertTrue(StagedMediaRegistry.hasActiveUpload(requestId))
        assertFalse(StagedMediaRegistry.isUploadCancelled(requestId))

        // Build a 3-chunk (~192 KB) payload and cancel after the first chunk progress callback
        val chunkPayload = ByteArray(NativeFileBridgeHelper.UPLOAD_CHUNK_SIZE_BYTES * 3) { 0x41 }
        val progressCallbacks = AtomicInteger(0)
        val out = ByteArrayOutputStream()

        try {
            NativeFileBridgeHelper.writeMultipartRequestBody(
                out = out,
                boundary = "CancelBoundary",
                extraFields = mapOf("content" to "Aborted upload"),
                fieldName = "file",
                sources = listOf(
                    NativeFileBridgeHelper.MultipartFileSource(
                        fileName = "large.mp4",
                        mimeType = "video/mp4",
                        reportedSize = chunkPayload.size.toLong(),
                        openStream = { ByteArrayInputStream(chunkPayload) },
                    ),
                ),
                maxPerFileBytes = NativeFileBridgeHelper.HARD_MAX_UPLOAD_BYTES,
                isCancelled = { StagedMediaRegistry.isUploadCancelled(requestId) },
                onProgress = { loadedBytes, _, _, _ ->
                    val count = progressCallbacks.incrementAndGet()
                    if (loadedBytes > 0L && count >= 2) {
                        assertTrue(StagedMediaRegistry.cancelUpload(requestId))
                    }
                },
            )
            fail("Expected UploadCancelledException when cancelUpload is triggered mid-stream")
        } catch (_: NativeFileBridgeHelper.UploadCancelledException) {
            // Expected immediate abort
        }

        assertTrue(cancelHookFired.get())
        assertTrue(StagedMediaRegistry.isUploadCancelled(requestId))
        assertTrue(
            "Expected aborted stream to write fewer bytes than full payload",
            out.size() < chunkPayload.size,
        )

        StagedMediaRegistry.completeUpload(requestId)
        assertFalse(StagedMediaRegistry.hasActiveUpload(requestId))
        assertFalse(StagedMediaRegistry.cancelUpload(requestId))
    }
}
