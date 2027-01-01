package com.codeandcafe.blog.update

import android.content.Context
import com.codeandcafe.blog.BuildConfig
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/** Downloads the release manifest. Blocking calls: never use on the main thread. */
internal class AppUpdateChecker(context: Context) {
    private val store = AppUpdateStore(context)

    /** Returns the newest known release, or null when it could not be read. */
    fun fetchLatest(): AppUpdateInfo? {
        store.recordAttempt(System.currentTimeMillis())
        val raw = download() ?: return null
        val info = AppUpdateRules.parseManifest(raw) ?: return null
        store.recordManifest(raw, System.currentTimeMillis())
        return info
    }

    private fun download(): String? {
        var connection: HttpURLConnection? = null
        return try {
            connection = (URL(AppUpdateRules.MANIFEST_URL).openConnection() as HttpURLConnection).apply {
                connectTimeout = TIMEOUT_MS
                readTimeout = TIMEOUT_MS
                instanceFollowRedirects = false
                useCaches = false
                setRequestProperty("Accept", "application/json")
                setRequestProperty("User-Agent", "cnc-blog-android/${BuildConfig.VERSION_NAME}")
            }
            if (connection.responseCode != HttpURLConnection.HTTP_OK) return null
            val bytes = connection.inputStream.use { input ->
                val buffer = ByteArray(AppUpdateRules.MAX_MANIFEST_BYTES + 1)
                var total = 0
                while (total < buffer.size) {
                    val read = input.read(buffer, total, buffer.size - total)
                    if (read < 0) break
                    total += read
                }
                if (total > AppUpdateRules.MAX_MANIFEST_BYTES) return null
                buffer.copyOf(total)
            }
            String(bytes, Charsets.UTF_8)
        } catch (_: Throwable) {
            null
        } finally {
            connection?.disconnect()
        }
    }

    companion object {
        private const val TIMEOUT_MS = 10_000

        val executor = Executors.newSingleThreadExecutor { runnable ->
            Thread(runnable, "cnc-app-update").apply { isDaemon = true }
        }
    }
}
