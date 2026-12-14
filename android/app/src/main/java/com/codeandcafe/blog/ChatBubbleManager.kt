package com.codeandcafe.blog

import android.Manifest
import android.app.Activity
import android.app.ActivityManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import androidx.core.content.ContextCompat
import androidx.core.content.LocusIdCompat
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import kotlin.math.abs
import org.json.JSONObject

/**
 * Manages pure Android 11+ (API 30+) Native Chat Bubbles (`NotificationCompat.BubbleMetadata`,
 * `NotificationCompat.MessagingStyle` with bounded recent message history, long-lived
 * `ShortcutInfoCompat`, high-importance `chat_messages` notification channel, runtime
 * notification permission status, and deep-link navigation between [BubbleChatActivity]
 * and [MainActivity]).
 *
 * Uses only official Android notification and conversation bubble APIs.
 */
class ChatBubbleManager(context: Context) {

    private val appContext = context.applicationContext
    private val notificationManager: NotificationManager? =
        appContext.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager

    data class BubbleStatus(
        val bubblesSupported: Boolean,
        val notificationsEnabled: Boolean,
        val bubblesAllowed: Boolean,
        val bubblePreference: String,
        val globalBubblesEnabled: Boolean = true,
        val permissionGranted: Boolean,
        val serviceRunning: Boolean,
    ) {
        val bubblesEnabled: Boolean
            get() = bubblesSupported && notificationsEnabled && bubblesAllowed && permissionGranted

        fun toJsonString(): String {
            val normalizedPref = normalizeBubblePreference(bubblePreference)
            return "{\"bubblesSupported\":$bubblesSupported," +
                "\"notificationsEnabled\":$notificationsEnabled," +
                "\"bubblesAllowed\":$bubblesAllowed," +
                "\"bubblePreference\":\"$normalizedPref\"," +
                "\"globalBubblesEnabled\":$globalBubblesEnabled," +
                "\"permissionGranted\":$permissionGranted," +
                "\"serviceRunning\":$serviceRunning}"
        }
    }

    data class BubblePayload(
        val conversationId: String,
        val title: String,
        val senderName: String,
        val messageText: String,
        val avatarUrl: String? = null,
        val isGroup: Boolean = false,
        val autoExpand: Boolean = false,
        val unreadCount: Int = 1,
        val timestampMs: Long = 0L,
    )

    internal data class HistoryEntry(
        val senderName: String,
        val senderKey: String,
        val text: String,
        val timestampMs: Long,
    )

    fun isBubblesSupported(): Boolean {
        val activityManager =
            appContext.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
        val isLowRam = activityManager?.isLowRamDevice ?: false
        return computeBubblesSupported(Build.VERSION.SDK_INT, isLowRam)
    }

