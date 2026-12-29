package com.codeandcafe.blog

import android.app.Activity
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.graphics.drawable.IconCompat
import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.Locale
import kotlin.math.abs
import org.json.JSONObject

/**
 * Cohesive URI, shortcut ID, notification code, preference mapping, payload parsing,
 * adaptive avatar icon, and Android settings intent helpers for [ChatBubbleManager].
 */
internal object ChatBubbleHelpers {

    private const val SHORTCUT_PREFIX = "cnc_chat_"
    private const val NOTIFICATION_ID_BASE = 20_000
    private const val BUBBLE_REQUEST_CODE_BASE = 40_000
    private const val CONTENT_REQUEST_CODE_BASE = 60_000
    private const val REQUEST_CODE_MASK = 0x0000FFFF
    private const val ADAPTIVE_ICON_SIZE_PX = 192
    private const val MAX_SANITIZED_ID_LENGTH = 64

    private val AVATAR_PALETTE = intArrayOf(
        0xFFD9823B.toInt(), // Coffee amber
        0xFF4F46E5.toInt(), // Cyber indigo
        0xFF0D9488.toInt(), // Matcha teal
        0xFF2563EB.toInt(), // Nordic blue
        0xFFDB2777.toInt(), // Rose noir
        0xFF7C3AED.toInt(), // Violet glass
        0xFF059669.toInt(), // Emerald
        0xFFB45309.toInt(), // Espresso roast
    )

