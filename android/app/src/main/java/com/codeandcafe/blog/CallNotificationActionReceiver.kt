package com.codeandcafe.blog

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

/**
 * Handles the mute and hang up buttons of the floating call window and ongoing call notification,
 * and inline incoming call notification actions (such as "Decline") without launching
 * [MainActivity]. Immediately cancels the ringing notification and posts an authenticated
 * `POST /api/chat/calls/{callId}/decline` request on a background thread via [goAsync].
 */
class CallNotificationActionReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action == CallNotificationManager.ACTION_CALL_CONTROL) {
            val control = intent.getStringExtra(CallNotificationManager.EXTRA_CALL_CONTROL).orEmpty()
            val delivered = MainActivity.dispatchCallControl(control)
            if (!delivered && control == CallNotificationManager.CALL_CONTROL_LEAVE) {
                // No screen owns the call any more: never leave a dead call notification behind.
                ActiveCallService.stop(context)
            }
            return
        }
        if (intent?.action != CallNotificationManager.ACTION_DECLINE_CALL) {
            return
        }

        val appCtx = context.applicationContext
        val callId = intent.getStringExtra(CallNotificationManager.EXTRA_CALL_ID)?.trim().orEmpty()
        val callNotificationManager = CallNotificationManager(appCtx)
        callNotificationManager.cancelIncomingCall(callId.ifEmpty { null })

        if (callId.isEmpty()) {
            return
        }

        val pendingResult = goAsync()
        val worker = Thread(
            {
                try {
                    val token = SecurePrefsVault(appCtx).getToken()?.trim().orEmpty()
                    if (token.isNotEmpty()) {
                        postDeclineCall(BuildConfig.API_BASE_URL, callId, token)
                    }
                } catch (_: Throwable) {
                    // Best-effort decline; notification is already dismissed.
                } finally {
                    try {
                        pendingResult.finish()
                    } catch (_: Throwable) {
                        // Ignore duplicate finish errors.
                    }
                }
            },
            "cnc-call-decline",
        ).apply {
            isDaemon = true
        }
        worker.start()
    }

    private fun postDeclineCall(apiBaseUrl: String, callId: String, token: String) {
        var connection: HttpURLConnection? = null
        try {
            val declineUrl = buildDeclineCallUrl(apiBaseUrl, callId)
            connection = (URL(declineUrl).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = DECLINE_TIMEOUT_MS
                readTimeout = DECLINE_TIMEOUT_MS
                useCaches = false
                doOutput = true
                setFixedLengthStreamingMode(0)
                setRequestProperty("Authorization", "Bearer $token")
                setRequestProperty("Accept", "application/json")
            }
            connection.connect()
            // Trigger HTTP execution and drain status cleanly.
            connection.responseCode
        } catch (_: Throwable) {
            // Non-fatal if device is temporarily offline or call already ended.
        } finally {
            try {
                connection?.disconnect()
            } catch (_: Throwable) {
                // Ignore disconnect errors.
            }
        }
    }

    companion object {
        private const val DECLINE_TIMEOUT_MS = 8_000

        internal fun buildDeclineCallUrl(apiBaseUrl: String, callId: String): String {
            val cleanBase = apiBaseUrl.trim().trimEnd('/')
            val encodedId = URLEncoder.encode(callId.trim(), StandardCharsets.UTF_8.name())
            return "$cleanBase/api/chat/calls/$encodedId/decline"
        }
    }
}
