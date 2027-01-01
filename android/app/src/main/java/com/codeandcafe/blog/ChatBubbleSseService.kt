package com.codeandcafe.blog

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import com.codeandcafe.blog.MiniJson.optObject
import com.codeandcafe.blog.MiniJson.optTrimmedString
import org.json.JSONObject

/**
 * Slim background SSE service for Android 11+ (API 30+) Native Chat Bubbles.
 *
 * - Runs as a compliant `remoteMessaging` foreground service on a silent `IMPORTANCE_MIN`
 *   channel (`chat_bubble_service`).
 * - Maintains a native SSE stream to `/api/chat/stream?token=...` with exponential backoff
 *   (2s..30s) and a 45s read timeout.
 * - Posts official Android Native Bubbles via [ChatBubbleManager.showBubble] only when the
 *   main app is backgrounded, `systemBubbleEnabled` is true, and the event is an incoming
 *   peer `message_created`.
 * - Dismisses stale bubbles on `conversation_read` events from the current user.
 * - Uses only official Android notification and conversation bubble APIs (no overlay views).
 */
class ChatBubbleSseService : Service() {

    private lateinit var vault: SecurePrefsVault
    private lateinit var bubbleManager: ChatBubbleManager
    private lateinit var callNotificationManager: CallNotificationManager

    private val sseActive = AtomicBoolean(false)
    private val sseSleepLock = Object()
    private var sseThread: Thread? = null

    @Volatile
    private var activeConnection: HttpURLConnection? = null

    private var foregroundStarted = false

    internal data class IncomingChatSseEvent(
        val kind: String,
        val conversationId: String,
        val title: String,
        val senderId: String,
        val senderName: String,
        val avatarUrl: String?,
        val messageText: String,
        val isGroup: Boolean,
        val unreadCount: Int,
        val readerUserId: String,
    )

    internal enum class MessageAlertMode { NONE, NOTIFICATION, BUBBLE }

    internal data class IncomingCallSseEvent(
        val kind: String,
        val callId: String,
        val conversationId: String,
        val callType: String,
        val status: String,
        val conversationKind: String,
        val conversationTitle: String,
        val initiatorId: String,
        val initiatorName: String,
    )

    override fun onCreate() {
        super.onCreate()
        vault = SecurePrefsVault(this)
        bubbleManager = ChatBubbleManager(this).apply { ensureChannel() }
        callNotificationManager = CallNotificationManager(this).apply { ensureChannel() }
        isRunning.set(true)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action ?: ACTION_START_SERVICE

        when (action) {
            ACTION_STOP_AND_CLEAR -> {
                callNotificationManager.cancelIncomingCall(null)
                stopAllAndFinish()
                return START_NOT_STICKY
            }

            ACTION_MAIN_APP_FOREGROUND -> {
                isMainAppForeground.set(true)
                callNotificationManager.cancelIncomingCall(null)
                // Pause the duplicate native /api/chat/stream SSE socket while the main WebView
                // is foregrounded (WebView already owns the active chat + call SSE streams).
                // Keep the lightweight service process alive so backgrounding reconnects cleanly.
                stopSseLoop()
                if (!isEligibleToRun()) {
                    stopAllAndFinish()
                    return START_NOT_STICKY
                }
                return START_STICKY
            }

            ACTION_MAIN_APP_BACKGROUND -> {
                isMainAppForeground.set(false)
                if (!isEligibleToRun()) {
                    stopAllAndFinish()
                    return START_NOT_STICKY
                }
                ensureForegroundStarted()
                ensureSseLoopRunning()
                return START_STICKY
            }

            ACTION_START_SERVICE -> {
                if (intent != null) {
                    ensureForegroundStarted()
                }
                if (!isEligibleToRun()) {
                    stopAllAndFinish()
                    return START_NOT_STICKY
                }
                ensureForegroundStarted()
                if (shouldMaintainNativeSseSocket(
                        hasAuthSession = true,
                        isMainAppForeground = isMainAppForeground.get(),
                    )
                ) {
                    ensureSseLoopRunning()
                } else {
                    stopSseLoop()
                }
                return START_STICKY
            }

            else -> {
                if (intent != null) {
                    ensureForegroundStarted()
                }
                if (!isEligibleToRun()) {
                    stopAllAndFinish()
                    return START_NOT_STICKY
                }
                ensureForegroundStarted()
                if (shouldMaintainNativeSseSocket(
                        hasAuthSession = true,
                        isMainAppForeground = isMainAppForeground.get(),
                    )
                ) {
                    ensureSseLoopRunning()
                } else {
                    stopSseLoop()
                }
                return START_STICKY
            }
        }
    }