    fun hasNotificationPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                appContext,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    fun ensureChannel() {
        val nm = notificationManager ?: return
        val existing = nm.getNotificationChannel(CHANNEL_ID)
        if (existing != null) {
            return
        }
        val channel = NotificationChannel(
            CHANNEL_ID,
            appContext.getString(R.string.chat_bubble_channel_name),
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = appContext.getString(R.string.chat_bubble_channel_description)
            setShowBadge(true)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                setAllowBubbles(true)
            }
        }
        nm.createNotificationChannel(channel)
    }

    fun areNotificationsEnabled(): Boolean {
        return hasNotificationPermission() &&
            NotificationManagerCompat.from(appContext).areNotificationsEnabled()
    }

    fun getBubbleStatus(): BubbleStatus {
        val bubblesSupported = isBubblesSupported()
        val permissionGranted = hasNotificationPermission()
        val notificationsEnabled =
            permissionGranted && NotificationManagerCompat.from(appContext).areNotificationsEnabled()
        val bubblePreference = if (!bubblesSupported) {
            BUBBLE_PREF_NONE
        } else {
            ensureChannel()
            readBubblePreference()
        }
        val globalBubblesEnabled = if (!bubblesSupported) {
            false
        } else {
            areGlobalBubblesEnabled()
        }
        val bubblesAllowed = if (!bubblesSupported) {
            false
        } else {
            computeBubblesAllowed(
                bubblesSupported = true,
                bubblePreference = bubblePreference,
                channelCanBubble = isChannelBubbleEnabled(),
                channelNotBlocked = isChannelNotBlocked(),
                globalBubblesEnabled = globalBubblesEnabled,
            )
        }
        val serviceRunning = ChatBubbleSseService.isRunning.get()
        return BubbleStatus(
            bubblesSupported = bubblesSupported,
            notificationsEnabled = notificationsEnabled,
            bubblesAllowed = bubblesAllowed,
            bubblePreference = bubblePreference,
            globalBubblesEnabled = globalBubblesEnabled,
            permissionGranted = permissionGranted,
            serviceRunning = serviceRunning,
        )
    }

    fun openNotificationSettings(hostContext: Context): Boolean {
        ensureChannel()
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

    fun openBubbleSettings(hostContext: Context): Boolean {
        ensureChannel()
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

        return openNotificationSettings(hostContext)
    }

    fun showBubbleFromJson(payloadJson: String, isAppForeground: Boolean): Boolean {
        val payload = parsePayloadJson(payloadJson) ?: return false
        return showBubble(payload, isAppForeground)
    }

    fun showBubble(payload: BubblePayload, isAppForeground: Boolean): Boolean {
        val conversationId = payload.conversationId.trim()
        if (conversationId.isEmpty() || !isBubblesSupported()) {
            return false
        }

        ensureChannel()

        val shortcutId = buildShortcutId(conversationId)
        val effectiveTitle = payload.title.trim()
            .ifEmpty { payload.senderName.trim() }
            .ifEmpty { appContext.getString(R.string.chat_bubble_default_title) }
            .take(MAX_TITLE_LENGTH)
        val effectiveSender = payload.senderName.trim()
            .ifEmpty { effectiveTitle }
            .ifEmpty { appContext.getString(R.string.chat_bubble_default_sender) }
            .take(MAX_SENDER_LENGTH)
        val effectiveMessage = payload.messageText.trim()
            .ifEmpty { effectiveTitle }
            .take(MAX_MESSAGE_LENGTH)
        val effectiveTimestamp = if (payload.timestampMs > 0L) {
            payload.timestampMs
        } else {
            System.currentTimeMillis()
        }

        val avatarIcon = createAdaptiveInitialsIcon(
            label = if (payload.isGroup) effectiveTitle else effectiveSender,
            seed = conversationId,
        )

        val senderPerson = Person.Builder()
            .setName(effectiveSender)
            .setKey(shortcutId)
            .setIcon(avatarIcon)
            .setImportant(true)
            .build()

        val shortcutIntent = Intent(appContext, MainActivity::class.java).apply {
            action = Intent.ACTION_VIEW
            data = buildConversationDeepLinkUri(conversationId)
            putExtra(EXTRA_CONVERSATION_ID, conversationId)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_CLEAR_TOP
        }

        val locusId = LocusIdCompat(shortcutId)
        val shortcut = ShortcutInfoCompat.Builder(appContext, shortcutId)
            .setShortLabel(effectiveTitle)
            .setLongLabel(effectiveTitle)
            .setIcon(avatarIcon)
            .setPerson(senderPerson)
            .setLongLived(true)
            .setLocusId(locusId)
            .setIntent(shortcutIntent)
            .build()

        try {
            ShortcutManagerCompat.pushDynamicShortcut(appContext, shortcut)
        } catch (_: Throwable) {
            // Continue posting notification even if launcher shortcut push fails on restricted OEMs.
        }

        val bubbleIntent = Intent(appContext, BubbleChatActivity::class.java).apply {
            action = ACTION_OPEN_CONVERSATION
            data = buildConversationDeepLinkUri(conversationId)
            putExtra(EXTRA_CONVERSATION_ID, conversationId)
            putExtra(EXTRA_FROM_BUBBLE, true)
        }

        val bubblePendingIntentFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }

        val bubblePendingIntent = PendingIntent.getActivity(
            appContext,
            bubbleRequestCodeForConversation(conversationId),
            bubbleIntent,
            bubblePendingIntentFlags,
        )

        val autoExpand = shouldAutoExpandBubble(payload.autoExpand, isAppForeground)
        val bubbleMetadata = NotificationCompat.BubbleMetadata.Builder(
            bubblePendingIntent,
            avatarIcon,
        )
            .setDesiredHeight(BUBBLE_DESIRED_HEIGHT_DP)
            .setAutoExpandBubble(autoExpand)
            .setSuppressNotification(autoExpand)
            .build()

        val contentIntent = Intent(appContext, MainActivity::class.java).apply {
            action = ACTION_OPEN_CONVERSATION
            data = buildConversationDeepLinkUri(conversationId)
            putExtra(EXTRA_CONVERSATION_ID, conversationId)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_CLEAR_TOP
        }

        val contentPendingIntent = PendingIntent.getActivity(
            appContext,
            contentRequestCodeForConversation(conversationId),
            contentIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val selfPerson = Person.Builder()
            .setName(appContext.getString(R.string.chat_bubble_self_name))
            .setKey(SELF_PERSON_KEY)
            .build()

        val senderEntryKey = if (payload.isGroup) {
            "${shortcutId}_${sanitizeConversationId(effectiveSender).ifEmpty { "member" }}"
        } else {
            shortcutId
        }
        val historyEntries = recordMessageHistory(
            conversationId = conversationId,
            senderName = effectiveSender,
            senderKey = senderEntryKey,
            text = effectiveMessage,
            timestampMs = effectiveTimestamp,
        )

        val messagingStyle = NotificationCompat.MessagingStyle(selfPerson)
        messagingStyle.setGroupConversation(payload.isGroup)
        if (payload.isGroup || !effectiveTitle.equals(effectiveSender, ignoreCase = true)) {
            messagingStyle.setConversationTitle(effectiveTitle)
        }
        val cachedPeers = HashMap<String, Person>()
        for (entry in historyEntries) {
            val person = if (entry.senderName == effectiveSender) {
                senderPerson
            } else {
                cachedPeers.getOrPut(entry.senderKey) {
                    Person.Builder()
                        .setName(entry.senderName)
                        .setKey(entry.senderKey)
                        .setIcon(
                            createAdaptiveInitialsIcon(
                                label = entry.senderName,
                                seed = "$conversationId:${entry.senderName}",
                            ),
                        )
                        .build()
                }
            }
            messagingStyle.addMessage(entry.text, entry.timestampMs, person)
        }

        val notification = NotificationCompat.Builder(appContext, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification_chat)
            .setContentTitle(effectiveTitle)
            .setContentText(effectiveMessage)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setShortcutId(shortcutId)
            .setLocusId(locusId)
            .setStyle(messagingStyle)
            .setBubbleMetadata(bubbleMetadata)
            .setContentIntent(contentPendingIntent)
            .setAutoCancel(true)
            .setWhen(effectiveTimestamp)
            .setShowWhen(true)
            .addPerson(senderPerson)
            .build()

        val notificationId = notificationIdForConversation(conversationId)
        return if (
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(
                appContext,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
        ) {
            NotificationManagerCompat.from(appContext).notify(notificationId, notification)
            true
        } else {
            false
        }
    }

    fun dismissBubble(conversationId: String): Boolean {
        val cleanId = conversationId.trim()
        if (cleanId.isEmpty()) return false
        clearMessageHistory(cleanId)
        return try {
            NotificationManagerCompat.from(appContext)
                .cancel(notificationIdForConversation(cleanId))
            true
        } catch (_: Throwable) {
            false
        }
    }

    fun dismissAllBubbles() {
        val conversationIds = clearAllMessageHistory()
        val compat = NotificationManagerCompat.from(appContext)
        for (convId in conversationIds) {
            try {
                compat.cancel(notificationIdForConversation(convId))
            } catch (_: Throwable) {
                // Ignore individual cancellation failures during teardown.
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

    fun openConversationInMainApp(hostContext: Context, conversationId: String): Boolean {
        val cleanId = conversationId.trim()
        if (cleanId.isEmpty()) return false
        val intent = Intent(hostContext, MainActivity::class.java).apply {
            action = ACTION_OPEN_CONVERSATION
            data = buildConversationDeepLinkUri(cleanId)
            putExtra(EXTRA_CONVERSATION_ID, cleanId)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return tryStartActivity(hostContext, intent)
    }

    private fun readBubblePreference(): String {
        val nm = notificationManager ?: return BUBBLE_PREF_NONE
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
            BUBBLE_PREF_NONE
        }
    }

    private fun isChannelBubbleEnabled(): Boolean {
        val nm = notificationManager ?: return false
        val channel = nm.getNotificationChannel(CHANNEL_ID) ?: return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            channel.canBubble()
        } else {
            false
        }
    }

    private fun isChannelNotBlocked(): Boolean {
        val nm = notificationManager ?: return false
        val channel = nm.getNotificationChannel(CHANNEL_ID) ?: return true
        return channel.importance != NotificationManager.IMPORTANCE_NONE
    }

    private fun areGlobalBubblesEnabled(): Boolean {
        val nm = notificationManager ?: return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            nm.areBubblesEnabled()
        } else {
            true
        }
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

    private fun createAdaptiveInitialsIcon(label: String, seed: String): IconCompat {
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

    companion object {
        const val CHANNEL_ID = "chat_messages"
        const val DISMISS_ALL_TARGET = "*"
        const val EXTRA_CONVERSATION_ID = "com.codeandcafe.blog.extra.CONVERSATION_ID"
        const val EXTRA_FROM_BUBBLE = "com.codeandcafe.blog.extra.FROM_BUBBLE"
        const val ACTION_OPEN_CONVERSATION = "com.codeandcafe.blog.action.OPEN_CONVERSATION"
        const val BUBBLE_DESIRED_HEIGHT_DP = 600

        const val BUBBLE_PREF_ALL = "all"
        const val BUBBLE_PREF_SELECTED = "selected"
        const val BUBBLE_PREF_NONE = "none"

        const val MAX_HISTORY_MESSAGES_PER_CONVERSATION = 5
        private const val MAX_TRACKED_CONVERSATIONS = 50

        private const val SELF_PERSON_KEY = "cnc_self"
        private const val SHORTCUT_PREFIX = "cnc_chat_"
        private const val NOTIFICATION_ID_BASE = 20_000
        private const val BUBBLE_REQUEST_CODE_BASE = 40_000
        private const val CONTENT_REQUEST_CODE_BASE = 60_000
        private const val REQUEST_CODE_MASK = 0x0000FFFF
        private const val ADAPTIVE_ICON_SIZE_PX = 192
        private const val MAX_SANITIZED_ID_LENGTH = 64
        private const val MAX_TITLE_LENGTH = 120
        private const val MAX_SENDER_LENGTH = 80
        private const val MAX_MESSAGE_LENGTH = 500

        private val historyLock = Any()
        private val recentMessageHistory = LinkedHashMap<String, ArrayDeque<HistoryEntry>>()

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

        fun extractConversationId(intent: Intent?): String? {
            if (intent == null) return null
            val fromExtra = intent.getStringExtra(EXTRA_CONVERSATION_ID)?.trim()
            if (!fromExtra.isNullOrEmpty()) {
                return fromExtra
            }
            val fromQuery = intent.data?.getQueryParameter("conversationId")?.trim()
            if (!fromQuery.isNullOrEmpty()) {
                return fromQuery
            }
            return null
        }

        internal fun buildConversationDeepLinkUri(conversationId: String): Uri {
            return Uri.Builder()
                .scheme("https")
                .authority("codeandcafe.com")
                .path("/_mobile/chat")
                .appendQueryParameter("conversationId", conversationId)
                .build()
        }

        internal fun computeBubblesSupported(sdkInt: Int, isLowRamDevice: Boolean): Boolean {
            return sdkInt >= Build.VERSION_CODES.R && !isLowRamDevice
        }

        internal fun normalizeBubblePreference(raw: String?): String = when (raw) {
            BUBBLE_PREF_ALL -> BUBBLE_PREF_ALL
            BUBBLE_PREF_SELECTED -> BUBBLE_PREF_SELECTED
            else -> BUBBLE_PREF_NONE
        }

        internal fun mapBubblePreference(
            sdkInt: Int,
            sdk31Preference: Int,
            legacyAreBubblesAllowed: Boolean,
        ): String {
            return when {
                sdkInt >= Build.VERSION_CODES.S -> when (sdk31Preference) {
                    NotificationManager.BUBBLE_PREFERENCE_ALL -> BUBBLE_PREF_ALL
                    NotificationManager.BUBBLE_PREFERENCE_SELECTED -> BUBBLE_PREF_SELECTED
                    else -> BUBBLE_PREF_NONE
                }
                sdkInt >= Build.VERSION_CODES.R -> {
                    if (legacyAreBubblesAllowed) BUBBLE_PREF_ALL else BUBBLE_PREF_NONE
                }
                else -> BUBBLE_PREF_NONE
            }
        }

        internal fun computeBubblesAllowed(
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
            return pref == BUBBLE_PREF_ALL || pref == BUBBLE_PREF_SELECTED
        }

        internal fun shouldAutoExpandBubble(
            requestedAutoExpand: Boolean,
            isAppForeground: Boolean,
        ): Boolean {
            return requestedAutoExpand && isAppForeground
        }

        internal fun recordMessageHistory(
            conversationId: String,
            senderName: String,
            senderKey: String,
            text: String,
            timestampMs: Long,
        ): List<HistoryEntry> {
            val cleanId = conversationId.trim()
            if (cleanId.isEmpty()) return emptyList()
            val entry = HistoryEntry(
                senderName = senderName,
                senderKey = senderKey,
                text = text,
                timestampMs = timestampMs,
            )
            return synchronized(historyLock) {
                val deque = recentMessageHistory.remove(cleanId) ?: ArrayDeque()
                val last = deque.lastOrNull()
                val isExactDuplicate = last != null &&
                    last.senderName == entry.senderName &&
                    last.text == entry.text &&
                    last.timestampMs == entry.timestampMs
                if (!isExactDuplicate) {
                    deque.addLast(entry)
                    while (deque.size > MAX_HISTORY_MESSAGES_PER_CONVERSATION) {
                        deque.removeFirst()
                    }
                }
                if (recentMessageHistory.size >= MAX_TRACKED_CONVERSATIONS) {
                    val oldestKey = recentMessageHistory.keys.firstOrNull()
                    if (oldestKey != null) {
                        recentMessageHistory.remove(oldestKey)
                    }
                }
                recentMessageHistory[cleanId] = deque
                ArrayList(deque)
            }
        }

        internal fun getMessageHistory(conversationId: String): List<HistoryEntry> {
            val cleanId = conversationId.trim()
            if (cleanId.isEmpty()) return emptyList()
            return synchronized(historyLock) {
                recentMessageHistory[cleanId]?.let { ArrayList(it) } ?: emptyList()
            }
        }

        internal fun clearMessageHistory(conversationId: String) {
            val cleanId = conversationId.trim()
            if (cleanId.isEmpty()) return
            synchronized(historyLock) {
                recentMessageHistory.remove(cleanId)
            }
        }

        internal fun clearAllMessageHistory(): List<String> {
            return synchronized(historyLock) {
                val keys = ArrayList(recentMessageHistory.keys)
                recentMessageHistory.clear()
                keys
            }
        }

        internal fun sanitizeConversationId(raw: String): String {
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

        internal fun buildShortcutId(conversationId: String): String {
            val sanitized = sanitizeConversationId(conversationId)
            require(sanitized.isNotEmpty()) { "conversationId must not be blank" }
            return "$SHORTCUT_PREFIX$sanitized"
        }

        internal fun notificationIdForConversation(conversationId: String): Int {
            val normalized = conversationId.trim()
            val slot = abs(normalized.hashCode()) and REQUEST_CODE_MASK
            return NOTIFICATION_ID_BASE + slot
        }

        internal fun bubbleRequestCodeForConversation(conversationId: String): Int {
            val normalized = conversationId.trim()
            val slot = abs(normalized.hashCode()) and REQUEST_CODE_MASK
            return BUBBLE_REQUEST_CODE_BASE + slot
        }

        internal fun contentRequestCodeForConversation(conversationId: String): Int {
            val normalized = conversationId.trim()
            val slot = abs(normalized.hashCode()) and REQUEST_CODE_MASK
            return CONTENT_REQUEST_CODE_BASE + slot
        }

        internal fun extractInitials(label: String): String {
            val tokens = label.trim()
                .split(Regex("\\s+"))
                .map { token -> token.filter { it.isLetterOrDigit() } }
                .filter { it.isNotEmpty() }
            if (tokens.isEmpty()) return "C"
            return if (tokens.size >= 2) {
                "${tokens.first().first()}${tokens.last().first()}".uppercase()
            } else {
                tokens.first().take(2).uppercase()
            }
        }

        internal fun avatarBackgroundColorFor(seed: String): Int {
            val idx = Math.floorMod(seed.hashCode(), AVATAR_PALETTE.size)
            return AVATAR_PALETTE[idx]
        }

        private fun JSONObject.optNonNullString(key: String): String {
            return if (isNull(key)) "" else optString(key, "").trim()
        }

        internal fun parsePayloadJson(payloadJson: String): BubblePayload? {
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
                BubblePayload(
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
    }
}
