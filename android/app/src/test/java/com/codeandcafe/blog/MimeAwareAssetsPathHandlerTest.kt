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
}