    override fun onDestroy() {
        stopSseLoop()
        if (foregroundStarted) {
            try {
                ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
            } catch (_: Throwable) {
                // Ignore teardown foreground errors.
            }
            foregroundStarted = false
        }
        isRunning.set(false)
        super.onDestroy()
    }

    private fun isEligibleToRun(): Boolean {
        return shouldRunBackgroundSseService(hasAuthSession = vault.hasAuthSession())
    }

    private fun stopAllAndFinish() {
        stopSseLoop()
        if (foregroundStarted) {
            try {
                ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
            } catch (_: Throwable) {
                // Ignore stopForeground failures.
            }
            foregroundStarted = false
        }
        isRunning.set(false)
        stopSelf()
    }

    private fun ensureForegroundStarted() {
        if (foregroundStarted) return
        ensureServiceNotificationChannel()

        val launchIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentPendingIntent = PendingIntent.getActivity(
            this,
            SERVICE_PENDING_INTENT_CODE,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val notification = NotificationCompat.Builder(this, SERVICE_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification_chat)
            .setContentTitle(getString(R.string.chat_bubble_service_notif_title))
            .setContentText(getString(R.string.chat_bubble_service_notif_text))
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(contentPendingIntent)
            .build()

        val foregroundType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING
        } else {
            0
        }

        try {
            ServiceCompat.startForeground(
                this,
                SERVICE_NOTIFICATION_ID,
                notification,
                foregroundType,
            )
            foregroundStarted = true
        } catch (_: Throwable) {
            // Avoid crashing if OEM restricts foreground service start during rapid teardown.
        }
    }

