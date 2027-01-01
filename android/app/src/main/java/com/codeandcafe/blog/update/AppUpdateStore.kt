package com.codeandcafe.blog.update

import android.content.Context
import android.content.SharedPreferences

/** Remembers the last manifest and what the user already saw, across app restarts. */
internal class AppUpdateStore(context: Context) {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    val lastSuccessMs: Long get() = prefs.getLong(KEY_LAST_SUCCESS, 0L)
    val lastAttemptMs: Long get() = prefs.getLong(KEY_LAST_ATTEMPT, 0L)
    val notifiedVersionCode: Int get() = prefs.getInt(KEY_NOTIFIED_VERSION, 0)

    fun readInfo(): AppUpdateInfo? = AppUpdateRules.parseManifest(prefs.getString(KEY_MANIFEST, null))

    fun recordAttempt(nowMs: Long) {
        prefs.edit().putLong(KEY_LAST_ATTEMPT, nowMs).apply()
    }

    fun recordManifest(raw: String, nowMs: Long) {
        prefs.edit().putString(KEY_MANIFEST, raw).putLong(KEY_LAST_SUCCESS, nowMs).apply()
    }

    fun snooze(versionCode: Int, nowMs: Long) {
        prefs.edit()
            .putInt(KEY_SNOOZED_VERSION, versionCode)
            .putLong(KEY_SNOOZED_AT, nowMs)
            .apply()
    }

    fun isSnoozed(versionCode: Int, nowMs: Long): Boolean = AppUpdateRules.isSnoozed(
        versionCode = versionCode,
        snoozedVersionCode = prefs.getInt(KEY_SNOOZED_VERSION, 0),
        snoozedAtMs = prefs.getLong(KEY_SNOOZED_AT, 0L),
        nowMs = nowMs,
    )

    fun markNotified(versionCode: Int) {
        prefs.edit().putInt(KEY_NOTIFIED_VERSION, versionCode).apply()
    }

    private companion object {
        const val PREFS_NAME = "cnc_app_update"
        const val KEY_MANIFEST = "manifest"
        const val KEY_LAST_SUCCESS = "last_success_ms"
        const val KEY_LAST_ATTEMPT = "last_attempt_ms"
        const val KEY_SNOOZED_VERSION = "snoozed_version"
        const val KEY_SNOOZED_AT = "snoozed_at_ms"
        const val KEY_NOTIFIED_VERSION = "notified_version"
    }
}
