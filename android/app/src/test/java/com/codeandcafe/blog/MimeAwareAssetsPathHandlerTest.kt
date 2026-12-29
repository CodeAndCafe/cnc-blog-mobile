package com.codeandcafe.blog

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MimeAwareAssetsPathHandlerTest {

    @Test
    fun sanitizeRelativePath_acceptsNormalAssetPaths() {
        assertEquals("index.html", MimeAwareAssetsPathHandler.sanitizeRelativePath(""))
        assertEquals("index.html", MimeAwareAssetsPathHandler.sanitizeRelativePath("/"))
        assertEquals("main.web.bundle", MimeAwareAssetsPathHandler.sanitizeRelativePath("main.web.bundle"))
        assertEquals(
            "static/wasm/engine.module.wasm",
            MimeAwareAssetsPathHandler.sanitizeRelativePath("/static/wasm/engine.module.wasm?v=1"),
        )
    }

    @Test
    fun sanitizeRelativePath_rejectsPathTraversal() {
        assertNull(MimeAwareAssetsPathHandler.sanitizeRelativePath("../secret.txt"))
        assertNull(MimeAwareAssetsPathHandler.sanitizeRelativePath("static/../../etc/passwd"))
        assertNull(MimeAwareAssetsPathHandler.sanitizeRelativePath("%2e%2e/secret"))
        assertNull(MimeAwareAssetsPathHandler.sanitizeRelativePath("static\\..\\secret"))
        assertNull(MimeAwareAssetsPathHandler.sanitizeRelativePath("index.html\u0000.png"))
    }

    @Test
    fun resolveMimeAndEncoding_mapsCriticalWebRuntimeTypes() {
        assertEquals("application/wasm" to null, MimeAwareAssetsPathHandler.resolveMimeAndEncoding("a.module.wasm"))
        assertEquals("application/javascript" to "utf-8", MimeAwareAssetsPathHandler.resolveMimeAndEncoding("app.js"))
        assertEquals("application/javascript" to "utf-8", MimeAwareAssetsPathHandler.resolveMimeAndEncoding("mod.mjs"))
        assertEquals("text/css" to "utf-8", MimeAwareAssetsPathHandler.resolveMimeAndEncoding("app.css"))
        assertEquals("text/html" to "utf-8", MimeAwareAssetsPathHandler.resolveMimeAndEncoding("index.html"))
        assertEquals(
            "application/octet-stream" to null,
            MimeAwareAssetsPathHandler.resolveMimeAndEncoding("main.web.bundle"),
        )
        assertEquals("image/png" to null, MimeAwareAssetsPathHandler.resolveMimeAndEncoding("logo.png"))
        assertEquals("image/svg+xml" to "utf-8", MimeAwareAssetsPathHandler.resolveMimeAndEncoding("icon.svg"))
        assertEquals("application/json" to "utf-8", MimeAwareAssetsPathHandler.resolveMimeAndEncoding("manifest.json"))
    }

    @Test
    fun resolveCacheControl_marksFingerprintedStaticAssetsImmutableAndKeepsEntryFilesNoCache() {
        assertEquals(
            MimeAwareAssetsPathHandler.CACHE_CONTROL_IMMUTABLE,
            MimeAwareAssetsPathHandler.resolveCacheControl("static/js/index.70fce65c58.js"),
        )
        assertEquals(
            MimeAwareAssetsPathHandler.CACHE_CONTROL_IMMUTABLE,
            MimeAwareAssetsPathHandler.resolveCacheControl("static/js/async/web-core-main-chunk.5af3308ed4.js"),
        )
        assertEquals(
            MimeAwareAssetsPathHandler.CACHE_CONTROL_IMMUTABLE,
            MimeAwareAssetsPathHandler.resolveCacheControl("static/wasm/b66aed45d6.module.wasm"),
        )
        assertEquals(
            MimeAwareAssetsPathHandler.CACHE_CONTROL_IMMUTABLE,
            MimeAwareAssetsPathHandler.resolveCacheControl("static/css/index.cd38733b11.css"),
        )
        assertEquals(
            MimeAwareAssetsPathHandler.CACHE_CONTROL_IMMUTABLE,
            MimeAwareAssetsPathHandler.resolveCacheControl("static/bundle/main.0123456789.web.bundle"),
        )

        assertEquals(
            MimeAwareAssetsPathHandler.CACHE_CONTROL_NO_CACHE,
            MimeAwareAssetsPathHandler.resolveCacheControl("index.html"),
        )
        assertEquals(
            MimeAwareAssetsPathHandler.CACHE_CONTROL_NO_CACHE,
            MimeAwareAssetsPathHandler.resolveCacheControl("main.web.bundle"),
        )
        assertEquals(
            MimeAwareAssetsPathHandler.CACHE_CONTROL_NO_CACHE,
            MimeAwareAssetsPathHandler.resolveCacheControl("manifest.json"),
        )
    }
}
