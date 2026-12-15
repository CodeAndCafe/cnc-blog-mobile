package com.codeandcafe.blog

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FileBridgeHelpersTest {

    @Test
    fun isTrustedUploadUrl_allowsOnlyHttpsApiCodeAndCafeWithPath() {
        assertTrue(
            NativeFileBridgeHelper.isTrustedUploadUrl(
                "https://api.codeandcafe.com/api/upload/images",
            ),
        )
        assertTrue(
            NativeFileBridgeHelper.isTrustedUploadUrl(
                "https://api.codeandcafe.com/api/chat/conversations/550e8400-e29b-41d4-a716-446655440000/attachments",
            ),
        )
        assertTrue(
            NativeFileBridgeHelper.isTrustedUploadUrl(
                "HTTPS://API.CODEANDCAFE.COM:443/api/upload/images",
            ),
        )

        // S3 and main web domain are download-only, NOT upload targets.
        assertFalse(
            NativeFileBridgeHelper.isTrustedUploadUrl(
                "https://s3.codeandcafe.com/cnc-blog/blog/images/test.png",
            ),
        )
        assertFalse(
            NativeFileBridgeHelper.isTrustedUploadUrl(
                "https://codeandcafe.com/api/upload/images",
            ),
        )

        // Cleartext, wrong port, userinfo spoofing, lookalikes, missing path, control chars.
        assertFalse(NativeFileBridgeHelper.isTrustedUploadUrl("http://api.codeandcafe.com/api/upload/images"))
        assertFalse(NativeFileBridgeHelper.isTrustedUploadUrl("https://api.codeandcafe.com:8443/api/upload/images"))
        assertFalse(NativeFileBridgeHelper.isTrustedUploadUrl("https://user@api.codeandcafe.com/api/upload/images"))
        assertFalse(NativeFileBridgeHelper.isTrustedUploadUrl("https://api.codeandcafe.com@evil.com/api/upload/images"))
        assertFalse(NativeFileBridgeHelper.isTrustedUploadUrl("https://api.codeandcafe.com.evil.com/api/upload/images"))
        assertFalse(NativeFileBridgeHelper.isTrustedUploadUrl("https://sub.api.codeandcafe.com/api/upload/images"))
        assertFalse(NativeFileBridgeHelper.isTrustedUploadUrl("https://api.codeandcafe.com"))
        assertFalse(NativeFileBridgeHelper.isTrustedUploadUrl("https://api.codeandcafe.com/"))
        assertFalse(NativeFileBridgeHelper.isTrustedUploadUrl("https://api.codeandcafe.com/api/upload/images\r\nX-Test: 1"))
        assertFalse(NativeFileBridgeHelper.isTrustedUploadUrl("file:///etc/passwd"))
        assertFalse(NativeFileBridgeHelper.isTrustedUploadUrl("javascript:alert(1)"))
        assertFalse(NativeFileBridgeHelper.isTrustedUploadUrl(""))
        assertFalse(NativeFileBridgeHelper.isTrustedUploadUrl(null))
    }

    @Test
    fun isTrustedDownloadUrl_allowsTrustedHttpsHostsOnly() {
        assertTrue(
            NativeFileBridgeHelper.isTrustedDownloadUrl(
                "https://api.codeandcafe.com/api/chat/attachments/1234/download",
            ),
        )
        assertTrue(
            NativeFileBridgeHelper.isTrustedDownloadUrl(
                "https://api.codeandcafe.com/api/chat/attachments/1234/download?inline=1",
            ),
        )
        assertTrue(
            NativeFileBridgeHelper.isTrustedDownloadUrl(
                "https://s3.codeandcafe.com/cnc-blog/blog/images/1734-my%20cover.png",
            ),
        )
        assertTrue(
            NativeFileBridgeHelper.isTrustedDownloadUrl(
                "https://codeandcafe.com/assets/guide.pdf",
            ),
        )

        // Reject cleartext, other hosts, lookalikes, userinfo, non-443 ports, and non-https schemes.
        assertFalse(NativeFileBridgeHelper.isTrustedDownloadUrl("http://s3.codeandcafe.com/cnc-blog/a.png"))
        assertFalse(NativeFileBridgeHelper.isTrustedDownloadUrl("https://evil.com/a.png"))
        assertFalse(NativeFileBridgeHelper.isTrustedDownloadUrl("https://s3.codeandcafe.com.evil.com/a.png"))
        assertFalse(NativeFileBridgeHelper.isTrustedDownloadUrl("https://other.codeandcafe.com/a.png"))
        assertFalse(NativeFileBridgeHelper.isTrustedDownloadUrl("https://s3.codeandcafe.com:9000/a.png"))
        assertFalse(NativeFileBridgeHelper.isTrustedDownloadUrl("https://tok@api.codeandcafe.com/api/chat/attachments/1/download"))
        assertFalse(NativeFileBridgeHelper.isTrustedDownloadUrl("content://media/external/images/1"))
        assertFalse(NativeFileBridgeHelper.isTrustedDownloadUrl("   "))
        assertFalse(NativeFileBridgeHelper.isTrustedDownloadUrl(null))
    }

    @Test
    fun resolveDownloadAuthHeader_scopesBearerTokenStrictlyToApiHost() {
        assertEquals(
            "Bearer jwt-req",
            NativeFileBridgeHelper.resolveDownloadAuthHeader(
                url = "https://api.codeandcafe.com/api/chat/attachments/1/download",
                requestToken = "jwt-req",
                fallbackApiToken = "jwt-vault",
            ),
        )
        assertEquals(
            "Bearer jwt-vault",
            NativeFileBridgeHelper.resolveDownloadAuthHeader(
                url = "https://api.codeandcafe.com/api/chat/attachments/1/download",
                requestToken = null,
                fallbackApiToken = "jwt-vault",
            ),
        )
        // Strips CRLF header injection characters from token
        assertEquals(
            "Bearer jwt-clean",
            NativeFileBridgeHelper.resolveDownloadAuthHeader(
                url = "https://api.codeandcafe.com/api/chat/attachments/1/download",
                requestToken = "jwt-\r\nclean",
                fallbackApiToken = null,
            ),
        )
        // Must NEVER send API Bearer token to public S3 or web origins
        assertNull(
            NativeFileBridgeHelper.resolveDownloadAuthHeader(
                url = "https://s3.codeandcafe.com/cnc-blog/blog/images/pic.png",
                requestToken = "jwt-req",
                fallbackApiToken = "jwt-vault",
            ),
        )
        assertNull(
            NativeFileBridgeHelper.resolveDownloadAuthHeader(
                url = "https://codeandcafe.com/file.pdf",
                requestToken = "jwt-req",
                fallbackApiToken = "jwt-vault",
            ),
        )
    }

    @Test
    fun sanitizeFileName_handlesTraversalIllegalCharsUnicodeAndLength() {
        assertEquals("photo.jpg", NativeFileBridgeHelper.sanitizeFileName("photo.jpg"))
        assertEquals("Báo cáo tháng 12.pdf", NativeFileBridgeHelper.sanitizeFileName("Báo cáo tháng 12.pdf"))
        assertEquals("passwd", NativeFileBridgeHelper.sanitizeFileName("../../etc/passwd"))
        assertEquals("report.pdf", NativeFileBridgeHelper.sanitizeFileName("C:\\Users\\demo\\report.pdf"))
        assertEquals("a_b_c_d_e_f_g.txt", NativeFileBridgeHelper.sanitizeFileName("a:b*c?d\"e<f>g.txt"))
        assertEquals("filename.txt", NativeFileBridgeHelper.sanitizeFileName("file\r\n\u0000name.txt"))
        assertEquals("hidden.png", NativeFileBridgeHelper.sanitizeFileName("...hidden.png"))
        assertEquals("download", NativeFileBridgeHelper.sanitizeFileName("..."))
        assertEquals("download", NativeFileBridgeHelper.sanitizeFileName("   "))
        assertEquals("download", NativeFileBridgeHelper.sanitizeFileName(null))
        assertEquals("fallback.bin", NativeFileBridgeHelper.sanitizeFileName("", fallback = "fallback.bin"))

        // Long filename truncation preserves extension
        val longName = "a".repeat(160) + ".pdf"
        val sanitizedLong = NativeFileBridgeHelper.sanitizeFileName(longName)
        assertTrue(sanitizedLong.length <= 120)
        assertTrue(sanitizedLong.endsWith(".pdf"))

        // Fallback extraction from URLs
        assertEquals(
            "1734-cover.png",
            NativeFileBridgeHelper.extractFallbackFileNameFromUrl(
                "https://s3.codeandcafe.com/cnc-blog/blog/images/1734-cover.png",
            ),
        )
        assertEquals(
            "download",
            NativeFileBridgeHelper.extractFallbackFileNameFromUrl(
                "https://api.codeandcafe.com/api/chat/attachments/abc/download",
            ),
        )
    }

    @Test
    fun parseAcceptToMimeTypes_mapsWildcardsMimesAndExtensions() {
        assertArrayEquals(arrayOf("*/*"), NativeFileBridgeHelper.parseAcceptToMimeTypes(null))
        assertArrayEquals(arrayOf("*/*"), NativeFileBridgeHelper.parseAcceptToMimeTypes(""))
        assertArrayEquals(arrayOf("*/*"), NativeFileBridgeHelper.parseAcceptToMimeTypes("*/*"))
        assertArrayEquals(arrayOf("image/*"), NativeFileBridgeHelper.parseAcceptToMimeTypes("image/*"))
        assertArrayEquals(
            arrayOf("image/jpeg", "image/png", "application/pdf"),
            NativeFileBridgeHelper.parseAcceptToMimeTypes(" image/jpeg, IMAGE/PNG , application/pdf, image/jpeg "),
        )
        assertArrayEquals(
            arrayOf("application/pdf", "image/png", "image/jpeg"),
            NativeFileBridgeHelper.parseAcceptToMimeTypes(".pdf, .png, .jpg"),
        )
        assertArrayEquals(
            arrayOf("*/*"),
            NativeFileBridgeHelper.parseAcceptToMimeTypes("image/*, */*"),
        )
        // Unknown extension falls back to */* so users can still pick it
        assertArrayEquals(
            arrayOf("*/*"),
            NativeFileBridgeHelper.parseAcceptToMimeTypes(".pdf, .myunknownext"),
        )

        // WebChromeClient FileChooserParams array parsing
        assertArrayEquals(arrayOf("*/*"), NativeFileBridgeHelper.parseAcceptTypesFromArray(null))
        assertArrayEquals(arrayOf("*/*"), NativeFileBridgeHelper.parseAcceptTypesFromArray(arrayOf("")))
        assertArrayEquals(
            arrayOf("image/*", "application/pdf"),
            NativeFileBridgeHelper.parseAcceptTypesFromArray(arrayOf("image/*", "application/pdf")),
        )
    }

    @Test
    fun parsePickAndUploadRequest_parsesValidDefaultsAndRejectsMalformed() {
        val fullJson = """
            {
              "requestId": "req-upload-42",
              "uploadUrl": "https://api.codeandcafe.com/api/chat/conversations/conv-1/attachments",
              "token": "jwt-abc-123",
              "fieldName": "file",
              "accept": "image/*",
              "maxSizeBytes": 20971520,
              "extraFields": {
                "content": "Xin chào ☕",
                "bad key!": "ignored",
                "nullField": null
              }
            }
        """.trimIndent()

        val parsed = NativeFileBridgeHelper.parsePickAndUploadRequest(fullJson)
        assertNotNull(parsed)
        assertEquals("req-upload-42", parsed!!.requestId)
        assertEquals(
            "https://api.codeandcafe.com/api/chat/conversations/conv-1/attachments",
            parsed.uploadUrl,
        )
        assertEquals("jwt-abc-123", parsed.token)
        assertEquals("file", parsed.fieldName)
        assertEquals("image/*", parsed.accept)
        assertEquals(20_971_520L, parsed.maxSizeBytes)
        assertEquals(mapOf("content" to "Xin chào ☕"), parsed.extraFields)

        // Minimal request falls back cleanly to contract defaults and clamps oversized maxSizeBytes
        val minimalJson = """
            {
              "requestId": "req-min",
              "uploadUrl": "https://api.codeandcafe.com/api/upload/images",
              "fieldName": "bad\r\nfield",
              "maxSizeBytes": 9999999999
            }
        """.trimIndent()
        val minimal = NativeFileBridgeHelper.parsePickAndUploadRequest(minimalJson)
        assertNotNull(minimal)
        assertEquals("file", minimal!!.fieldName)
        assertEquals("*/*", minimal.accept)
        assertEquals(NativeFileBridgeHelper.HARD_MAX_UPLOAD_BYTES, minimal.maxSizeBytes)
        assertNull(minimal.token)
        assertTrue(minimal.extraFields.isEmpty())

        // Missing required fields or malformed JSON returns null
        assertNull(NativeFileBridgeHelper.parsePickAndUploadRequest("""{"uploadUrl":"https://api.codeandcafe.com/api/upload/images"}"""))
        assertNull(NativeFileBridgeHelper.parsePickAndUploadRequest("""{"requestId":"r1"}"""))
        assertNull(NativeFileBridgeHelper.parsePickAndUploadRequest("{broken"))
        assertNull(NativeFileBridgeHelper.parsePickAndUploadRequest(""))
        assertNull(NativeFileBridgeHelper.parsePickAndUploadRequest(null))
    }

    @Test
    fun parseDownloadRequest_parsesFilenameFallbackAndSanitizes() {
        val fullJson = """
            {
              "url": "https://api.codeandcafe.com/api/chat/attachments/att-1/download",
              "filename": "../../spec:draft.pdf",
              "mimeType": "application/pdf",
              "token": "jwt-download"
            }
        """.trimIndent()
        val parsed = NativeFileBridgeHelper.parseDownloadRequest(fullJson)
        assertNotNull(parsed)
        assertEquals("https://api.codeandcafe.com/api/chat/attachments/att-1/download", parsed!!.url)
        assertEquals("spec_draft.pdf", parsed.filename)
        assertEquals("application/pdf", parsed.mimeType)
        assertEquals("jwt-download", parsed.token)

        // Supports camelCase fileName fallback and rejects wildcard mimeType
        val camelJson = """
            {
              "url": "https://s3.codeandcafe.com/cnc-blog/blog/images/hero.webp",
              "fileName": "hero.webp",
              "mimeType": "image/*"
            }
        """.trimIndent()
        val camel = NativeFileBridgeHelper.parseDownloadRequest(camelJson)
        assertNotNull(camel)
        assertEquals("hero.webp", camel!!.filename)
        assertNull(camel.mimeType)
        assertNull(camel.token)

        assertNull(NativeFileBridgeHelper.parseDownloadRequest("""{"filename":"a.pdf"}"""))
        assertNull(NativeFileBridgeHelper.parseDownloadRequest("{invalid"))
        assertNull(NativeFileBridgeHelper.parseDownloadRequest(null))
    }

    @Test
    fun filePickAndUploadResult_serializesCancelledSuccessAndFailureJsonCleanly() {
        // Cancelled payload matches exact contract
        val cancelledJson = NativeFileBridgeHelper.FilePickAndUploadResult
            .cancelled("req-cancel-1")
            .toJsonString()
        assertEquals(
            """{"requestId":"req-cancel-1","cancelled":true,"ok":false}""",
            cancelledJson,
        )

        // Blog upload success embeds JSON object body directly
        val blogBody = """{"message":"Upload success","filePath":"https://s3.codeandcafe.com/cnc-blog/blog/images/1-cover.png"}"""
        val blogSuccessJson = NativeFileBridgeHelper.FilePickAndUploadResult(
            requestId = "req-blog-1",
            cancelled = false,
            ok = true,
            status = 200,
            fileName = "cover.png",
            mimeType = "image/png",
            sizeBytes = 42_000L,
            rawBodyJson = blogBody,
        ).toJsonString()
        val parsedSuccess = MiniJson.parseObject(blogSuccessJson)
        assertNotNull(parsedSuccess)
        assertEquals("req-blog-1", parsedSuccess!!["requestId"])
        assertEquals(false, parsedSuccess["cancelled"])
        assertEquals(true, parsedSuccess["ok"])
        assertEquals(200L, parsedSuccess["status"])
        assertEquals("cover.png", parsedSuccess["fileName"])
        assertEquals("image/png", parsedSuccess["mimeType"])
        assertEquals(42_000L, parsedSuccess["sizeBytes"])
        val parsedBody = parsedSuccess["body"] as? Map<*, *>
        assertNotNull(parsedBody)
        assertEquals(
            "https://s3.codeandcafe.com/cnc-blog/blog/images/1-cover.png",
            parsedBody!!["filePath"],
        )

        // Non-JSON plain-text error body is safely quoted as a JSON string
        val plainErrJson = NativeFileBridgeHelper.FilePickAndUploadResult.failure(
            requestId = "req-err-1",
            error = "http_502",
            status = 502,
            fileName = "doc\"1.pdf",
            rawBodyJson = "502 Bad Gateway\nUpstream down",
        ).toJsonString()
        val parsedErr = MiniJson.parseObject(plainErrJson)
        assertNotNull(parsedErr)
        assertEquals(false, parsedErr!!["ok"])
        assertEquals(false, parsedErr["cancelled"])
        assertEquals("http_502", parsedErr["error"])
        assertEquals("doc\"1.pdf", parsedErr["fileName"])
        assertEquals("502 Bad Gateway\nUpstream down", parsedErr["body"])
    }

    @Test
    fun apiLevelDownloadsDirAndHttpErrorMapping_followContract() {
        // API 26-28 -> app-scoped external Downloads dir (zero extra permissions)
        assertFalse(NativeFileBridgeHelper.shouldUsePublicDownloadsDir(26))
        assertFalse(NativeFileBridgeHelper.shouldUsePublicDownloadsDir(28))
        // API 29+ -> public Downloads dir via scoped storage (zero extra permissions)
        assertTrue(NativeFileBridgeHelper.shouldUsePublicDownloadsDir(29))
        assertTrue(NativeFileBridgeHelper.shouldUsePublicDownloadsDir(35))

        assertEquals("file_too_large", NativeFileBridgeHelper.mapHttpErrorCode(413))
        assertEquals("unauthorized", NativeFileBridgeHelper.mapHttpErrorCode(401))
        assertEquals("unauthorized", NativeFileBridgeHelper.mapHttpErrorCode(403))
        assertEquals("bad_request", NativeFileBridgeHelper.mapHttpErrorCode(400))
        assertEquals("http_500", NativeFileBridgeHelper.mapHttpErrorCode(500))
    }
}
