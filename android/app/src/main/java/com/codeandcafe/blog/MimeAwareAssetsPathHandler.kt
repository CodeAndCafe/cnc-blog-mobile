package com.codeandcafe.blog

import android.content.Context
import android.content.res.AssetManager
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader
import java.io.IOException
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.util.Locale

/**
 * Serves offline bundled web assets from `assets/<assetSubdir>/` with strict path traversal
 * protection and explicit MIME types (critical for `.wasm`, `.js`, and `.bundle` loading
 * inside Android WebView).
 */
class MimeAwareAssetsPathHandler(
    context: Context,
    private val assetSubdir: String = "mobile",
) : WebViewAssetLoader.PathHandler {

    private val assetManager: AssetManager = context.applicationContext.assets

    override fun handle(path: String): WebResourceResponse? {
        val cleanPath = sanitizeRelativePath(path) ?: return null
        val fullAssetPath = if (assetSubdir.isEmpty()) cleanPath else "$assetSubdir/$cleanPath"

        return try {
            val stream = assetManager.open(fullAssetPath)
            val (mimeType, encoding) = resolveMimeAndEncoding(cleanPath)
            val headers = mapOf(
                "X-Content-Type-Options" to "nosniff",
                "Cache-Control" to resolveCacheControl(cleanPath),
            )
            WebResourceResponse(mimeType, encoding, 200, "OK", headers, stream)
        } catch (_: IOException) {
            null
        }
    }

    companion object {
        const val CACHE_CONTROL_IMMUTABLE = "public, max-age=31536000, immutable"
        const val CACHE_CONTROL_NO_CACHE = "no-cache"

        internal fun resolveCacheControl(cleanPath: String): String {
            // Content-hashed Rsbuild chunks live under `static/` (js, css, wasm, media, fonts).
            // Serving them as immutable enables Chromium V8 bytecode + compiled WASM caching
            // across cold starts and eliminates duplicate worker fetches. Top-level unhashed
            // entry files (`index.html`, `main.web.bundle`) stay `no-cache`.
            return if (cleanPath.startsWith("static/")) {
                CACHE_CONTROL_IMMUTABLE
            } else {
                CACHE_CONTROL_NO_CACHE
            }
        }

        internal fun sanitizeRelativePath(rawPath: String): String? {
            if (rawPath.contains('\u0000') || rawPath.contains('\\')) {
                return null
            }

            val withoutQuery = rawPath.substringBefore('?').substringBefore('#')
            val decoded = try {
                URLDecoder.decode(withoutQuery, StandardCharsets.UTF_8.name())
            } catch (_: IllegalArgumentException) {
                return null
            }

            if (decoded.contains('\u0000') || decoded.contains('\\')) {
                return null
            }

            val trimmed = decoded.trimStart('/')
            if (trimmed.isEmpty()) {
                return "index.html"
            }

            val segments = trimmed.split('/')
            val normalized = ArrayList<String>(segments.size)
            for (seg in segments) {
                if (seg.isEmpty() || seg == "." || seg == "..") {
                    return null
                }
                normalized.add(seg)
            }

            return normalized.joinToString("/")
        }

        internal fun resolveMimeAndEncoding(path: String): Pair<String, String?> {
            val lower = path.lowercase(Locale.US)
            return when {
                lower.endsWith(".wasm") -> "application/wasm" to null
                lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript" to "utf-8"
                lower.endsWith(".css") -> "text/css" to "utf-8"
                lower.endsWith(".html") || lower.endsWith(".htm") -> "text/html" to "utf-8"
                lower.endsWith(".bundle") -> "application/octet-stream" to null
                lower.endsWith(".png") -> "image/png" to null
                lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg" to null
                lower.endsWith(".webp") -> "image/webp" to null
                lower.endsWith(".gif") -> "image/gif" to null
                lower.endsWith(".svg") -> "image/svg+xml" to "utf-8"
                lower.endsWith(".json") -> "application/json" to "utf-8"
                lower.endsWith(".ico") -> "image/x-icon" to null
                lower.endsWith(".woff2") -> "font/woff2" to null
                lower.endsWith(".woff") -> "font/woff" to null
                lower.endsWith(".ttf") -> "font/ttf" to null
                lower.endsWith(".txt") -> "text/plain" to "utf-8"
                else -> "application/octet-stream" to null
            }
        }
    }
}
