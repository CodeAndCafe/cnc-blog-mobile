package com.codeandcafe.blog.update

import com.codeandcafe.blog.BuildConfig
import com.codeandcafe.blog.MiniJson
import java.net.URI

/** A published app version that can be offered to the user. */
internal data class AppUpdateInfo(
    val versionCode: Int,
    val versionName: String,
    val downloadUrl: String,
    val sizeBytes: Long,
    val changelog: Map<String, List<String>>,
)

/**
 * Pure rules for the "new version" notice, free of Android classes so they run in JVM tests.
 * The manifest comes from the network, so every field is checked before it is trusted.
 */
internal object AppUpdateRules {
    const val MANIFEST_URL =
        "https://s3.codeandcafe.com/cnc-blog/releases/android/latest.json"
    const val PACKAGE_ID = BuildConfig.APPLICATION_ID

    const val CHECK_INTERVAL_MS = 6L * 60L * 60L * 1000L
    const val RETRY_INTERVAL_MS = 15L * 60L * 1000L
    const val SNOOZE_MS = 3L * 24L * 60L * 60L * 1000L

    const val MAX_MANIFEST_BYTES = 64 * 1024
    private const val MAX_CHANGELOG_LINES = 8
    private const val MAX_CHANGELOG_LINE_LENGTH = 300
    private const val TRUSTED_DOMAIN = "codeandcafe.com"
    private val VERSION_NAME_REGEX = Regex("^[0-9A-Za-z][0-9A-Za-z._-]{0,31}$")
    private val LOCALES = listOf("vi", "en", "ja")

    fun parseManifest(raw: String?, packageId: String = PACKAGE_ID): AppUpdateInfo? {
        if (raw.isNullOrBlank()) return null
        val json = MiniJson.parseObject(raw) ?: return null
        if ((json["packageId"] as? String)?.trim() != packageId) return null
        val versionCode = (json["versionCode"] as? Number)?.toLong() ?: return null
        if (versionCode !in 1L..Int.MAX_VALUE.toLong()) return null
        val versionName = (json["versionName"] as? String)?.trim().orEmpty()
        if (!VERSION_NAME_REGEX.matches(versionName)) return null
        val downloadUrl = (json["downloadUrl"] as? String)?.trim().orEmpty()
        if (!isTrustedApkUrl(downloadUrl)) return null
        val changelogJson = json["changelog"] as? Map<*, *>
        val changelog = LOCALES.associateWith { locale ->
            (changelogJson?.get(locale) as? List<*>).orEmpty()
                .mapNotNull { (it as? String)?.trim()?.takeIf(String::isNotEmpty) }
                .take(MAX_CHANGELOG_LINES)
                .map { it.take(MAX_CHANGELOG_LINE_LENGTH) }
        }
        return AppUpdateInfo(
            versionCode = versionCode.toInt(),
            versionName = versionName,
            downloadUrl = downloadUrl,
            sizeBytes = ((json["sizeBytes"] as? Number)?.toLong() ?: 0L).coerceAtLeast(0L),
            changelog = changelog,
        )
    }

    fun isTrustedApkUrl(rawUrl: String): Boolean {
        val uri = try {
            URI(rawUrl)
        } catch (_: Throwable) {
            return false
        }
        val host = uri.host?.lowercase() ?: return false
        return uri.scheme.equals("https", ignoreCase = true) &&
            uri.userInfo == null &&
            uri.port == -1 &&
            (host == TRUSTED_DOMAIN || host.endsWith(".$TRUSTED_DOMAIN")) &&
            uri.path.orEmpty().endsWith(".apk")
    }

    fun isNewer(info: AppUpdateInfo?, installedVersionCode: Int): Boolean {
        return info != null && info.versionCode > installedVersionCode
    }

    /** Wait [CHECK_INTERVAL_MS] after a good check, but retry sooner when the last one failed. */
    fun isCheckDue(nowMs: Long, lastSuccessMs: Long, lastAttemptMs: Long): Boolean {
        // A clock moved back must not block checks forever.
        val sinceSuccess = nowMs - lastSuccessMs
        val sinceAttempt = nowMs - lastAttemptMs
        val successIsOld = lastSuccessMs <= 0L || sinceSuccess !in 0L until CHECK_INTERVAL_MS
        val attemptIsOld = lastAttemptMs <= 0L || sinceAttempt !in 0L until RETRY_INTERVAL_MS
        return successIsOld && attemptIsOld
    }

    /** "Later" hides one version for a while; a newer version is offered right away. */
    fun isSnoozed(
        versionCode: Int,
        snoozedVersionCode: Int,
        snoozedAtMs: Long,
        nowMs: Long,
    ): Boolean {
        if (versionCode != snoozedVersionCode) return false
        return nowMs - snoozedAtMs in 0L until SNOOZE_MS
    }

    fun buildEventJson(
        status: String,
        manual: Boolean,
        installedVersionName: String,
        installedVersionCode: Int,
        info: AppUpdateInfo?,
    ): String {
        val sb = StringBuilder(256)
        sb.append("{\"status\":").append(quote(status))
        sb.append(",\"manual\":").append(manual)
        sb.append(",\"installedVersionName\":").append(quote(installedVersionName))
        sb.append(",\"installedVersionCode\":").append(installedVersionCode)
        if (info != null) {
            sb.append(",\"versionName\":").append(quote(info.versionName))
            sb.append(",\"versionCode\":").append(info.versionCode)
            sb.append(",\"sizeBytes\":").append(info.sizeBytes)
            sb.append(",\"changelog\":{")
            info.changelog.entries.forEachIndexed { index, (locale, lines) ->
                if (index > 0) sb.append(',')
                sb.append(quote(locale)).append(":[")
                lines.forEachIndexed { lineIndex, line ->
                    if (lineIndex > 0) sb.append(',')
                    sb.append(quote(line))
                }
                sb.append(']')
            }
            sb.append('}')
        }
        sb.append('}')
        return sb.toString()
    }

    private fun quote(value: String): String {
        val sb = StringBuilder(value.length + 2).append('"')
        for (ch in value) {
            when {
                ch == '"' || ch == '\\' -> sb.append('\\').append(ch)
                ch.code < 0x20 || ch == '\u2028' || ch == '\u2029' ->
                    sb.append("\\u").append(ch.code.toString(16).padStart(4, '0'))
                else -> sb.append(ch)
            }
        }
        return sb.append('"').toString()
    }
}
