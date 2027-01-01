package com.codeandcafe.blog

import android.Manifest
import android.app.ActivityManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import androidx.core.content.ContextCompat
import androidx.core.content.LocusIdCompat
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import org.json.JSONArray

/**
 * Manages pure Android 11+ (API 30+) Native Chat Bubbles (`NotificationCompat.BubbleMetadata`,
 * `NotificationCompat.MessagingStyle` with bounded recent message history, long-lived
 * `ShortcutInfoCompat`, high-importance `chat_messages` notification channel, runtime
 * notification permission status, and deep-link navigation between [BubbleChatActivity]
 * and [MainActivity]).
 *
 * Messages never depend on the bubble permission: [showMessageNotification] posts the same
 * conversation as a normal heads-up notification when bubbles are unsupported or turned off.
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

    internal data class ActiveBubbleRecord(
        val conversationId: String,
        val title: String,
        val senderName: String,
        val messageText: String,
        val avatarUrl: String?,
        val isGroup: Boolean,
        val unreadCount: Int,
        val timestampMs: Long,
        val postedAtMs: Long,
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
            ChatBubbleHelpers.readBubblePreference(notificationManager)
        }
        val globalBubblesEnabled = if (!bubblesSupported) {
            false
        } else {
            ChatBubbleHelpers.areGlobalBubblesEnabled(notificationManager)
        }
        val bubblesAllowed = if (!bubblesSupported) {
            false
        } else {
            computeBubblesAllowed(
                bubblesSupported = true,
                bubblePreference = bubblePreference,
                channelCanBubble = ChatBubbleHelpers.isChannelBubbleEnabled(notificationManager),
                channelNotBlocked = ChatBubbleHelpers.isChannelNotBlocked(notificationManager),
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
        return ChatBubbleHelpers.openNotificationSettings(appContext, hostContext)
    }

    fun openBubbleSettings(hostContext: Context): Boolean {
        ensureChannel()
        return ChatBubbleHelpers.openBubbleSettings(appContext, hostContext)
    }

    fun showBubbleFromJson(payloadJson: String, isAppForeground: Boolean): Boolean {
        val payload = parsePayloadJson(payloadJson) ?: return false
        return showBubble(payload, isAppForeground)
    }

    fun syncBubbleMetadataFromJson(payloadJson: String): Boolean {
        val payload = parsePayloadJson(payloadJson) ?: return false
        return syncBubbleMetadata(payload)
    }

    fun syncBubbleMetadata(payload: BubblePayload): Boolean {
        val conversationId = payload.conversationId.trim()
        if (conversationId.isEmpty() || !isBubblesSupported()) {
            return false
        }
        val existing = getActiveBubbleRecord(conversationId) ?: return false
        val effectiveTitle = payload.title.trim()
            .ifEmpty { existing.title }
            .ifEmpty { appContext.getString(R.string.chat_bubble_default_title) }
            .take(MAX_TITLE_LENGTH)
        val effectiveSender = payload.senderName.trim()
            .ifEmpty { existing.senderName }
            .ifEmpty { effectiveTitle }
            .take(MAX_SENDER_LENGTH)
        val effectiveMessage = payload.messageText.trim()
            .ifEmpty { existing.messageText }
            .ifEmpty { effectiveTitle }
            .take(MAX_MESSAGE_LENGTH)
        val validatedAvatarUrl = BubbleAvatarLoader.validateAvatarUrl(payload.avatarUrl)
        val updated = existing.copy(
            title = effectiveTitle,
            senderName = effectiveSender,
            messageText = effectiveMessage,
            avatarUrl = validatedAvatarUrl,
            isGroup = payload.isGroup,
            unreadCount = payload.unreadCount,
        )
        updateActiveBubbleRecord(updated)

        val cachedBitmap = BubbleAvatarLoader.getCached(validatedAvatarUrl)
        val avatarIcon = if (cachedBitmap != null) {
            IconCompat.createWithAdaptiveBitmap(cachedBitmap)
        } else {
            ChatBubbleHelpers.createAdaptiveInitialsIcon(
                label = if (updated.isGroup) updated.title else updated.senderName,
                seed = conversationId,
            )
        }

        val posted = postBubbleNotificationInternal(
            record = updated,
            avatarIcon = avatarIcon,
            autoExpand = false,
            silentUpdate = true,
            appendHistory = false,
        )

        if (validatedAvatarUrl != null && cachedBitmap == null) {
            loadAvatarAsyncAndRepublish(conversationId, validatedAvatarUrl)
        }

        return posted
    }

    fun getActiveBubbleIdsReconciled(): List<String> {
        val tracked = getActiveBubbleIds()
        if (tracked.isEmpty()) return emptyList()
        val nm = notificationManager ?: return tracked
        val activeNotifIds = try {
            nm.activeNotifications
                .filter { it.notification?.channelId == CHANNEL_ID }
                .map { it.id }
                .toSet()
        } catch (_: Throwable) {
            return tracked
        }
        val now = System.currentTimeMillis()
        val expandedIds = BubbleChatActivity.getExpandedConversationIds()
        val staleIds = mutableListOf<String>()
        for (convId in tracked) {
            if (convId in expandedIds) continue
            val record = getActiveBubbleRecord(convId) ?: continue
            if (now - record.postedAtMs < ACTIVE_RECONCILE_GRACE_MS) continue
            if (notificationIdForConversation(convId) !in activeNotifIds) {
                staleIds.add(convId)
            }
        }
        if (staleIds.isNotEmpty()) {
            for (staleId in staleIds) {
                removeActiveBubble(staleId)
                clearMessageHistory(staleId)
            }
        }
        return getActiveBubbleIds()
    }

    fun getActiveBubbleIdsReconciledJson(): String {
        val ids = getActiveBubbleIdsReconciled()
        return JSONArray(ids).toString()
    }

    fun showBubble(payload: BubblePayload, isAppForeground: Boolean): Boolean {
        val conversationId = payload.conversationId.trim()
        if (conversationId.isEmpty() || !isBubblesSupported()) {
            return false
        }

        ensureChannel()
        ChatBubbleStateStore.removePlainNotification(conversationId)

        val record = buildRecord(conversationId, payload)
        val validatedAvatarUrl = record.avatarUrl

        val evictedId = trackActiveBubble(
            record = record,
            expandedConversationIds = BubbleChatActivity.getExpandedConversationIds(),
            maxActive = MAX_ACTIVE_BUBBLES,
        )
        if (!evictedId.isNullOrEmpty() && evictedId != conversationId) {
            clearMessageHistory(evictedId)
            BubbleChatActivity.finishForConversation(evictedId)
            try {
                NotificationManagerCompat.from(appContext)
                    .cancel(notificationIdForConversation(evictedId))
            } catch (_: Throwable) {
                // Ignore eviction cancellation failure.
            }
        }

        val cachedBitmap = BubbleAvatarLoader.getCached(validatedAvatarUrl)
        val autoExpand = shouldAutoExpandBubble(payload.autoExpand, isAppForeground)
        val posted = postBubbleNotificationInternal(
            record = record,
            avatarIcon = avatarIconFor(record, cachedBitmap),
            autoExpand = autoExpand,
            silentUpdate = false,
            appendHistory = true,
        )
        if (!posted) {
            removeActiveBubble(conversationId)
            return false
        }

        MainActivity.notifyActiveBubblesChanged()

        if (validatedAvatarUrl != null && cachedBitmap == null) {
            loadAvatarAsyncAndRepublish(conversationId, validatedAvatarUrl)
        }

        return true
    }

    /**
     * Posts a message as a normal notification (sound, heads-up, lock screen) without any bubble.
     * Works on every supported Android version and never counts toward [MAX_ACTIVE_BUBBLES], so
     * notifications of other conversations are not evicted.
     */
    fun showMessageNotification(payload: BubblePayload): Boolean {
        val conversationId = payload.conversationId.trim()
        if (conversationId.isEmpty()) {
            return false
        }

        ensureChannel()
        if (removeActiveBubble(conversationId)) {
            MainActivity.notifyActiveBubblesChanged()
        }
        if (!isNotificationShowing(conversationId)) {
            // The previous notification was swiped away: do not repeat messages already seen.
            clearMessageHistory(conversationId)
        }

        val record = buildRecord(conversationId, payload)
        val cachedBitmap = BubbleAvatarLoader.getCached(record.avatarUrl)
        ChatBubbleStateStore.trackPlainNotification(record)
        val posted = postBubbleNotificationInternal(
            record = record,
            avatarIcon = avatarIconFor(record, cachedBitmap),
            autoExpand = false,
            silentUpdate = false,
            appendHistory = true,
            asBubble = false,
        )
        if (!posted) {
            ChatBubbleStateStore.removePlainNotification(conversationId)
            return false
        }
        val avatarUrl = record.avatarUrl
        if (avatarUrl != null && cachedBitmap == null) {
            loadAvatarAsyncAndRepublish(conversationId, avatarUrl)
        }
        return true
    }

    private fun isNotificationShowing(conversationId: String): Boolean {
        val nm = notificationManager ?: return false
        val notificationId = notificationIdForConversation(conversationId)
        return try {
            nm.activeNotifications.any { it.id == notificationId }
        } catch (_: Throwable) {
            false
        }
    }

    private fun avatarIconFor(record: ActiveBubbleRecord, cachedBitmap: Bitmap?): IconCompat {
        return if (cachedBitmap != null) {
            IconCompat.createWithAdaptiveBitmap(cachedBitmap)
        } else {
            ChatBubbleHelpers.createAdaptiveInitialsIcon(
                label = if (record.isGroup) record.title else record.senderName,
                seed = record.conversationId,
            )
        }
    }

    private fun buildRecord(conversationId: String, payload: BubblePayload): ActiveBubbleRecord {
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
        return ActiveBubbleRecord(
            conversationId = conversationId,
            title = effectiveTitle,
            senderName = effectiveSender,
            messageText = effectiveMessage,
            avatarUrl = BubbleAvatarLoader.validateAvatarUrl(payload.avatarUrl),
            isGroup = payload.isGroup,
            unreadCount = payload.unreadCount,
            timestampMs = effectiveTimestamp,
            postedAtMs = System.currentTimeMillis(),
        )
    }

    private fun loadAvatarAsyncAndRepublish(conversationId: String, validatedAvatarUrl: String) {
        val bgColor = avatarBackgroundColorFor(conversationId)
        val authToken = SecurePrefsVault(appContext).getToken()
        BubbleAvatarLoader.loadAsync(
            rawUrl = validatedAvatarUrl,
            bgColor = bgColor,
            authToken = authToken,
        ) { downloadedBitmap ->
            if (downloadedBitmap == null || downloadedBitmap.isRecycled) return@loadAsync
            val bubbleRecord = getActiveBubbleRecord(conversationId)
            val current = bubbleRecord
                ?: ChatBubbleStateStore.getPlainNotification(conversationId)
                    ?.takeIf { isNotificationShowing(conversationId) }
                ?: return@loadAsync
            if (current.avatarUrl != validatedAvatarUrl) return@loadAsync
            postBubbleNotificationInternal(
                record = current,
                avatarIcon = IconCompat.createWithAdaptiveBitmap(downloadedBitmap),
                autoExpand = false,
                silentUpdate = true,
                appendHistory = false,
                asBubble = bubbleRecord != null,
            )
        }
    }

    private fun postBubbleNotificationInternal(
        record: ActiveBubbleRecord,
        avatarIcon: IconCompat,
        autoExpand: Boolean,
        silentUpdate: Boolean,
        appendHistory: Boolean,
        asBubble: Boolean = true,
    ): Boolean {
        val conversationId = record.conversationId
        val shortcutId = buildShortcutId(conversationId)
        val effectiveTitle = record.title
        val effectiveSender = record.senderName
        val effectiveMessage = record.messageText
        val effectiveTimestamp = record.timestampMs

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

        val senderEntryKey = if (record.isGroup) {
            "${shortcutId}_${sanitizeConversationId(effectiveSender).ifEmpty { "member" }}"
        } else {
            shortcutId
        }
        val historyEntries = if (appendHistory) {
            recordMessageHistory(
                conversationId = conversationId,
                senderName = effectiveSender,
                senderKey = senderEntryKey,
                text = effectiveMessage,
                timestampMs = effectiveTimestamp,
            )
        } else {
            val existingHistory = getMessageHistory(conversationId)
            if (existingHistory.isNotEmpty()) {
                existingHistory
            } else {
                listOf(
                    HistoryEntry(
                        senderName = effectiveSender,
                        senderKey = senderEntryKey,
                        text = effectiveMessage,
                        timestampMs = effectiveTimestamp,
                    ),
                )
            }
        }

        val messagingStyle = NotificationCompat.MessagingStyle(selfPerson)
        messagingStyle.setGroupConversation(record.isGroup)
        if (record.isGroup || !effectiveTitle.equals(effectiveSender, ignoreCase = true)) {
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
                            ChatBubbleHelpers.createAdaptiveInitialsIcon(
                                label = entry.senderName,
                                seed = "$conversationId:${entry.senderName}",
                            ),
                        )
                        .build()
                }
            }
            messagingStyle.addMessage(entry.text, entry.timestampMs, person)
        }

        val builder = NotificationCompat.Builder(appContext, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification_chat)
            .setContentTitle(effectiveTitle)
            .setContentText(effectiveMessage)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setShortcutId(shortcutId)
            .setLocusId(locusId)
            .setStyle(messagingStyle)
            .setContentIntent(contentPendingIntent)
            .setAutoCancel(true)
            .setWhen(effectiveTimestamp)
            .setShowWhen(true)
            .addPerson(senderPerson)

        if (asBubble) {
            builder.setBubbleMetadata(
                buildBubbleMetadata(
                    conversationId = conversationId,
                    avatarIcon = avatarIcon,
                    autoExpand = autoExpand,
                    suppressNotification = autoExpand || silentUpdate,
                ),
            )
        }

        if (silentUpdate) {
            builder.setOnlyAlertOnce(true)
            builder.setSilent(true)
        }

        val notification = builder.build()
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

    private fun buildBubbleMetadata(
        conversationId: String,
        avatarIcon: IconCompat,
        autoExpand: Boolean,
        suppressNotification: Boolean,
    ): NotificationCompat.BubbleMetadata {
        val bubbleIntent = Intent(appContext, BubbleChatActivity::class.java).apply {
            action = ACTION_OPEN_CONVERSATION
            data = buildBubbleActivityUri(conversationId)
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

        return NotificationCompat.BubbleMetadata.Builder(
            bubblePendingIntent,
            avatarIcon,
        )
            .setDesiredHeight(BUBBLE_DESIRED_HEIGHT_DP)
            .setAutoExpandBubble(autoExpand)
            .setSuppressNotification(suppressNotification)
            .build()
    }

    fun dismissBubble(conversationId: String): Boolean {
        val cleanId = conversationId.trim()
        if (cleanId.isEmpty()) return false
        removeActiveBubble(cleanId)
        ChatBubbleStateStore.removePlainNotification(cleanId)
        clearMessageHistory(cleanId)
        val cancelled = try {
            NotificationManagerCompat.from(appContext)
                .cancel(notificationIdForConversation(cleanId))
            true
        } catch (_: Throwable) {
            false
        }
        MainActivity.notifyActiveBubblesChanged()
        return cancelled
    }

    fun dismissAllBubbles() {
        val activeIds = clearActiveBubbles()
        val plainIds = ChatBubbleStateStore.clearPlainNotifications()
        val historyIds = clearAllMessageHistory()
        val conversationIds = (activeIds + plainIds + historyIds).toSet()
        val compat = NotificationManagerCompat.from(appContext)
        for (convId in conversationIds) {
            try {
                compat.cancel(notificationIdForConversation(convId))
            } catch (_: Throwable) {
                // Ignore individual cancellation failures during teardown.
            }
        }
        val nm = notificationManager
        if (nm != null) {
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
        MainActivity.notifyActiveBubblesChanged()
    }

    fun openConversationInMainApp(hostContext: Context, conversationId: String): Boolean {
        return ChatBubbleHelpers.openConversationInMainApp(hostContext, conversationId)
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

        const val MAX_ACTIVE_BUBBLES = 3
        const val BUBBLE_URI_SCHEME = "cncblog"
        const val BUBBLE_URI_HOST = "bubble"
        const val MAX_HISTORY_MESSAGES_PER_CONVERSATION = 5

        private const val ACTIVE_RECONCILE_GRACE_MS = 1_500L
        private const val SELF_PERSON_KEY = "cnc_self"
        private const val MAX_TITLE_LENGTH = 120
        private const val MAX_SENDER_LENGTH = 80
        private const val MAX_MESSAGE_LENGTH = 500

        fun extractConversationId(intent: Intent?): String? =
            ChatBubbleHelpers.extractConversationId(intent)

        internal fun buildBubbleActivityUriString(conversationId: String): String =
            ChatBubbleHelpers.buildBubbleActivityUriString(conversationId)

        internal fun buildBubbleActivityUri(conversationId: String): Uri =
            ChatBubbleHelpers.buildBubbleActivityUri(conversationId)

        internal fun extractConversationIdFromUriString(rawUri: String?): String? =
            ChatBubbleHelpers.extractConversationIdFromUriString(rawUri)

        internal fun trackActiveBubble(
            record: ActiveBubbleRecord,
            expandedConversationIds: Set<String> = emptySet(),
            maxActive: Int = MAX_ACTIVE_BUBBLES,
        ): String? = ChatBubbleStateStore.trackActiveBubble(record, expandedConversationIds, maxActive)

        internal fun updateActiveBubbleRecord(record: ActiveBubbleRecord): Boolean =
            ChatBubbleStateStore.updateActiveBubbleRecord(record)

        internal fun getActiveBubbleRecord(conversationId: String): ActiveBubbleRecord? =
            ChatBubbleStateStore.getActiveBubbleRecord(conversationId)

        internal fun isBubbleActive(conversationId: String): Boolean =
            ChatBubbleStateStore.isBubbleActive(conversationId)

        internal fun getActiveBubbleIds(): List<String> =
            ChatBubbleStateStore.getActiveBubbleIds()

        internal fun getActiveBubbleIdsJson(): String =
            ChatBubbleStateStore.getActiveBubbleIdsJson()

        internal fun removeActiveBubble(conversationId: String): Boolean =
            ChatBubbleStateStore.removeActiveBubble(conversationId)

        internal fun clearActiveBubbles(): List<String> =
            ChatBubbleStateStore.clearActiveBubbles()

        internal fun buildConversationDeepLinkUri(conversationId: String): Uri =
            ChatBubbleHelpers.buildConversationDeepLinkUri(conversationId)

        internal fun computeBubblesSupported(sdkInt: Int, isLowRamDevice: Boolean): Boolean =
            ChatBubbleHelpers.computeBubblesSupported(sdkInt, isLowRamDevice)

        internal fun normalizeBubblePreference(raw: String?): String =
            ChatBubbleHelpers.normalizeBubblePreference(raw)

        internal fun mapBubblePreference(
            sdkInt: Int,
            sdk31Preference: Int,
            legacyAreBubblesAllowed: Boolean,
        ): String = ChatBubbleHelpers.mapBubblePreference(
            sdkInt = sdkInt,
            sdk31Preference = sdk31Preference,
            legacyAreBubblesAllowed = legacyAreBubblesAllowed,
        )

        internal fun computeBubblesAllowed(
            bubblesSupported: Boolean,
            bubblePreference: String,
            channelCanBubble: Boolean,
            channelNotBlocked: Boolean = true,
            globalBubblesEnabled: Boolean = true,
        ): Boolean = ChatBubbleHelpers.computeBubblesAllowed(
            bubblesSupported = bubblesSupported,
            bubblePreference = bubblePreference,
            channelCanBubble = channelCanBubble,
            channelNotBlocked = channelNotBlocked,
            globalBubblesEnabled = globalBubblesEnabled,
        )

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
        ): List<HistoryEntry> = ChatBubbleStateStore.recordMessageHistory(
            conversationId = conversationId,
            senderName = senderName,
            senderKey = senderKey,
            text = text,
            timestampMs = timestampMs,
        )

        internal fun getMessageHistory(conversationId: String): List<HistoryEntry> =
            ChatBubbleStateStore.getMessageHistory(conversationId)

        internal fun clearMessageHistory(conversationId: String) =
            ChatBubbleStateStore.clearMessageHistory(conversationId)

        internal fun clearAllMessageHistory(): List<String> =
            ChatBubbleStateStore.clearAllMessageHistory()

        internal fun sanitizeConversationId(raw: String): String =
            ChatBubbleHelpers.sanitizeConversationId(raw)

        internal fun buildShortcutId(conversationId: String): String =
            ChatBubbleHelpers.buildShortcutId(conversationId)

        internal fun notificationIdForConversation(conversationId: String): Int =
            ChatBubbleHelpers.notificationIdForConversation(conversationId)

        internal fun bubbleRequestCodeForConversation(conversationId: String): Int =
            ChatBubbleHelpers.bubbleRequestCodeForConversation(conversationId)

        internal fun contentRequestCodeForConversation(conversationId: String): Int =
            ChatBubbleHelpers.contentRequestCodeForConversation(conversationId)

        internal fun extractInitials(label: String): String =
            ChatBubbleHelpers.extractInitials(label)

        internal fun avatarBackgroundColorFor(seed: String): Int =
            ChatBubbleHelpers.avatarBackgroundColorFor(seed)

        internal fun parsePayloadJson(payloadJson: String): BubblePayload? =
            ChatBubbleHelpers.parsePayloadJson(payloadJson)
    }
}
