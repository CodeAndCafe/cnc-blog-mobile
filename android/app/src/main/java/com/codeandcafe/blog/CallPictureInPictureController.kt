package com.codeandcafe.blog

import android.app.AppOpsManager
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings
import android.util.Rational
import androidx.appcompat.app.AppCompatActivity

/** What the call screen currently shows, reported by the web shell. */
data class CallSurfaceState(
    val isVideo: Boolean = false,
    val micEnabled: Boolean = true,
    val videoWidth: Int = 0,
    val videoHeight: Int = 0,
)

/**
 * Keeps an active call visible in a small floating window after the user leaves the app.
 *
 * - Leaving with Home or the recents gesture shrinks the call automatically (Android 12+ uses
 *   auto-enter for a smooth gesture transition, older versions use `onUserLeaveHint`).
 * - The call screen can also request the window explicitly.
 * - The window offers two controls: mute and hang up.
 *
 * All methods must run on the main thread.
 */
internal class CallPictureInPictureController(private val activity: AppCompatActivity) {

    private var callActive = false
    private var surface = CallSurfaceState()
    private var suspendedUntilResume = false

    fun isSupported(): Boolean {
        return activity.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
    }

    /** False when the user switched picture-in-picture off for this app in Android settings. */
    fun isAllowed(): Boolean {
        val appOps = activity.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager
            ?: return true
        val mode = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                appOps.unsafeCheckOpNoThrow(
                    AppOpsManager.OPSTR_PICTURE_IN_PICTURE,
                    Process.myUid(),
                    activity.packageName,
                )
            } else {
                @Suppress("DEPRECATION")
                appOps.checkOpNoThrow(
                    AppOpsManager.OPSTR_PICTURE_IN_PICTURE,
                    Process.myUid(),
                    activity.packageName,
                )
            }
        } catch (_: Throwable) {
            AppOpsManager.MODE_ALLOWED
        }
        return mode == AppOpsManager.MODE_ALLOWED || mode == AppOpsManager.MODE_DEFAULT
    }

    fun onCallActiveChanged(active: Boolean) {
        callActive = active
        if (!active) {
            surface = CallSurfaceState()
            suspendedUntilResume = false
        }
        applyParams()
    }

    fun onSurfaceChanged(next: CallSurfaceState) {
        if (surface == next) return
        surface = next
        if (callActive) applyParams()
    }

    /** Opening a file picker or a permission dialog is not "leaving the app". */
    fun suspendUntilResume() {
        if (!callActive || suspendedUntilResume) return
        suspendedUntilResume = true
        applyParams()
    }

    fun onResume() {
        if (!suspendedUntilResume) return
        suspendedUntilResume = false
        applyParams()
    }

    fun onUserLeaveHint() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) return
        if (shouldAutoEnter()) {
            enter()
        }
    }

    fun enter(): Boolean {
        if (!callActive || !isSupported() || !isAllowed()) return false
        if (activity.isFinishing || activity.isDestroyed) return false
        if (activity.isInPictureInPictureMode) return true
        return try {
            activity.enterPictureInPictureMode(buildParams())
        } catch (_: Throwable) {
            false
        }
    }

    fun openSettings() {
        val packageUri = Uri.parse("package:${activity.packageName}")
        for (action in listOf(
            ACTION_PICTURE_IN_PICTURE_SETTINGS,
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
        )) {
            try {
                activity.startActivity(Intent(action, packageUri))
                return
            } catch (_: Throwable) {
                // Try the next, more generic settings screen.
            }
        }
    }

    private fun shouldAutoEnter(): Boolean = callActive && !suspendedUntilResume

    private fun applyParams() {
        if (activity.isFinishing || activity.isDestroyed || !isSupported()) return
        try {
            activity.setPictureInPictureParams(buildParams())
        } catch (_: Throwable) {
            // Some OEM builds reject parameters while the window is animating.
        }
    }

    private fun buildParams(): PictureInPictureParams {
        val (width, height) = resolveAspectRatio(surface.videoWidth, surface.videoHeight)
        val builder = PictureInPictureParams.Builder()
            .setAspectRatio(Rational(width, height))
            .setActions(buildActions())
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setAutoEnterEnabled(shouldAutoEnter())
            builder.setSeamlessResizeEnabled(false)
        }
        return builder.build()
    }

    private fun buildActions(): List<RemoteAction> {
        if (!callActive) return emptyList()
        val texts = NativeTexts.forLocale(SecurePrefsVault(activity).getLocale())
        val micLabel = if (surface.micEnabled) texts.muteMic else texts.unmuteMic
        val actions = listOf(
            buildAction(
                iconRes = if (surface.micEnabled) R.drawable.ic_call_mic else R.drawable.ic_call_mic_off,
                label = micLabel,
                control = CallNotificationManager.CALL_CONTROL_TOGGLE_MIC,
            ),
            buildAction(
                iconRes = R.drawable.ic_call_end,
                label = texts.hangUp,
                control = CallNotificationManager.CALL_CONTROL_LEAVE,
            ),
        )
        return actions.take(activity.maxNumPictureInPictureActions.coerceAtLeast(0))
    }

    private fun buildAction(iconRes: Int, label: String, control: String): RemoteAction {
        return RemoteAction(
            Icon.createWithResource(activity, iconRes),
            label,
            label,
            CallNotificationManager.buildCallControlPendingIntent(activity, control),
        )
    }

    companion object {
        private const val ACTION_PICTURE_IN_PICTURE_SETTINGS =
            "android.settings.PICTURE_IN_PICTURE_SETTINGS"

        private const val MAX_RATIO = 16f / 9f

        /**
         * Shape of the floating window: follows the video within 9:16..16:9 (Android rejects
         * ratios beyond 2.39:1) and is a compact square for voice-only calls.
         */
        internal fun resolveAspectRatio(videoWidth: Int, videoHeight: Int): Pair<Int, Int> {
            if (videoWidth <= 0 || videoHeight <= 0) return 1 to 1
            val ratio = videoWidth.toFloat() / videoHeight.toFloat()
            return when {
                ratio >= MAX_RATIO -> 16 to 9
                ratio <= 1f / MAX_RATIO -> 9 to 16
                else -> videoWidth to videoHeight
            }
        }
    }
}
