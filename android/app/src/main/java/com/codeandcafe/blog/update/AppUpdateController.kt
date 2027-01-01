package com.codeandcafe.blog.update

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import androidx.appcompat.app.AppCompatActivity
import com.codeandcafe.blog.BuildConfig

/**
 * Connects the release manifest to the in-app notice drawn by the web shell.
 *
 * The web shell only receives display data and asks for actions; the download address always
 * comes from the verified manifest kept on the native side.
 */
internal class AppUpdateController(
    private val activity: AppCompatActivity,
    private val dispatchToWeb: (String) -> Unit,
) {
    private val store = AppUpdateStore(activity)
    private val checker = AppUpdateChecker(activity)
    private var webReady = false
    private var offeredVersionCode = 0
    private var openRequested = false

    fun onWebReady() {
        webReady = true
        // A reloaded page lost its notice: offer it again.
        offeredVersionCode = 0
        AppUpdateJobService.schedule(activity)
        refresh()
    }

    fun onResume() {
        if (webReady) refresh()
    }

    /** The user tapped the system notification: show the notice even when it was snoozed. */
    fun onOpenRequested() {
        openRequested = true
        if (webReady) refresh()
    }

    fun checkNow(): Boolean {
        runInBackground {
            val info = checker.fetchLatest()
            val status = when {
                AppUpdateRules.isNewer(info ?: store.readInfo(), BuildConfig.VERSION_CODE) ->
                    STATUS_AVAILABLE
                info != null -> STATUS_LATEST
                else -> STATUS_ERROR
            }
            dispatch(status, manual = true, info = info ?: store.readInfo())
        }
        return true
    }

    fun snooze(): Boolean {
        val info = store.readInfo() ?: return false
        store.snooze(info.versionCode, System.currentTimeMillis())
        AppUpdateNotifier(activity).cancel()
        return true
    }

    fun startDownload(): Boolean {
        val info = store.readInfo()
        if (info == null || !AppUpdateRules.isNewer(info, BuildConfig.VERSION_CODE)) return false
        AppUpdateNotifier(activity).cancel()
        activity.runOnUiThread {
            try {
                activity.startActivity(
                    Intent(Intent.ACTION_VIEW, Uri.parse(info.downloadUrl))
                        .addCategory(Intent.CATEGORY_BROWSABLE),
                )
            } catch (_: ActivityNotFoundException) {
                // No browser installed: the notice stays available from the version row.
            }
        }
        return true
    }

    private fun refresh() {
        val forceOpen = openRequested
        openRequested = false
        runInBackground {
            val now = System.currentTimeMillis()
            offer(store.readInfo(), now, forceOpen)
            if (AppUpdateRules.isCheckDue(now, store.lastSuccessMs, store.lastAttemptMs)) {
                offer(checker.fetchLatest(), System.currentTimeMillis(), forceOpen)
            }
        }
    }

    private fun offer(info: AppUpdateInfo?, nowMs: Long, forceOpen: Boolean) {
        if (info == null || !AppUpdateRules.isNewer(info, BuildConfig.VERSION_CODE)) return
        if (!forceOpen) {
            if (offeredVersionCode == info.versionCode) return
            if (store.isSnoozed(info.versionCode, nowMs)) return
        }
        offeredVersionCode = info.versionCode
        dispatch(STATUS_AVAILABLE, manual = forceOpen, info = info)
    }

    private fun dispatch(status: String, manual: Boolean, info: AppUpdateInfo?) {
        val json = AppUpdateRules.buildEventJson(
            status = status,
            manual = manual,
            installedVersionName = BuildConfig.VERSION_NAME,
            installedVersionCode = BuildConfig.VERSION_CODE,
            info = info.takeIf { status == STATUS_AVAILABLE },
        )
        activity.runOnUiThread {
            if (!activity.isFinishing && !activity.isDestroyed) dispatchToWeb(json)
        }
    }

    private fun runInBackground(block: () -> Unit) {
        try {
            AppUpdateChecker.executor.execute {
                try {
                    block()
                } catch (_: Throwable) {
                    // A failed check must never affect the app.
                }
            }
        } catch (_: Throwable) {
            // Executor unavailable during process teardown.
        }
    }

    private companion object {
        const val STATUS_AVAILABLE = "available"
        const val STATUS_LATEST = "latest"
        const val STATUS_ERROR = "error"
    }
}
