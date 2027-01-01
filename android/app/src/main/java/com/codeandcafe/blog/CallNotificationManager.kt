package com.codeandcafe.blog

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.abs

/**
 * Manages high-priority incoming call notifications (`incoming_calls` channel) and
 * Bubble/Notification -> [MainActivity] call deep-link handoff (`ACTION_OPEN_CALL`).
 */
class CallNotificationManager(context: Context) {

    private val appContext = context.applicationContext
    private val notificationManager: NotificationManager? =
        appContext.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager

    data class IncomingCallPayload(
        val callId: String,
        val conversationId: String,
        val callType: String,
        val callerName: String,
        val conversationTitle: String = "",
        val isGroup: Boolean = false,
    )

    fun ensureChannel() {
        ensureIncomingCallChannel()
        ensureActiveCallChannel()
    }

    private fun ensureIncomingCallChannel() {
        val nm = notificationManager ?: return
        if (nm.getNotificationChannel(CHANNEL_ID) != null) {
            return
        }
        val ringtoneUri = try {
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
        } catch (_: Throwable) {
            null
        }
        val audioAttributes = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()

        val channel = NotificationChannel(
            CHANNEL_ID,
            appContext.getString(R.string.call_incoming_channel_name),
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = appContext.getString(R.string.call_incoming_channel_description)
            enableVibration(true)
            vibrationPattern = INCOMING_VIBRATION_PATTERN
            setSound(ringtoneUri, audioAttributes)
            setShowBadge(true)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                setAllowBubbles(false)
            }
        }
        nm.createNotificationChannel(channel)
    }

    private fun ensureActiveCallChannel() {
        val nm = notificationManager ?: return
        if (nm.getNotificationChannel(ACTIVE_CALL_CHANNEL_ID) != null) {
            return
        }
        val channel = NotificationChannel(
            ACTIVE_CALL_CHANNEL_ID,
            appContext.getString(R.string.call_active_channel_name),
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = appContext.getString(R.string.call_active_channel_description)
            setShowBadge(false)
            setSound(null, null)
            enableVibration(false)
            enableLights(false)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                setAllowBubbles(false)
            }
        }
        nm.createNotificationChannel(channel)
    }

    fun showIncomingCall(payload: IncomingCallPayload): Boolean {
        val callId = payload.callId.trim()
        val conversationId = payload.conversationId.trim()
        if (callId.isEmpty() || conversationId.isEmpty()) {
            return false
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(
                appContext,
                Manifest.permission.POST_NOTIFICATIONS,
            ) != PackageManager.PERMISSION_GRANTED
        ) {
            return false
        }

        ensureChannel()

        val normalizedCallType = normalizeCallType(payload.callType)
        val defaultCaller = appContext.getString(R.string.call_incoming_default_caller)
        val cleanCaller = payload.callerName.trim()
        val cleanTitle = payload.conversationTitle.trim()

        val contentTitle = if (payload.isGroup && cleanTitle.isNotEmpty()) {
            cleanTitle
        } else {
            cleanCaller.ifEmpty { cleanTitle }.ifEmpty { defaultCaller }
        }
        val callTypeLabel = if (normalizedCallType == CALL_TYPE_VIDEO) {
            appContext.getString(R.string.call_incoming_video_text)
        } else {
            appContext.getString(R.string.call_incoming_audio_text)
        }
        val contentText = if (
            payload.isGroup &&
            cleanCaller.isNotEmpty() &&
            !cleanCaller.equals(contentTitle, ignoreCase = true)
        ) {
            "$cleanCaller · $callTypeLabel"
        } else {
            callTypeLabel
        }

        val incomingActionJson = buildCallActionJson(
            conversationId = conversationId,
            callId = callId,
            callType = normalizedCallType,
            action = CALL_ACTION_INCOMING,
        )
        val joinActionJson = buildCallActionJson(
            conversationId = conversationId,
            callId = callId,
            callType = normalizedCallType,
            action = CALL_ACTION_JOIN,
        )

        val bodyIntent = Intent(appContext, MainActivity::class.java).apply {
            action = ACTION_OPEN_CALL
            data = buildCallDeepLinkUri(callId, CALL_ACTION_INCOMING)
            putExtra(EXTRA_CALL_ACTION_JSON, incomingActionJson)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val answerIntent = Intent(appContext, MainActivity::class.java).apply {
            action = ACTION_OPEN_CALL
            data = buildCallDeepLinkUri(callId, CALL_ACTION_JOIN)
            putExtra(EXTRA_CALL_ACTION_JSON, joinActionJson)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val declineIntent = Intent(appContext, CallNotificationActionReceiver::class.java).apply {
            action = ACTION_DECLINE_CALL
            data = buildDeclineCallUri(callId)
            putExtra(EXTRA_CALL_ID, callId)
            putExtra(EXTRA_CONVERSATION_ID, conversationId)
        }

        val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val bodyPendingIntent = PendingIntent.getActivity(
            appContext,
            bodyRequestCodeForCall(callId),
            bodyIntent,
            pendingFlags,
        )
        val answerPendingIntent = PendingIntent.getActivity(
            appContext,
            answerRequestCodeForCall(callId),
            answerIntent,
            pendingFlags,
        )
        val declinePendingIntent = PendingIntent.getBroadcast(
            appContext,
            declineRequestCodeForCall(callId),
            declineIntent,
            pendingFlags,
        )

        val notification = NotificationCompat.Builder(appContext, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification_chat)
            .setContentTitle(contentTitle)
            .setContentText(contentText)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(true)
            .setTimeoutAfter(INCOMING_CALL_TIMEOUT_MS)
            .setContentIntent(bodyPendingIntent)
            .setFullScreenIntent(bodyPendingIntent, true)
            .addAction(
                0,
                appContext.getString(R.string.call_incoming_action_decline),
                declinePendingIntent,
            )
            .addAction(
                0,
                appContext.getString(R.string.call_incoming_action_answer),
                answerPendingIntent,
            )
            .build()
            .apply {
                // Loop ringtone continuously until answered, declined, or timed out (45s).
                flags = flags or Notification.FLAG_INSISTENT
            }

        val notificationId = notificationIdForCall(callId)
        return try {
            NotificationManagerCompat.from(appContext).notify(notificationId, notification)
            synchronized(activeCallsLock) {
                activeCallIds.add(callId)
            }
            true
        } catch (_: SecurityException) {
            false
        } catch (_: Throwable) {
            false
        }
    }

    fun cancelIncomingCall(callId: String? = null) {
        val compat = NotificationManagerCompat.from(appContext)
        val cleanId = callId?.trim().orEmpty()
        if (cleanId.isNotEmpty()) {
            synchronized(activeCallsLock) {
                activeCallIds.remove(cleanId)
            }
            try {
                compat.cancel(notificationIdForCall(cleanId))
            } catch (_: Throwable) {
                // Ignore cancellation failures.
            }
            return
        }

        val tracked = synchronized(activeCallsLock) {
            val copy = ArrayList(activeCallIds)
            activeCallIds.clear()
            copy
        }
        for (trackedCallId in tracked) {
            try {
                compat.cancel(notificationIdForCall(trackedCallId))
            } catch (_: Throwable) {
                // Ignore individual cancellation failures.
            }
        }
        val nm = notificationManager ?: return
        try {
            for (sbn in nm.activeNotifications) {
                if (sbn.notification?.channelId == CHANNEL_ID) {
                    compat.cancel(sbn.tag, sbn.id)
                }
            }
        } catch (_: Throwable) {
            // Ignore activeNotifications read errors on restricted OEMs.
        }
    }

    fun showOngoingCall(title: String? = null, isVideo: Boolean = false): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(
                appContext,
                Manifest.permission.POST_NOTIFICATIONS,
            ) != PackageManager.PERMISSION_GRANTED
        ) {
            return false
        }

        val notification = buildOngoingCallNotification(title, isVideo)
        return try {
            NotificationManagerCompat.from(appContext).notify(ACTIVE_CALL_NOTIFICATION_ID, notification)
            true
        } catch (_: SecurityException) {
            false
        } catch (_: Throwable) {
            false
        }
    }

    fun buildOngoingCallNotification(title: String? = null, isVideo: Boolean = false): Notification {
        ensureActiveCallChannel()

        val contentTitle = title?.trim().orEmpty()
            .ifEmpty { appContext.getString(R.string.call_active_default_title) }
        val contentText = if (isVideo) {
            appContext.getString(R.string.call_active_video_text)
        } else {
            appContext.getString(R.string.call_active_audio_text)
        }

        val returnIntent = Intent(appContext, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val returnPendingIntent = PendingIntent.getActivity(
            appContext,
            ACTIVE_CALL_REQUEST_CODE,
            returnIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val texts = NativeTexts.forLocale(SecurePrefsVault(appContext).getLocale())
        return NotificationCompat.Builder(appContext, ACTIVE_CALL_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification_chat)
            .setContentTitle(contentTitle)
            .setContentText(contentText)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setSilent(true)
            .setUsesChronometer(true)
            .setWhen(ongoingCallStartedAt())
            .setContentIntent(returnPendingIntent)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(
                R.drawable.ic_call_end,
                texts.hangUp,
                buildCallControlPendingIntent(appContext, CALL_CONTROL_LEAVE),
            )
            .build()
    }

    fun cancelOngoingCall() {
        ongoingCallStartedAtMs.set(0L)
        try {
            NotificationManagerCompat.from(appContext).cancel(ACTIVE_CALL_NOTIFICATION_ID)
        } catch (_: Throwable) {
            // Ignore cancellation failures.
        }
    }

    companion object {
        const val CHANNEL_ID = "incoming_calls"
        const val ACTIVE_CALL_CHANNEL_ID = "active_calls"
        const val ACTION_OPEN_CALL = "com.codeandcafe.blog.action.OPEN_CALL"
        const val ACTION_DECLINE_CALL = "com.codeandcafe.blog.action.DECLINE_CALL"
        const val EXTRA_CALL_ACTION_JSON = "com.codeandcafe.blog.extra.CALL_ACTION_JSON"
        const val EXTRA_CALL_ID = "com.codeandcafe.blog.extra.CALL_ID"
        const val EXTRA_CONVERSATION_ID = "com.codeandcafe.blog.extra.CONVERSATION_ID"

        const val ACTION_CALL_CONTROL = "com.codeandcafe.blog.action.CALL_CONTROL"
        const val EXTRA_CALL_CONTROL = "com.codeandcafe.blog.extra.CALL_CONTROL"
        const val CALL_CONTROL_TOGGLE_MIC = "toggle_mic"
        const val CALL_CONTROL_LEAVE = "leave"

        const val CALL_TYPE_AUDIO = "audio"
        const val CALL_TYPE_VIDEO = "video"

        const val CALL_ACTION_INCOMING = "incoming"
        const val CALL_ACTION_START = "start"
        const val CALL_ACTION_JOIN = "join"
        const val CALL_ACTION_DECLINE = "decline"

        const val INCOMING_CALL_TIMEOUT_MS = 45_000L

        private val INCOMING_VIBRATION_PATTERN = longArrayOf(0L, 450L, 250L, 450L)

        // Disjoint from ChatBubbleManager (20k/40k/60k) and ChatBubbleSseService (19_901..19_902).
        internal const val ACTIVE_CALL_NOTIFICATION_ID = 79_900
        private const val ACTIVE_CALL_REQUEST_CODE = 79_901
        private const val CALL_TOGGLE_MIC_REQUEST_CODE = 79_902
        private const val CALL_LEAVE_REQUEST_CODE = 79_903
        private const val CALL_NOTIFICATION_ID_BASE = 80_000
        private const val CALL_BODY_REQUEST_CODE_BASE = 100_000
        private const val CALL_ANSWER_REQUEST_CODE_BASE = 120_000
        private const val CALL_DECLINE_REQUEST_CODE_BASE = 140_000
        private const val REQUEST_CODE_MASK = 0x00003FFF

        private val activeCallsLock = Any()
        private val activeCallIds = LinkedHashSet<String>()
        private val ongoingCallStartedAtMs = AtomicLong(0L)

        /** Keeps the call timer running when the notification is updated during the call. */
        private fun ongoingCallStartedAt(): Long {
            ongoingCallStartedAtMs.compareAndSet(0L, System.currentTimeMillis())
            return ongoingCallStartedAtMs.get()
        }

        /** Mute and hang up buttons of the floating window and the ongoing call notification. */
        internal fun buildCallControlPendingIntent(context: Context, control: String): PendingIntent {
            val appCtx = context.applicationContext
            val intent = Intent(appCtx, CallNotificationActionReceiver::class.java).apply {
                action = ACTION_CALL_CONTROL
                putExtra(EXTRA_CALL_CONTROL, control)
            }
            return PendingIntent.getBroadcast(
                appCtx,
                if (control == CALL_CONTROL_LEAVE) {
                    CALL_LEAVE_REQUEST_CODE
                } else {
                    CALL_TOGGLE_MIC_REQUEST_CODE
                },
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        }

        fun extractCallActionJson(intent: Intent?): String? {
            if (intent == null) return null
            val raw = intent.getStringExtra(EXTRA_CALL_ACTION_JSON)?.trim()
            return raw?.takeIf { it.isNotEmpty() }
        }

        fun openCallInMainApp(hostContext: Context, payloadJson: String): Boolean {
            val cleanJson = payloadJson.trim()
            if (cleanJson.isEmpty()) return false
            val intent = Intent(hostContext, MainActivity::class.java).apply {
                action = ACTION_OPEN_CALL
                putExtra(EXTRA_CALL_ACTION_JSON, cleanJson)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            return try {
                hostContext.startActivity(intent)
                true
            } catch (_: ActivityNotFoundException) {
                false
            } catch (_: Throwable) {
                false
            }
        }

        internal fun normalizeCallType(raw: String?): String {
            return if (raw?.trim().equals(CALL_TYPE_VIDEO, ignoreCase = true)) {
                CALL_TYPE_VIDEO
            } else {
                CALL_TYPE_AUDIO
            }
        }

        internal fun normalizeCallAction(raw: String?): String {
            return when (raw?.trim()?.lowercase()) {
                CALL_ACTION_START -> CALL_ACTION_START
                CALL_ACTION_JOIN -> CALL_ACTION_JOIN
                else -> CALL_ACTION_INCOMING
            }
        }

        internal fun buildCallActionJson(
            conversationId: String,
            callId: String? = null,
            callType: String? = null,
            action: String = CALL_ACTION_INCOMING,
        ): String {
            val cleanConvId = conversationId.trim()
            val cleanCallId = callId?.trim().orEmpty()
            val normalizedType = normalizeCallType(callType)
            val normalizedAction = normalizeCallAction(action)
            val sb = StringBuilder(128)
            sb.append("{\"conversationId\":\"").append(escapeJsonString(cleanConvId)).append("\"")
            if (cleanCallId.isNotEmpty()) {
                sb.append(",\"callId\":\"").append(escapeJsonString(cleanCallId)).append("\"")
            }
            sb.append(",\"callType\":\"").append(normalizedType).append("\"")
            sb.append(",\"action\":\"").append(normalizedAction).append("\"}")
            return sb.toString()
        }

        internal fun notificationIdForCall(callId: String): Int {
            val slot = abs(callId.trim().hashCode()) and REQUEST_CODE_MASK
            return CALL_NOTIFICATION_ID_BASE + slot
        }

        internal fun bodyRequestCodeForCall(callId: String): Int {
            val slot = abs(callId.trim().hashCode()) and REQUEST_CODE_MASK
            return CALL_BODY_REQUEST_CODE_BASE + slot
        }

        internal fun answerRequestCodeForCall(callId: String): Int {
            val slot = abs(callId.trim().hashCode()) and REQUEST_CODE_MASK
            return CALL_ANSWER_REQUEST_CODE_BASE + slot
        }

        internal fun declineRequestCodeForCall(callId: String): Int {
            val slot = abs(callId.trim().hashCode()) and REQUEST_CODE_MASK
            return CALL_DECLINE_REQUEST_CODE_BASE + slot
        }

        internal fun buildCallDeepLinkUri(callId: String, action: String): Uri {
            return Uri.Builder()
                .scheme("https")
                .authority(MobileWebViewHost.APP_DOMAIN)
                .path("/_mobile/call")
                .appendQueryParameter("callId", callId.trim())
                .appendQueryParameter("action", normalizeCallAction(action))
                .build()
        }

        internal fun buildDeclineCallUri(callId: String): Uri {
            return Uri.Builder()
                .scheme("https")
                .authority(MobileWebViewHost.APP_DOMAIN)
                .path("/_mobile/call")
                .appendQueryParameter("callId", callId.trim())
                .appendQueryParameter("action", CALL_ACTION_DECLINE)
                .build()
        }

        internal fun escapeJsonString(input: String): String {
            val out = StringBuilder(input.length + 8)
            for (ch in input) {
                when (ch) {
                    '\\' -> out.append("\\\\")
                    '"' -> out.append("\\\"")
                    '\b' -> out.append("\\b")
                    '\u000C' -> out.append("\\f")
                    '\n' -> out.append("\\n")
                    '\r' -> out.append("\\r")
                    '\t' -> out.append("\\t")
                    else -> {
                        if (ch.code < 0x20) {
                            out.append("\\u").append(ch.code.toString(16).padStart(4, '0'))
                        } else {
                            out.append(ch)
                        }
                    }
                }
            }
            return out.toString()
        }
    }
}