    fun readBubblePreference(notificationManager: NotificationManager?): String {
        val nm = notificationManager ?: return ChatBubbleManager.BUBBLE_PREF_NONE
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            mapBubblePreference(
                sdkInt = Build.VERSION.SDK_INT,
                sdk31Preference = nm.bubblePreference,
                legacyAreBubblesAllowed = false,
            )
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            @Suppress("DEPRECATION")
            val legacyAllowed = nm.areBubblesAllowed()
            mapBubblePreference(
                sdkInt = Build.VERSION.SDK_INT,
                sdk31Preference = 0,
                legacyAreBubblesAllowed = legacyAllowed,
            )
        } else {
            ChatBubbleManager.BUBBLE_PREF_NONE
        }
    }

    fun isChannelBubbleEnabled(notificationManager: NotificationManager?): Boolean {
        val nm = notificationManager ?: return false
        val channel = nm.getNotificationChannel(ChatBubbleManager.CHANNEL_ID) ?: return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            channel.canBubble()
        } else {
            false
        }
    }

    fun isChannelNotBlocked(notificationManager: NotificationManager?): Boolean {
        val nm = notificationManager ?: return false
        val channel = nm.getNotificationChannel(ChatBubbleManager.CHANNEL_ID) ?: return true
        return channel.importance != NotificationManager.IMPORTANCE_NONE
    }

    fun areGlobalBubblesEnabled(notificationManager: NotificationManager?): Boolean {
        val nm = notificationManager ?: return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            nm.areBubblesEnabled()
        } else {
            true
        }
    }

    fun openNotificationSettings(appContext: Context, hostContext: Context): Boolean {
        val needsNewTask = hostContext !is Activity
        val notifIntent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
            putExtra(Settings.EXTRA_APP_PACKAGE, appContext.packageName)
            putExtra("app_uid", appContext.applicationInfo.uid)
            if (needsNewTask) {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
        }
        if (tryStartActivity(hostContext, notifIntent)) {
            return true
        }
        val appDetailsIntent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.fromParts("package", appContext.packageName, null)
            if (needsNewTask) {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
        }
        return tryStartActivity(hostContext, appDetailsIntent)
    }

    fun openBubbleSettings(appContext: Context, hostContext: Context): Boolean {
        val needsNewTask = hostContext !is Activity
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val bubbleIntent = Intent(Settings.ACTION_APP_NOTIFICATION_BUBBLE_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, appContext.packageName)
                putExtra("app_uid", appContext.applicationInfo.uid)
                if (needsNewTask) {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
            }
            if (tryStartActivity(hostContext, bubbleIntent)) {
                return true
            }
        }
        return openNotificationSettings(appContext, hostContext)
    }

    fun openConversationInMainApp(hostContext: Context, conversationId: String): Boolean {
        val cleanId = conversationId.trim()
        if (cleanId.isEmpty()) return false
        val intent = Intent(hostContext, MainActivity::class.java).apply {
            action = ChatBubbleManager.ACTION_OPEN_CONVERSATION
            data = buildConversationDeepLinkUri(cleanId)
            putExtra(ChatBubbleManager.EXTRA_CONVERSATION_ID, cleanId)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return tryStartActivity(hostContext, intent)
    }

    fun createAdaptiveInitialsIcon(label: String, seed: String): IconCompat {
        val size = ADAPTIVE_ICON_SIZE_PX
        val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)

        val bgColor = avatarBackgroundColorFor(seed)
        canvas.drawColor(bgColor)

        val highlightPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.argb(38, 255, 255, 255)
            style = Paint.Style.FILL
        }
        canvas.drawCircle(size * 0.34f, size * 0.28f, size * 0.42f, highlightPaint)

        val initials = extractInitials(label)
        val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textAlign = Paint.Align.CENTER
            textSize = size * 0.31f
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
        }
        val fontMetrics = textPaint.fontMetrics
        val baselineY = (size / 2f) - ((fontMetrics.ascent + fontMetrics.descent) / 2f)
        canvas.drawText(initials, size / 2f, baselineY, textPaint)

        return IconCompat.createWithAdaptiveBitmap(bitmap)
    }

    fun extractConversationId(intent: Intent?): String? {
        if (intent == null) return null
        val fromExtra = intent.getStringExtra(ChatBubbleManager.EXTRA_CONVERSATION_ID)?.trim()
        if (!fromExtra.isNullOrEmpty()) {
            return fromExtra
        }
        val dataUri = intent.data
        if (dataUri != null) {
            val fromUri = extractConversationIdFromUriString(dataUri.toString())
            if (!fromUri.isNullOrEmpty()) {
                return fromUri
            }
            val fromQuery = dataUri.getQueryParameter("conversationId")?.trim()
            if (!fromQuery.isNullOrEmpty()) {
                return fromQuery
            }
        }
        return null
    }

    fun buildBubbleActivityUriString(conversationId: String): String {
        val encoded = URLEncoder.encode(conversationId.trim(), StandardCharsets.UTF_8.name())
        return "${ChatBubbleManager.BUBBLE_URI_SCHEME}://${ChatBubbleManager.BUBBLE_URI_HOST}/$encoded"
    }

    fun buildBubbleActivityUri(conversationId: String): Uri {
        return Uri.parse(buildBubbleActivityUriString(conversationId))
    }

    fun extractConversationIdFromUriString(rawUri: String?): String? {
        val trimmed = rawUri?.trim().orEmpty()
        if (trimmed.isEmpty()) return null
        return try {
            val uri = URI(trimmed)
            if (ChatBubbleManager.BUBBLE_URI_SCHEME.equals(uri.scheme, ignoreCase = true) &&
                ChatBubbleManager.BUBBLE_URI_HOST.equals(uri.host, ignoreCase = true)
            ) {
                val segment = uri.rawPath?.trim('/')?.substringBefore('/')?.trim().orEmpty()
                if (segment.isEmpty()) {
                    null
                } else {
                    URLDecoder.decode(segment, StandardCharsets.UTF_8.name()).trim()
                        .takeIf { it.isNotEmpty() }
                }
            } else {
                val query = uri.rawQuery ?: return null
                for (pair in query.split('&')) {
                    val eqIdx = pair.indexOf('=')
                    if (eqIdx <= 0) continue
                    val key = pair.substring(0, eqIdx)
                    if (key == "conversationId") {
                        val rawVal = pair.substring(eqIdx + 1)
                        val decoded = URLDecoder.decode(rawVal, StandardCharsets.UTF_8.name()).trim()
                        if (decoded.isNotEmpty()) return decoded
                    }
                }
                null
            }
        } catch (_: Throwable) {
            null
        }
    }

    fun buildConversationDeepLinkUri(conversationId: String): Uri {
        return Uri.Builder()
            .scheme("https")
            .authority("codeandcafe.com")
            .path("/_mobile/chat")
            .appendQueryParameter("conversationId", conversationId)
            .build()
    }

    fun computeBubblesSupported(sdkInt: Int, isLowRamDevice: Boolean): Boolean {
        return sdkInt >= Build.VERSION_CODES.R && !isLowRamDevice
    }

    fun normalizeBubblePreference(raw: String?): String = when (raw) {
        ChatBubbleManager.BUBBLE_PREF_ALL -> ChatBubbleManager.BUBBLE_PREF_ALL
        ChatBubbleManager.BUBBLE_PREF_SELECTED -> ChatBubbleManager.BUBBLE_PREF_SELECTED
        else -> ChatBubbleManager.BUBBLE_PREF_NONE
    }

    fun mapBubblePreference(
        sdkInt: Int,
        sdk31Preference: Int,
        legacyAreBubblesAllowed: Boolean,
    ): String {
        return when {
            sdkInt >= Build.VERSION_CODES.S -> when (sdk31Preference) {
                NotificationManager.BUBBLE_PREFERENCE_ALL -> ChatBubbleManager.BUBBLE_PREF_ALL
                NotificationManager.BUBBLE_PREFERENCE_SELECTED -> ChatBubbleManager.BUBBLE_PREF_SELECTED
                else -> ChatBubbleManager.BUBBLE_PREF_NONE
            }
            sdkInt >= Build.VERSION_CODES.R -> {
                if (legacyAreBubblesAllowed) {
                    ChatBubbleManager.BUBBLE_PREF_ALL
                } else {
                    ChatBubbleManager.BUBBLE_PREF_NONE
                }
            }
            else -> ChatBubbleManager.BUBBLE_PREF_NONE
        }
    }

    fun computeBubblesAllowed(
        bubblesSupported: Boolean,
        bubblePreference: String,
        channelCanBubble: Boolean,
        channelNotBlocked: Boolean = true,
        globalBubblesEnabled: Boolean = true,
    ): Boolean {
        if (!bubblesSupported || !channelNotBlocked) return false
        // Explicit per-channel bubble opt-in always permits bubbling (matches AOSP People sample).
        if (channelCanBubble) return true
        if (!globalBubblesEnabled) return false
        // On Android 11+, NotificationChannel.canBubble() stays false (DEFAULT_ALLOW_BUBBLE = -1)
        // even when the user enables BUBBLE_PREFERENCE_ALL or BUBBLE_PREFERENCE_SELECTED!
        val pref = normalizeBubblePreference(bubblePreference)
        return pref == ChatBubbleManager.BUBBLE_PREF_ALL ||
            pref == ChatBubbleManager.BUBBLE_PREF_SELECTED
    }

    fun sanitizeConversationId(raw: String): String {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return ""
        val cleaned = trimmed.replace(Regex("[^A-Za-z0-9_-]"), "_")
        val needsHash = cleaned != trimmed || cleaned.length > MAX_SANITIZED_ID_LENGTH
        return if (!needsHash) {
            cleaned
        } else {
            val hash = Integer.toHexString(trimmed.hashCode())
            val prefixLen = (MAX_SANITIZED_ID_LENGTH - hash.length - 1).coerceAtLeast(1)
            "${cleaned.take(prefixLen)}_$hash"
        }
    }

    fun buildShortcutId(conversationId: String): String {
        val sanitized = sanitizeConversationId(conversationId)
        require(sanitized.isNotEmpty()) { "conversationId must not be blank" }
        return "$SHORTCUT_PREFIX$sanitized"
    }

    fun notificationIdForConversation(conversationId: String): Int {
        val normalized = conversationId.trim()
        val slot = abs(normalized.hashCode()) and REQUEST_CODE_MASK
        return NOTIFICATION_ID_BASE + slot
    }

    fun bubbleRequestCodeForConversation(conversationId: String): Int {
        val normalized = conversationId.trim()
        val slot = abs(normalized.hashCode()) and REQUEST_CODE_MASK
        return BUBBLE_REQUEST_CODE_BASE + slot
    }

    fun contentRequestCodeForConversation(conversationId: String): Int {
        val normalized = conversationId.trim()
        val slot = abs(normalized.hashCode()) and REQUEST_CODE_MASK
        return CONTENT_REQUEST_CODE_BASE + slot
    }

    fun extractInitials(label: String): String {
        val tokens = label.trim()
            .split(Regex("\\s+"))
            .map { token -> token.filter { it.isLetterOrDigit() } }
            .filter { it.isNotEmpty() }
        if (tokens.isEmpty()) return "C"
        return if (tokens.size >= 2) {
            "${tokens.first().first()}${tokens.last().first()}".uppercase(Locale.ROOT)
        } else {
            tokens.first().take(2).uppercase(Locale.ROOT)
        }
    }

    fun avatarBackgroundColorFor(seed: String): Int {
        val idx = Math.floorMod(seed.hashCode(), AVATAR_PALETTE.size)
        return AVATAR_PALETTE[idx]
    }

    fun parsePayloadJson(payloadJson: String): ChatBubbleManager.BubblePayload? {
        if (payloadJson.isBlank()) return null
        return try {
            val obj = JSONObject(payloadJson)
            val conversationId = obj.optNonNullString("conversationId")
            if (conversationId.isEmpty()) return null
            val title = obj.optNonNullString("title")
            val senderName = obj.optNonNullString("senderName")
            val messageText = obj.optNonNullString("messageText")
            val avatarUrl = obj.optNonNullString("avatarUrl").takeIf { it.isNotEmpty() }
            val isGroup = obj.optBoolean("isGroup", false)
            val autoExpand = obj.optBoolean("autoExpand", false)
            val unreadCount = obj.optInt("unreadCount", 1).coerceAtLeast(0)
            val timestampMs = obj.optLong("timestampMs", 0L)
            ChatBubbleManager.BubblePayload(
                conversationId = conversationId,
                title = title,
                senderName = senderName,
                messageText = messageText,
                avatarUrl = avatarUrl,
                isGroup = isGroup,
                autoExpand = autoExpand,
                unreadCount = unreadCount,
                timestampMs = timestampMs,
            )
        } catch (_: Throwable) {
            null
        }
    }

    private fun JSONObject.optNonNullString(key: String): String {
        return if (isNull(key)) "" else optString(key, "").trim()
    }

    private fun tryStartActivity(hostContext: Context, intent: Intent): Boolean {
        return try {
            hostContext.startActivity(intent)
            true
        } catch (_: ActivityNotFoundException) {
            false
        } catch (_: Throwable) {
            false
        }
    }
}
