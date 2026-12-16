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

        val notification = NotificationCompat.Builder(appContext, ACTIVE_CALL_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification_chat)
            .setContentTitle(contentTitle)
            .setContentText(contentText)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setSilent(true)
            .setUsesChronometer(true)
            .setWhen(System.currentTimeMillis())
            .setContentIntent(returnPendingIntent)
            .build()

        return try {
            NotificationManagerCompat.from(appContext).notify(ACTIVE_CALL_NOTIFICATION_ID, notification)
            true
        } catch (_: SecurityException) {
            false
        } catch (_: Throwable) {
            false
        }
    }

    fun cancelOngoingCall() {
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
        private const val CALL_NOTIFICATION_ID_BASE = 80_000
        private const val CALL_BODY_REQUEST_CODE_BASE = 100_000
        private const val CALL_ANSWER_REQUEST_CODE_BASE = 120_000
        private const val CALL_DECLINE_REQUEST_CODE_BASE = 140_000
        private const val REQUEST_CODE_MASK = 0x00003FFF

        private val activeCallsLock = Any()
        private val activeCallIds = LinkedHashSet<String>()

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

/**
 * Lightweight, zero-dependency RFC 8259 JSON object parser so pure Kotlin SSE helpers
 * behave identically in Android runtime and JVM unit tests (where `org.json` is stubbed).
 */
internal object MiniJson {
    private const val MAX_INPUT_LENGTH = 65_536
    private const val MAX_DEPTH = 16

    fun parseObject(raw: String): Map<String, Any?>? {
        if (raw.isBlank() || raw.length > MAX_INPUT_LENGTH) return null
        return try {
            val reader = Reader(raw)
            reader.skipWhitespace()
            val value = reader.parseValue(0)
            reader.skipWhitespace()
            if (!reader.isAtEnd()) return null
            @Suppress("UNCHECKED_CAST")
            value as? Map<String, Any?>
        } catch (_: Throwable) {
            null
        }
    }

    fun Map<*, *>?.optTrimmedString(key: String): String {
        val raw = this?.get(key) as? String ?: return ""
        return raw.trim()
    }

    fun Map<*, *>?.optObject(key: String): Map<*, *>? {
        return this?.get(key) as? Map<*, *>
    }

    private class Reader(private val src: String) {
        private var pos: Int = 0

        fun isAtEnd(): Boolean = pos >= src.length

        fun skipWhitespace() {
            while (pos < src.length && src[pos].isWhitespace()) {
                pos += 1
            }
        }

        fun parseValue(depth: Int): Any? {
            if (depth > MAX_DEPTH) throw IllegalArgumentException("JSON depth exceeded")
            skipWhitespace()
            if (isAtEnd()) throw IllegalArgumentException("Unexpected end of JSON")
            return when (src[pos]) {
                '{' -> parseObjectInternal(depth + 1)
                '[' -> parseArrayInternal(depth + 1)
                '"' -> parseStringInternal()
                't' -> parseLiteral("true", true)
                'f' -> parseLiteral("false", false)
                'n' -> parseLiteral("null", null)
                '-', in '0'..'9' -> parseNumberInternal()
                else -> throw IllegalArgumentException("Unexpected token at $pos")
            }
        }

        private fun parseObjectInternal(depth: Int): Map<String, Any?> {
            pos += 1 // '{'
            skipWhitespace()
            val map = LinkedHashMap<String, Any?>()
            if (!isAtEnd() && src[pos] == '}') {
                pos += 1
                return map
            }
            while (true) {
                skipWhitespace()
                if (isAtEnd() || src[pos] != '"') {
                    throw IllegalArgumentException("Expected object key at $pos")
                }
                val key = parseStringInternal()
                skipWhitespace()
                if (isAtEnd() || src[pos] != ':') {
                    throw IllegalArgumentException("Expected ':' at $pos")
                }
                pos += 1
                val value = parseValue(depth)
                map[key] = value
                skipWhitespace()
                if (isAtEnd()) throw IllegalArgumentException("Unterminated object")
                when (src[pos]) {
                    ',' -> pos += 1
                    '}' -> {
                        pos += 1
                        return map
                    }
                    else -> throw IllegalArgumentException("Expected ',' or '}' at $pos")
                }
            }
        }

        private fun parseArrayInternal(depth: Int): List<Any?> {
            pos += 1 // '['
            skipWhitespace()
            val list = ArrayList<Any?>()
            if (!isAtEnd() && src[pos] == ']') {
                pos += 1
                return list
            }
            while (true) {
                list.add(parseValue(depth))
                skipWhitespace()
                if (isAtEnd()) throw IllegalArgumentException("Unterminated array")
                when (src[pos]) {
                    ',' -> pos += 1
                    ']' -> {
                        pos += 1
                        return list
                    }
                    else -> throw IllegalArgumentException("Expected ',' or ']' at $pos")
                }
            }
        }

        private fun parseStringInternal(): String {
            pos += 1 // opening '"'
            val sb = StringBuilder()
            while (pos < src.length) {
                val ch = src[pos]
                pos += 1
                when (ch) {
                    '"' -> return sb.toString()
                    '\\' -> {
                        if (isAtEnd()) throw IllegalArgumentException("Unterminated escape")
                        val esc = src[pos]
                        pos += 1
                        when (esc) {
                            '"' -> sb.append('"')
                            '\\' -> sb.append('\\')
                            '/' -> sb.append('/')
                            'b' -> sb.append('\b')
                            'f' -> sb.append('\u000C')
                            'n' -> sb.append('\n')
                            'r' -> sb.append('\r')
                            't' -> sb.append('\t')
                            'u' -> {
                                if (pos + 4 > src.length) {
                                    throw IllegalArgumentException("Incomplete unicode escape")
                                }
                                val hex = src.substring(pos, pos + 4)
                                sb.append(hex.toInt(16).toChar())
                                pos += 4
                            }
                            else -> throw IllegalArgumentException("Invalid escape \\$esc")
                        }
                    }
                    else -> {
                        if (ch.code < 0x20) {
                            throw IllegalArgumentException("Unescaped control char")
                        }
                        sb.append(ch)
                    }
                }
            }
            throw IllegalArgumentException("Unterminated string")
        }

        private fun parseLiteral(expected: String, result: Any?): Any? {
            if (!src.startsWith(expected, pos)) {
                throw IllegalArgumentException("Expected $expected at $pos")
            }
            pos += expected.length
            return result
        }

        private fun parseNumberInternal(): Number {
            val start = pos
            if (src[pos] == '-') pos += 1
            if (isAtEnd() || !src[pos].isDigit()) {
                throw IllegalArgumentException("Invalid number at $start")
            }
            while (!isAtEnd() && src[pos].isDigit()) pos += 1
            var isFloat = false
            if (!isAtEnd() && src[pos] == '.') {
                isFloat = true
                pos += 1
                if (isAtEnd() || !src[pos].isDigit()) {
                    throw IllegalArgumentException("Invalid fraction at $pos")
                }
                while (!isAtEnd() && src[pos].isDigit()) pos += 1
            }
            if (!isAtEnd() && (src[pos] == 'e' || src[pos] == 'E')) {
                isFloat = true
                pos += 1
                if (!isAtEnd() && (src[pos] == '+' || src[pos] == '-')) pos += 1
                if (isAtEnd() || !src[pos].isDigit()) {
                    throw IllegalArgumentException("Invalid exponent at $pos")
                }
                while (!isAtEnd() && src[pos].isDigit()) pos += 1
            }
            val token = src.substring(start, pos)
            return if (isFloat) token.toDouble() else token.toLong()
        }
    }
}
