package com.codeandcafe.blog

import android.Manifest
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Foreground service that exists only while a call is connected.
 *
 * Android 11+ silences the microphone of an app as soon as it leaves the screen unless a
 * `microphone` foreground service is running, so this service is what lets the other side keep
 * hearing the user after they go Home, lock the phone, or close the picture-in-picture window.
 * It also owns the ongoing call notification (return to call, hang up).
 */
class ActiveCallService : Service() {

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        val manager = CallNotificationManager(this)
        val isVideo = intent.getBooleanExtra(EXTRA_IS_VIDEO, false)
        try {
            ServiceCompat.startForeground(
                this,
                CallNotificationManager.ACTIVE_CALL_NOTIFICATION_ID,
                manager.buildOngoingCallNotification(title = null, isVideo = isVideo),
                resolveForegroundType(
                    sdkInt = Build.VERSION.SDK_INT,
                    hasMicrophonePermission = ContextCompat.checkSelfPermission(
                        this,
                        Manifest.permission.RECORD_AUDIO,
                    ) == PackageManager.PERMISSION_GRANTED,
                ),
            )
        } catch (_: Throwable) {
            // The call still works in the foreground; keep at least the normal notification.
            manager.showOngoingCall(title = null, isVideo = isVideo)
            stopSelf()
        }
        return START_NOT_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    companion object {
        private const val EXTRA_IS_VIDEO = "com.codeandcafe.blog.extra.CALL_IS_VIDEO"

        /**
         * Must be called while the app is on screen (a call always starts there). Uses
         * [Context.startService] on purpose: a refused start is then a recoverable error here
         * instead of a system-initiated crash.
         */
        fun start(context: Context, isVideo: Boolean): Boolean {
            val appCtx = context.applicationContext
            return try {
                appCtx.startService(
                    Intent(appCtx, ActiveCallService::class.java)
                        .putExtra(EXTRA_IS_VIDEO, isVideo),
                )
                true
            } catch (_: Throwable) {
                CallNotificationManager(appCtx).showOngoingCall(title = null, isVideo = isVideo)
                false
            }
        }

        fun stop(context: Context) {
            val appCtx = context.applicationContext
            try {
                appCtx.stopService(Intent(appCtx, ActiveCallService::class.java))
            } catch (_: Throwable) {
                // Ignore stop failures during teardown.
            }
            CallNotificationManager(appCtx).cancelOngoingCall()
        }

        internal fun resolveForegroundType(sdkInt: Int, hasMicrophonePermission: Boolean): Int {
            return if (sdkInt >= Build.VERSION_CODES.R && hasMicrophonePermission) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            } else {
                0
            }
        }
    }
}