    private fun ensureServiceNotificationChannel() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        if (nm.getNotificationChannel(SERVICE_CHANNEL_ID) != null) return
        val channel = NotificationChannel(
            SERVICE_CHANNEL_ID,
            getString(R.string.chat_bubble_service_channel_name),
            NotificationManager.IMPORTANCE_MIN,
        ).apply {
            description = getString(R.string.chat_bubble_service_channel_description)
            setShowBadge(false)
            setSound(null, null)
            enableVibration(false)
            enableLights(false)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                setAllowBubbles(false)
            }
        }
        nm.createNotificationChannel(channel)
    }

    private fun ensureSseLoopRunning() {
        if (!sseActive.compareAndSet(false, true)) {
            return
        }
        val worker = Thread({ runSseLoop() }, "cnc-chat-bubble-sse").apply {
            isDaemon = true
        }
        sseThread = worker
        worker.start()
    }

    private fun stopSseLoop() {
        sseActive.set(false)
        try {
            activeConnection?.disconnect()
        } catch (_: Throwable) {
            // Ignore disconnect failures.
        }
        activeConnection = null
        synchronized(sseSleepLock) {
            sseSleepLock.notifyAll()
        }
        sseThread?.interrupt()
        sseThread = null
    }

    private fun runSseLoop() {
        var reconnectAttempt = 0
        while (sseActive.get()) {
            val token = vault.getToken()?.trim().orEmpty()
            val myUserId = vault.getUserId()?.trim().orEmpty()
            if (!shouldMaintainNativeSseSocket(
                    hasAuthSession = token.isNotEmpty() && myUserId.isNotEmpty(),
                    isMainAppForeground = isMainAppForeground.get(),
                )
            ) {
                sseActive.set(false)
                return
            }

            var connection: HttpURLConnection? = null
            try {
                val streamUrl = buildSseStreamUrl(BuildConfig.API_BASE_URL, token)
                connection = (URL(streamUrl).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = SSE_CONNECT_TIMEOUT_MS
                    readTimeout = SSE_READ_TIMEOUT_MS
                    useCaches = false
                    doInput = true
                    setRequestProperty("Accept", "text/event-stream")
                    setRequestProperty("Cache-Control", "no-cache")
                    setRequestProperty("Connection", "keep-alive")
                }
                activeConnection = connection

                val statusCode = connection.responseCode
                if (statusCode == HttpURLConnection.HTTP_UNAUTHORIZED ||
                    statusCode == HttpURLConnection.HTTP_FORBIDDEN
                ) {
                    // Session expired or invalidated; stop reconnecting until re-authenticated.
                    sseActive.set(false)
                    return
                }

                if (statusCode == HttpURLConnection.HTTP_OK) {
                    reconnectAttempt = 0
                    BufferedReader(
                        InputStreamReader(connection.inputStream, StandardCharsets.UTF_8),
                    ).use { reader ->
                        var currentEvent = ""
                        val dataBuilder = StringBuilder()

                        while (sseActive.get()) {
                            val line = reader.readLine() ?: break
                            when {
                                line.isEmpty() -> {
                                    if (dataBuilder.isNotEmpty()) {
                                        val payloadStr = dataBuilder.toString()
                                        val eventName = currentEvent
                                        currentEvent = ""
                                        dataBuilder.setLength(0)
                                        handleRawSseFrame(eventName, payloadStr)
                                    } else {
                                        currentEvent = ""
                                    }
                                }
                                line.startsWith(":") -> {
                                    // SSE heartbeat comment.
                                }
                                line.startsWith("event:") -> {
                                    currentEvent = line.substring(6).trim()
                                }
                                line.startsWith("data:") -> {
                                    if (dataBuilder.isNotEmpty()) {
                                        dataBuilder.append('\n')
                                    }
                                    dataBuilder.append(line.substring(5).trimStart())
                                }
                            }
                        }
                    }
                }
            } catch (_: Throwable) {
                // Network timeout, socket drop, or intentional disconnect; backoff below if active.
            } finally {
                try {
                    connection?.disconnect()
                } catch (_: Throwable) {
                    // Ignore disconnect cleanup error.
                }
                if (activeConnection === connection) {
                    activeConnection = null
                }
            }

            if (!sseActive.get()) {
                return
            }

            val delayMs = computeReconnectBackoffMs(reconnectAttempt)
            reconnectAttempt += 1
            synchronized(sseSleepLock) {
                if (sseActive.get()) {
                    try {
                        sseSleepLock.wait(delayMs)
                    } catch (_: InterruptedException) {
                        if (!sseActive.get()) {
                            return
                        }
                    }
                }
            }
        }
    }

    private fun handleRawSseFrame(eventName: String, dataJson: String) {
        if (eventName.isNotEmpty() && !eventName.equals("chat", ignoreCase = true)) {
            return
        }
        val myUserId = vault.getUserId()?.trim().orEmpty()
        val callEvent = parseCallSseEventJson(dataJson)
        if (callEvent != null) {
            handleCallSseEvent(callEvent, myUserId)
            return
        }
        val parsed = parseChatSseEventJson(dataJson) ?: return

        if (parsed.kind == "conversation_read") {
            if (shouldDismissOnConversationRead(
                    readerUserId = parsed.readerUserId,
                    myUserId = myUserId,
                    conversationId = parsed.conversationId,
                    activeBubbleConversationId = activeBubbleConversationId.get(),
                ) &&
                !isConversationActiveInBubble(parsed.conversationId)
            ) {
                bubbleManager.dismissBubble(parsed.conversationId)
            }
            return
        }

        if (parsed.kind == "conversation_updated") {
            if (bubbleManager.isBubblesSupported() &&
                ChatBubbleManager.isBubbleActive(parsed.conversationId)
            ) {
                bubbleManager.syncBubbleMetadata(
                    ChatBubbleManager.BubblePayload(
                        conversationId = parsed.conversationId,
                        title = parsed.title,
                        senderName = parsed.senderName,
                        messageText = parsed.messageText,
                        avatarUrl = parsed.avatarUrl,
                        isGroup = parsed.isGroup,
                        autoExpand = false,
                        unreadCount = parsed.unreadCount,
                        timestampMs = System.currentTimeMillis(),
                    ),
                )
            }
            return
        }

        val bubbleStatus = bubbleManager.getBubbleStatus()
        val alertMode = resolveMessageAlertMode(
            kind = parsed.kind,
            senderId = parsed.senderId,
            myUserId = myUserId,
            isMainAppForeground = isMainAppForeground.get(),
            bubblesAllowed = bubbleStatus.bubblesSupported && bubbleStatus.bubblesAllowed,
            systemBubbleEnabled = vault.isSystemBubbleEnabled(),
            bubblePreference = bubbleStatus.bubblePreference,
            conversationId = parsed.conversationId,
            selectedConversationIds = vault.getSelectedBubbleConversationIds(),
        )
        if (alertMode == MessageAlertMode.NONE) {
            return
        }

        // Skip re-posting a notification if the user is actively viewing this conversation in a bubble.
        if (isConversationActiveInBubble(parsed.conversationId)) {
            return
        }

        val effectiveTitle = parsed.title
            .ifBlank { parsed.senderName }
            .ifBlank { getString(R.string.chat_bubble_default_title) }
        val effectiveSender = parsed.senderName
            .ifBlank { effectiveTitle }
            .ifBlank { getString(R.string.chat_bubble_default_sender) }
        val effectiveMessage = parsed.messageText.ifBlank { effectiveTitle }

        val payload = ChatBubbleManager.BubblePayload(
            conversationId = parsed.conversationId,
            title = effectiveTitle,
            senderName = effectiveSender,
            messageText = effectiveMessage,
            avatarUrl = parsed.avatarUrl,
            isGroup = parsed.isGroup,
            autoExpand = false,
            unreadCount = parsed.unreadCount,
            timestampMs = System.currentTimeMillis(),
        )
        val shownAsBubble = alertMode == MessageAlertMode.BUBBLE &&
            bubbleManager.showBubble(payload, isAppForeground = false)
        if (!shownAsBubble) {
            bubbleManager.showMessageNotification(payload)
        }
    }

    private fun handleCallSseEvent(event: IncomingCallSseEvent, myUserId: String) {
        if (event.kind == "call_ended") {
            callNotificationManager.cancelIncomingCall(event.callId)
            return
        }
        if (event.kind == "call_updated" &&
            (event.status == "ended" || event.status == "missed" || event.status == "declined")
        ) {
            callNotificationManager.cancelIncomingCall(event.callId)
            return
        }
        if (!shouldShowIncomingCallNotification(
                kind = event.kind,
                initiatorId = event.initiatorId,
                myUserId = myUserId,
                isMainAppForeground = isMainAppForeground.get(),
                callId = event.callId,
                conversationId = event.conversationId,
            )
        ) {
            return
        }
        callNotificationManager.showIncomingCall(
            CallNotificationManager.IncomingCallPayload(
                callId = event.callId,
                conversationId = event.conversationId,
                callType = event.callType,
                callerName = event.initiatorName,
                conversationTitle = event.conversationTitle,
                isGroup = event.conversationKind.equals("group", ignoreCase = true),
            ),
        )
    }

    companion object {
        const val ACTION_START_SERVICE = "com.codeandcafe.blog.action.START_CHAT_BUBBLE_SSE"
        const val ACTION_MAIN_APP_FOREGROUND = "com.codeandcafe.blog.action.MAIN_APP_FOREGROUND"
        const val ACTION_MAIN_APP_BACKGROUND = "com.codeandcafe.blog.action.MAIN_APP_BACKGROUND"
        const val ACTION_STOP_AND_CLEAR = "com.codeandcafe.blog.action.STOP_AND_CLEAR"

        const val SERVICE_CHANNEL_ID = "chat_bubble_service"
        private const val SERVICE_NOTIFICATION_ID = 19_901
        private const val SERVICE_PENDING_INTENT_CODE = 19_902

        private const val SSE_CONNECT_TIMEOUT_MS = 15_000
        private const val SSE_READ_TIMEOUT_MS = 45_000
        private const val SSE_BACKOFF_MIN_MS = 2_000L
        private const val SSE_BACKOFF_MAX_MS = 30_000L

        val isMainAppForeground = AtomicBoolean(false)
        val isRunning = AtomicBoolean(false)
        val activeBubbleConversationId = AtomicReference<String?>(null)
        private val activeBubbleIdsLock = Any()
        private val activeBubbleConversationIds = LinkedHashSet<String>()

        fun startServiceIfEligible(context: Context): Boolean {
            val appCtx = context.applicationContext
            val vault = SecurePrefsVault(appCtx)
            if (!shouldRunBackgroundSseService(hasAuthSession = vault.hasAuthSession())) {
                return false
            }
            val intent = Intent(appCtx, ChatBubbleSseService::class.java).apply {
                action = ACTION_START_SERVICE
            }
            return try {
                ContextCompat.startForegroundService(appCtx, intent)
                true
            } catch (_: Throwable) {
                false
            }
        }

        fun notifyMainAppForeground(context: Context) {
            isMainAppForeground.set(true)
            if (!isRunning.get()) return
            val appCtx = context.applicationContext
            val intent = Intent(appCtx, ChatBubbleSseService::class.java).apply {
                action = ACTION_MAIN_APP_FOREGROUND
            }
            try {
                appCtx.startService(intent)
            } catch (_: Throwable) {
                // Ignore if service is already tearing down.
            }
        }

        fun notifyMainAppBackground(context: Context) {
            isMainAppForeground.set(false)
            if (!isRunning.get()) return
            val appCtx = context.applicationContext
            val intent = Intent(appCtx, ChatBubbleSseService::class.java).apply {
                action = ACTION_MAIN_APP_BACKGROUND
            }
            try {
                appCtx.startService(intent)
            } catch (_: Throwable) {
                // Ignore background service delivery restrictions.
            }
        }

        fun setActiveBubbleConversation(conversationId: String?) {
            val clean = conversationId?.trim()?.takeIf { it.isNotEmpty() }
            synchronized(activeBubbleIdsLock) {
                activeBubbleConversationIds.clear()
                if (clean != null) {
                    activeBubbleConversationIds.add(clean)
                }
                activeBubbleConversationId.set(clean)
            }
        }

        fun addActiveBubbleConversation(conversationId: String?) {
            val clean = conversationId?.trim()?.takeIf { it.isNotEmpty() } ?: return
            synchronized(activeBubbleIdsLock) {
                activeBubbleConversationIds.remove(clean)
                activeBubbleConversationIds.add(clean)
                activeBubbleConversationId.set(clean)
            }
        }

        fun removeActiveBubbleConversation(conversationId: String?) {
            val clean = conversationId?.trim()?.takeIf { it.isNotEmpty() } ?: return
            synchronized(activeBubbleIdsLock) {
                activeBubbleConversationIds.remove(clean)
                activeBubbleConversationId.set(activeBubbleConversationIds.lastOrNull())
            }
        }

        fun isConversationActiveInBubble(conversationId: String?): Boolean {
            val clean = conversationId?.trim()?.takeIf { it.isNotEmpty() } ?: return false
            return synchronized(activeBubbleIdsLock) {
                clean in activeBubbleConversationIds || activeBubbleConversationId.get() == clean
            }
        }

        fun stopAndClear(context: Context) {
            val appCtx = context.applicationContext
            if (!isRunning.get()) return
            val intent = Intent(appCtx, ChatBubbleSseService::class.java).apply {
                action = ACTION_STOP_AND_CLEAR
            }
            try {
                appCtx.startService(intent)
            } catch (_: Throwable) {
                try {
                    appCtx.stopService(Intent(appCtx, ChatBubbleSseService::class.java))
                } catch (_: Throwable) {
                    // Ignore stop failures.
                }
            }
        }

        internal fun buildSseStreamUrl(apiBaseUrl: String, token: String): String {
            val cleanBase = apiBaseUrl.trim().trimEnd('/')
            val encodedToken = URLEncoder.encode(token.trim(), StandardCharsets.UTF_8.name())
            return "$cleanBase/api/chat/stream?token=$encodedToken&presence=background"
        }

        internal fun computeReconnectBackoffMs(attempt: Int): Long {
            val clampedShift = attempt.coerceIn(0, 4)
            return (SSE_BACKOFF_MIN_MS shl clampedShift).coerceAtMost(SSE_BACKOFF_MAX_MS)
        }

        internal fun shouldRunBackgroundSseService(hasAuthSession: Boolean): Boolean {
            return hasAuthSession
        }

        internal fun shouldMaintainNativeSseSocket(
            hasAuthSession: Boolean,
            isMainAppForeground: Boolean,
        ): Boolean {
            return hasAuthSession && !isMainAppForeground
        }

        /**
         * Decides how a background message reaches the user. Turning bubbles off (in the app or in
         * Android settings) only removes the bubble: the message is still a normal notification.
         */
        internal fun resolveMessageAlertMode(
            kind: String,
            senderId: String,
            myUserId: String,
            isMainAppForeground: Boolean,
            bubblesAllowed: Boolean,
            systemBubbleEnabled: Boolean = true,
            bubblePreference: String = ChatBubbleManager.BUBBLE_PREF_ALL,
            conversationId: String = "",
            selectedConversationIds: Set<String> = emptySet(),
        ): MessageAlertMode {
            if (isMainAppForeground || kind != "message_created") return MessageAlertMode.NONE
            if (myUserId.isNotBlank() && senderId.isNotBlank() && senderId == myUserId) {
                return MessageAlertMode.NONE
            }
            if (!bubblesAllowed || !systemBubbleEnabled) return MessageAlertMode.NOTIFICATION
            if (bubblePreference == ChatBubbleManager.BUBBLE_PREF_SELECTED &&
                selectedConversationIds.isNotEmpty() &&
                conversationId.isNotBlank() &&
                conversationId !in selectedConversationIds
            ) {
                return MessageAlertMode.NOTIFICATION
            }
            return MessageAlertMode.BUBBLE
        }

        internal fun shouldDismissOnConversationRead(
            readerUserId: String,
            myUserId: String,
            conversationId: String,
            activeBubbleConversationId: String? = null,
        ): Boolean {
            if (conversationId.isBlank()) return false
            if (myUserId.isBlank() || readerUserId != myUserId) return false
            if (!activeBubbleConversationId.isNullOrBlank() &&
                activeBubbleConversationId == conversationId
            ) {
                return false
            }
            return true
        }

        internal fun shouldShowIncomingCallNotification(
            kind: String,
            initiatorId: String,
            myUserId: String,
            isMainAppForeground: Boolean,
            callId: String,
            conversationId: String,
        ): Boolean {
            if (kind != "call_started") return false
            if (isMainAppForeground) return false
            if (callId.isBlank() || conversationId.isBlank()) return false
            if (myUserId.isNotBlank() && initiatorId.isNotBlank() && initiatorId == myUserId) {
                return false
            }
            return true
        }

        internal fun parseCallSseEventJson(dataJson: String): IncomingCallSseEvent? {
            val root = MiniJson.parseObject(dataJson) ?: return null
            val kind = root.optTrimmedString("kind")
            if (kind != "call_started" && kind != "call_updated" && kind != "call_ended") {
                return null
            }
            val callObj = root.optObject("call")
            val callId = callObj.optTrimmedString("id")
                .ifEmpty { root.optTrimmedString("callId") }
            if (callId.isEmpty()) return null

            val conversationId = callObj.optTrimmedString("conversationId")
                .ifEmpty { root.optTrimmedString("conversationId") }
            if (kind == "call_started" && conversationId.isEmpty()) {
                return null
            }

            val callType = CallNotificationManager.normalizeCallType(
                callObj.optTrimmedString("callType")
                    .ifEmpty { root.optTrimmedString("callType") },
            )
            val status = callObj.optTrimmedString("status")
            val conversationKind = callObj.optTrimmedString("conversationKind")
            val conversationTitle = callObj.optTrimmedString("conversationTitle")

            val initiatorObj = callObj.optObject("initiator")
            val initiatorId = initiatorObj.optTrimmedString("id")
                .ifEmpty { callObj.optTrimmedString("initiatorId") }
            val initiatorName = initiatorObj.optTrimmedString("fullName")
                .ifEmpty { initiatorObj.optTrimmedString("username") }

            return IncomingCallSseEvent(
                kind = kind,
                callId = callId,
                conversationId = conversationId,
                callType = callType,
                status = status,
                conversationKind = conversationKind,
                conversationTitle = conversationTitle,
                initiatorId = initiatorId,
                initiatorName = initiatorName,
            )
        }

        @Suppress("unused")
        private fun JSONObject.optNonNullString(key: String): String {
            return if (isNull(key)) "" else optString(key, "").trim()
        }

        internal fun resolveBubbleAvatarUrl(rawUrl: String?, apiBaseUrl: String = BuildConfig.API_BASE_URL): String? {
            val trimmed = rawUrl?.trim().orEmpty()
            if (trimmed.isEmpty()) return null
            if (trimmed.startsWith("https://", ignoreCase = true)) {
                return trimmed
            }
            if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
                val base = apiBaseUrl.trim().trimEnd('/')
                if (base.startsWith("https://", ignoreCase = true)) {
                    return "$base$trimmed"
                }
            }
            return null
        }

        internal fun parseChatSseEventJson(
            dataJson: String,
            apiBaseUrl: String = BuildConfig.API_BASE_URL,
        ): IncomingChatSseEvent? {
            val obj = MiniJson.parseObject(dataJson) ?: return null
            val kind = obj.optTrimmedString("kind")
            if (kind.isEmpty()) return null

            val conversationObj = obj.optObject("conversation")
            val messageObj = obj.optObject("message")
            val senderObj = messageObj.optObject("sender")
            val peerObj = conversationObj.optObject("peerUser")

            val conversationId = messageObj.optTrimmedString("conversationId")
                .ifEmpty { conversationObj.optTrimmedString("id") }
                .ifEmpty { obj.optTrimmedString("conversationId") }
            if (conversationId.isEmpty()) return null

            val isGroup = conversationObj.optTrimmedString("kind")
                .equals("group", ignoreCase = true)

            val senderId = senderObj.optTrimmedString("id")
                .ifEmpty { messageObj.optTrimmedString("senderId") }
                .ifEmpty { conversationObj.optTrimmedString("lastMessageSenderId") }

            var memberNickname = ""
            if (isGroup && senderId.isNotEmpty()) {
                val membersList = conversationObj?.get("members") as? List<*>
                if (membersList != null) {
                    for (entry in membersList) {
                        val memberObj = entry as? Map<*, *> ?: continue
                        if (memberObj.optTrimmedString("id") == senderId) {
                            memberNickname = memberObj.optTrimmedString("nickname")
                            break
                        }
                    }
                }
            }

            val senderNickname = if (isGroup) {
                memberNickname.ifEmpty { senderObj.optTrimmedString("nickname") }
            } else {
                ""
            }

            val senderName = senderNickname
                .ifEmpty { senderObj.optTrimmedString("fullName") }
                .ifEmpty { senderObj.optTrimmedString("username") }
                .ifEmpty { messageObj.optTrimmedString("senderName") }

            val peerName = peerObj.optTrimmedString("fullName")
                .ifEmpty { peerObj.optTrimmedString("username") }

            val rawAvatar = if (isGroup) {
                conversationObj.optTrimmedString("avatarUrl")
            } else {
                peerObj.optTrimmedString("avatarUrl")
                    .ifEmpty { senderObj.optTrimmedString("avatarUrl") }
            }
            val avatarUrl = resolveBubbleAvatarUrl(rawAvatar, apiBaseUrl)

            val title = conversationObj.optTrimmedString("title")
                .ifEmpty { if (isGroup) "" else peerName }
                .ifEmpty { senderName }

            val sharedPostTitle = messageObj.optObject("sharedPost")
                .optTrimmedString("title")

            val messageText = messageObj.optTrimmedString("content")
                .ifEmpty { sharedPostTitle }
                .ifEmpty { conversationObj.optTrimmedString("lastMessagePreview") }

            val unreadCount = ((conversationObj?.get("unreadCount") as? Number)?.toInt() ?: 1)
                .coerceAtLeast(1)
            val readerUserId = obj.optTrimmedString("readerUserId")

            return IncomingChatSseEvent(
                kind = kind,
                conversationId = conversationId,
                title = title,
                senderId = senderId,
                senderName = senderName,
                avatarUrl = avatarUrl,
                messageText = messageText,
                isGroup = isGroup,
                unreadCount = unreadCount,
                readerUserId = readerUserId,
            )
        }
    }
}
