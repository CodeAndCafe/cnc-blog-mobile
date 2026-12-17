package com.codeandcafe.blog

import android.app.NotificationManager
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class ChatBubbleManagerTest {

    @Before
    fun setUp() {
        ChatBubbleManager.clearAllMessageHistory()
        ChatBubbleManager.clearActiveBubbles()
        ChatBubbleSseService.setActiveBubbleConversation(null)
    }

    @Test
    fun computeBubblesSupported_requiresApi30AndNotLowRam() {
        assertFalse(ChatBubbleManager.computeBubblesSupported(sdkInt = 26, isLowRamDevice = false))
        assertFalse(ChatBubbleManager.computeBubblesSupported(sdkInt = 29, isLowRamDevice = false))
        assertFalse(ChatBubbleManager.computeBubblesSupported(sdkInt = 30, isLowRamDevice = true))
        assertFalse(ChatBubbleManager.computeBubblesSupported(sdkInt = 35, isLowRamDevice = true))

        assertTrue(ChatBubbleManager.computeBubblesSupported(sdkInt = 30, isLowRamDevice = false))
        assertTrue(ChatBubbleManager.computeBubblesSupported(sdkInt = 33, isLowRamDevice = false))
        assertTrue(ChatBubbleManager.computeBubblesSupported(sdkInt = 35, isLowRamDevice = false))
    }

    @Test
    fun mapBubblePreference_handlesApiLevelsAndPreferenceModes() {
        // Below Android 11 (API 30) -> always "none"
        assertEquals(
            ChatBubbleManager.BUBBLE_PREF_NONE,
            ChatBubbleManager.mapBubblePreference(
                sdkInt = 29,
                sdk31Preference = NotificationManager.BUBBLE_PREFERENCE_ALL,
                legacyAreBubblesAllowed = true,
            ),
        )

        // Android 11 (API 30) -> legacy areBubblesAllowed maps to "all" or "none"
        assertEquals(
            ChatBubbleManager.BUBBLE_PREF_ALL,
            ChatBubbleManager.mapBubblePreference(
                sdkInt = 30,
                sdk31Preference = NotificationManager.BUBBLE_PREFERENCE_NONE,
                legacyAreBubblesAllowed = true,
            ),
        )
        assertEquals(
            ChatBubbleManager.BUBBLE_PREF_NONE,
            ChatBubbleManager.mapBubblePreference(
                sdkInt = 30,
                sdk31Preference = NotificationManager.BUBBLE_PREFERENCE_ALL,
                legacyAreBubblesAllowed = false,
            ),
        )

        // Android 12+ (API 31+) -> maps BUBBLE_PREFERENCE_ALL / SELECTED / NONE
        assertEquals(
            ChatBubbleManager.BUBBLE_PREF_ALL,
            ChatBubbleManager.mapBubblePreference(
                sdkInt = 31,
                sdk31Preference = NotificationManager.BUBBLE_PREFERENCE_ALL,
                legacyAreBubblesAllowed = false,
            ),
        )
        assertEquals(
            ChatBubbleManager.BUBBLE_PREF_SELECTED,
            ChatBubbleManager.mapBubblePreference(
                sdkInt = 35,
                sdk31Preference = NotificationManager.BUBBLE_PREFERENCE_SELECTED,
                legacyAreBubblesAllowed = false,
            ),
        )
        assertEquals(
            ChatBubbleManager.BUBBLE_PREF_NONE,
            ChatBubbleManager.mapBubblePreference(
                sdkInt = 35,
                sdk31Preference = NotificationManager.BUBBLE_PREFERENCE_NONE,
                legacyAreBubblesAllowed = true,
            ),
        )
    }

    @Test
    fun computeBubblesAllowed_handlesAospDefaultChannelCanBubbleFalseAndGuards() {
        // Core Android 11-16 AOSP behavior: NotificationChannel.canBubble() returns false
        // (DEFAULT_ALLOW_BUBBLE = -1) even after user selects BUBBLE_PREFERENCE_ALL or SELECTED!
        assertTrue(
            ChatBubbleManager.computeBubblesAllowed(
                bubblesSupported = true,
                bubblePreference = "all",
                channelCanBubble = false,
                channelNotBlocked = true,
                globalBubblesEnabled = true,
            ),
        )
        assertTrue(
            ChatBubbleManager.computeBubblesAllowed(
                bubblesSupported = true,
                bubblePreference = "selected",
                channelCanBubble = false,
                channelNotBlocked = true,
                globalBubblesEnabled = true,
            ),
        )
        // Explicit channel opt-in always permits bubbling
        assertTrue(
            ChatBubbleManager.computeBubblesAllowed(
                bubblesSupported = true,
                bubblePreference = "none",
                channelCanBubble = true,
                channelNotBlocked = true,
                globalBubblesEnabled = false,
            ),
        )
        // Blocked channel (IMPORTANCE_NONE) always blocks bubbling
        assertFalse(
            ChatBubbleManager.computeBubblesAllowed(
                bubblesSupported = true,
                bubblePreference = "all",
                channelCanBubble = true,
                channelNotBlocked = false,
                globalBubblesEnabled = true,
            ),
        )
        // Unsupported device always returns false
        assertFalse(
            ChatBubbleManager.computeBubblesAllowed(
                bubblesSupported = false,
                bubblePreference = "all",
                channelCanBubble = true,
                channelNotBlocked = true,
                globalBubblesEnabled = true,
            ),
        )
        // Preference "none" without explicit channel opt-in returns false
        assertFalse(
            ChatBubbleManager.computeBubblesAllowed(
                bubblesSupported = true,
                bubblePreference = "none",
                channelCanBubble = false,
                channelNotBlocked = true,
                globalBubblesEnabled = true,
            ),
        )
        // Global system Bubbles toggle off without explicit channel opt-in returns false
        assertFalse(
            ChatBubbleManager.computeBubblesAllowed(
                bubblesSupported = true,
                bubblePreference = "all",
                channelCanBubble = false,
                channelNotBlocked = true,
                globalBubblesEnabled = false,
            ),
        )
    }

    @Test
    fun bubbleStatus_serializesExactContractJsonWithoutOverlayKeys() {
        val readyAll = ChatBubbleManager.BubbleStatus(
            bubblesSupported = true,
            notificationsEnabled = true,
            bubblesAllowed = true,
            bubblePreference = "all",
            globalBubblesEnabled = true,
            permissionGranted = true,
            serviceRunning = true,
        )
        assertTrue(readyAll.bubblesEnabled)
        val jsonAll = readyAll.toJsonString()
        assertEquals(
            "{\"bubblesSupported\":true,\"notificationsEnabled\":true,\"bubblesAllowed\":true,\"bubblePreference\":\"all\",\"globalBubblesEnabled\":true,\"permissionGranted\":true,\"serviceRunning\":true}",
            jsonAll,
        )
        assertFalse(jsonAll.contains("overlaySupported"))
        assertFalse(jsonAll.contains("overlayPermissionGranted"))

        val selectedReady = ChatBubbleManager.BubbleStatus(
            bubblesSupported = true,
            notificationsEnabled = true,
            bubblesAllowed = true,
            bubblePreference = "selected",
            globalBubblesEnabled = true,
            permissionGranted = true,
            serviceRunning = false,
        )
        assertTrue(selectedReady.bubblesEnabled)
        assertEquals(
            "{\"bubblesSupported\":true,\"notificationsEnabled\":true,\"bubblesAllowed\":true,\"bubblePreference\":\"selected\",\"globalBubblesEnabled\":true,\"permissionGranted\":true,\"serviceRunning\":false}",
            selectedReady.toJsonString(),
        )

        val globalOff = ChatBubbleManager.BubbleStatus(
            bubblesSupported = true,
            notificationsEnabled = true,
            bubblesAllowed = false,
            bubblePreference = "all",
            globalBubblesEnabled = false,
            permissionGranted = true,
            serviceRunning = false,
        )
        assertFalse(globalOff.bubblesEnabled)
        assertTrue(globalOff.toJsonString().contains("\"globalBubblesEnabled\":false"))

        val missingNotifPermission = ChatBubbleManager.BubbleStatus(
            bubblesSupported = true,
            notificationsEnabled = false,
            bubblesAllowed = true,
            bubblePreference = "all",
            globalBubblesEnabled = true,
            permissionGranted = false,
            serviceRunning = false,
        )
        assertFalse(missingNotifPermission.bubblesEnabled)

        val bubblesDisabled = ChatBubbleManager.BubbleStatus(
            bubblesSupported = true,
            notificationsEnabled = true,
            bubblesAllowed = false,
            bubblePreference = "none",
            globalBubblesEnabled = true,
            permissionGranted = true,
            serviceRunning = false,
        )
        assertFalse(bubblesDisabled.bubblesEnabled)

        val unsupportedUnknownPref = ChatBubbleManager.BubbleStatus(
            bubblesSupported = false,
            notificationsEnabled = true,
            bubblesAllowed = false,
            bubblePreference = "invalid",
            globalBubblesEnabled = false,
            permissionGranted = true,
            serviceRunning = false,
        )
        assertFalse(unsupportedUnknownPref.bubblesEnabled)
        assertTrue(unsupportedUnknownPref.toJsonString().contains("\"bubblePreference\":\"none\""))
    }

    @Test
    fun messageHistory_capsAtFivePerConversationDeduplicatesAndClears() {
        for (i in 1..7) {
            ChatBubbleManager.recordMessageHistory(
                conversationId = "conv-1",
                senderName = "Alice",
                senderKey = "cnc_chat_conv-1",
                text = "Message #$i",
                timestampMs = 1_000L * i,
            )
        }
        val history = ChatBubbleManager.getMessageHistory("conv-1")
        assertEquals(5, history.size)
        assertEquals("Message #3", history.first().text)
        assertEquals("Message #7", history.last().text)

        // Exact duplicate trailing entry (same sender, text, timestamp) is deduplicated
        val afterDup = ChatBubbleManager.recordMessageHistory(
            conversationId = "conv-1",
            senderName = "Alice",
            senderKey = "cnc_chat_conv-1",
            text = "Message #7",
            timestampMs = 7_000L,
        )
        assertEquals(5, afterDup.size)
        assertEquals("Message #3", afterDup.first().text)
        assertEquals("Message #7", afterDup.last().text)

        // Same text at a newer timestamp is kept
        val afterNewTs = ChatBubbleManager.recordMessageHistory(
            conversationId = "conv-1",
            senderName = "Alice",
            senderKey = "cnc_chat_conv-1",
            text = "Message #7",
            timestampMs = 8_000L,
        )
        assertEquals(5, afterNewTs.size)
        assertEquals("Message #4", afterNewTs.first().text)
        assertEquals(8_000L, afterNewTs.last().timestampMs)

        // Clearing one conversation does not clear another
        ChatBubbleManager.recordMessageHistory(
            conversationId = "conv-2",
            senderName = "Bob",
            senderKey = "cnc_chat_conv-2",
            text = "Hello",
            timestampMs = 9_000L,
        )
        ChatBubbleManager.clearMessageHistory("conv-1")
        assertTrue(ChatBubbleManager.getMessageHistory("conv-1").isEmpty())
        assertEquals(1, ChatBubbleManager.getMessageHistory("conv-2").size)

        val clearedIds = ChatBubbleManager.clearAllMessageHistory()
        assertEquals(listOf("conv-2"), clearedIds)
        assertTrue(ChatBubbleManager.getMessageHistory("conv-2").isEmpty())
    }

    @Test
    fun sanitizeAndBuildShortcutId_formatsValidUniqueIds() {
        assertEquals("", ChatBubbleManager.sanitizeConversationId("   "))
        assertEquals("conv_123-abc", ChatBubbleManager.sanitizeConversationId(" conv_123-abc "))
        assertEquals("cnc_chat_65f1a2b3c4d5", ChatBubbleManager.buildShortcutId("65f1a2b3c4d5"))

        val specialA = ChatBubbleManager.buildShortcutId("room/alpha:1")
        val specialB = ChatBubbleManager.buildShortcutId("room/alpha?1")
        assertTrue(specialA.startsWith("cnc_chat_"))
        assertTrue(specialB.startsWith("cnc_chat_"))
        assertNotEquals(specialA, specialB)
        assertTrue(specialA.matches(Regex("^cnc_chat_[A-Za-z0-9_-]+$")))

        val longId = "a".repeat(120)
        val longShortcut = ChatBubbleManager.buildShortcutId(longId)
        assertTrue(longShortcut.startsWith("cnc_chat_"))
        assertTrue(longShortcut.length <= "cnc_chat_".length + 64)
    }

    @Test
    fun notificationAndRequestCodes_areDeterministicAndDisjoint() {
        val idA = "conv-alpha-1"
        val idB = "conv-beta-2"

        val notifA = ChatBubbleManager.notificationIdForConversation(idA)
        val bubbleReqA = ChatBubbleManager.bubbleRequestCodeForConversation(idA)
        val contentReqA = ChatBubbleManager.contentRequestCodeForConversation(idA)

        assertEquals(notifA, ChatBubbleManager.notificationIdForConversation("  $idA  "))
        assertEquals(bubbleReqA, ChatBubbleManager.bubbleRequestCodeForConversation(idA))
        assertEquals(contentReqA, ChatBubbleManager.contentRequestCodeForConversation(idA))

        assertTrue(notifA >= 20_000)
        assertTrue(bubbleReqA >= 40_000)
        assertTrue(contentReqA >= 60_000)

        assertNotEquals(notifA, bubbleReqA)
        assertNotEquals(bubbleReqA, contentReqA)
        assertNotEquals(notifA, ChatBubbleManager.notificationIdForConversation(idB))
        assertNotEquals(bubbleReqA, ChatBubbleManager.bubbleRequestCodeForConversation(idB))
    }

    @Test
    fun shouldAutoExpandBubble_onlyExpandsWhenRequestedAndForeground() {
        assertTrue(ChatBubbleManager.shouldAutoExpandBubble(requestedAutoExpand = true, isAppForeground = true))
        assertFalse(ChatBubbleManager.shouldAutoExpandBubble(requestedAutoExpand = true, isAppForeground = false))
        assertFalse(ChatBubbleManager.shouldAutoExpandBubble(requestedAutoExpand = false, isAppForeground = true))
        assertFalse(ChatBubbleManager.shouldAutoExpandBubble(requestedAutoExpand = false, isAppForeground = false))
    }

    @Test
    fun extractInitials_handlesMultiWordSingleWordAndFallback() {
        assertEquals("MN", ChatBubbleManager.extractInitials("Minh Nguyen"))
        assertEquals("CC", ChatBubbleManager.extractInitials("Code & Cafe"))
        assertEquals("AL", ChatBubbleManager.extractInitials("alice"))
        assertEquals("A", ChatBubbleManager.extractInitials("a"))
        assertEquals("C", ChatBubbleManager.extractInitials("   "))
        assertEquals("C", ChatBubbleManager.extractInitials("!!!"))
    }

    @Test
    fun avatarBackgroundColor_isDeterministicAcrossCalls() {
        val color1 = ChatBubbleManager.avatarBackgroundColorFor("conv-123")
        val color2 = ChatBubbleManager.avatarBackgroundColorFor("conv-123")
        assertEquals(color1, color2)
        // Alpha channel must be fully opaque.
        assertEquals(0xFF000000.toInt(), color1 and 0xFF000000.toInt())
    }

    @Test
    fun securePrefsVault_allowlistAndSystemBubblePrefsHelpers() {
        assertTrue(SecurePrefsVault.isAllowedStorageKey(SecurePrefsVault.KEY_TOKEN))
        assertTrue(SecurePrefsVault.isAllowedStorageKey(SecurePrefsVault.KEY_USER_ID))
        assertTrue(SecurePrefsVault.isAllowedStorageKey(SecurePrefsVault.KEY_THEME))
        assertTrue(SecurePrefsVault.isAllowedStorageKey(SecurePrefsVault.KEY_THEME_PRESET))
        assertTrue(SecurePrefsVault.isAllowedStorageKey(SecurePrefsVault.KEY_LOCALE))
        assertTrue(SecurePrefsVault.isAllowedStorageKey(SecurePrefsVault.KEY_CHAT_BUBBLE_PREFS))
        assertEquals("chatBubblePrefs", SecurePrefsVault.KEY_CHAT_BUBBLE_PREFS)
        assertFalse(SecurePrefsVault.isAllowedStorageKey("arbitraryKey"))

        assertEquals(true, SecurePrefsVault.extractSystemBubbleEnabled("{\"systemBubbleEnabled\":true}"))
        assertEquals(false, SecurePrefsVault.extractSystemBubbleEnabled("{\"systemBubbleEnabled\": false}"))
        assertNull(SecurePrefsVault.extractSystemBubbleEnabled("{}"))
        assertNull(SecurePrefsVault.extractSystemBubbleEnabled("   "))

        assertEquals(
            "{\"systemBubbleEnabled\":false}",
            SecurePrefsVault.mergeSystemBubbleEnabledIntoPrefsJson(null, false),
        )
        assertEquals(
            "{\"systemBubbleEnabled\":true}",
            SecurePrefsVault.mergeSystemBubbleEnabledIntoPrefsJson("", true),
        )
    }

    @Test
    fun chatBubbleSseService_sseUrlAndReconnectBackoff() {
        val sseUrl = ChatBubbleSseService.buildSseStreamUrl("https://api.codeandcafe.com/", " abc+123= ")
        assertEquals(
            "https://api.codeandcafe.com/api/chat/stream?token=abc%2B123%3D&presence=background",
            sseUrl,
        )
        assertTrue(sseUrl.contains("presence=background"))
        assertFalse(sseUrl.contains("presence=active"))

        assertEquals(2_000L, ChatBubbleSseService.computeReconnectBackoffMs(0))
        assertEquals(4_000L, ChatBubbleSseService.computeReconnectBackoffMs(1))
        assertEquals(8_000L, ChatBubbleSseService.computeReconnectBackoffMs(2))
        assertEquals(16_000L, ChatBubbleSseService.computeReconnectBackoffMs(3))
        assertEquals(30_000L, ChatBubbleSseService.computeReconnectBackoffMs(4))
        assertEquals(30_000L, ChatBubbleSseService.computeReconnectBackoffMs(10))
    }

    @Test
    fun chatBubbleSseService_backgroundBubbleAndConversationReadGuards() {
        // Must NOT post while main app is foreground
        assertFalse(
            ChatBubbleSseService.shouldPostBackgroundBubble(
                kind = "message_created",
                senderId = "user-2",
                myUserId = "user-1",
                isMainAppForeground = true,
                systemBubbleEnabled = true,
            ),
        )
        // Must NOT post when systemBubbleEnabled is turned off
        assertFalse(
            ChatBubbleSseService.shouldPostBackgroundBubble(
                kind = "message_created",
                senderId = "user-2",
                myUserId = "user-1",
                isMainAppForeground = false,
                systemBubbleEnabled = false,
            ),
        )
        // Must NOT post own sent messages
        assertFalse(
            ChatBubbleSseService.shouldPostBackgroundBubble(
                kind = "message_created",
                senderId = "user-1",
                myUserId = "user-1",
                isMainAppForeground = false,
                systemBubbleEnabled = true,
            ),
        )
        // Must NOT post non-message_created events
        assertFalse(
            ChatBubbleSseService.shouldPostBackgroundBubble(
                kind = "conversation_read",
                senderId = "user-2",
                myUserId = "user-1",
                isMainAppForeground = false,
                systemBubbleEnabled = true,
            ),
        )
        // MUST post peer message_created while backgrounded and enabled
        assertTrue(
            ChatBubbleSseService.shouldPostBackgroundBubble(
                kind = "message_created",
                senderId = "user-2",
                myUserId = "user-1",
                isMainAppForeground = false,
                systemBubbleEnabled = true,
            ),
        )

        // conversation_read dismisses own-read conversations unless currently open in BubbleChatActivity
        assertTrue(
            ChatBubbleSseService.shouldDismissOnConversationRead(
                readerUserId = "user-1",
                myUserId = "user-1",
                conversationId = "conv-1",
                activeBubbleConversationId = null,
            ),
        )
        assertTrue(
            ChatBubbleSseService.shouldDismissOnConversationRead(
                readerUserId = "user-1",
                myUserId = "user-1",
                conversationId = "conv-1",
                activeBubbleConversationId = "conv-other",
            ),
        )
        assertFalse(
            ChatBubbleSseService.shouldDismissOnConversationRead(
                readerUserId = "user-1",
                myUserId = "user-1",
                conversationId = "conv-1",
                activeBubbleConversationId = "conv-1",
            ),
        )
        assertFalse(
            ChatBubbleSseService.shouldDismissOnConversationRead(
                readerUserId = "user-2",
                myUserId = "user-1",
                conversationId = "conv-1",
                activeBubbleConversationId = null,
            ),
        )

        // Blank / malformed JSON inputs safely return null
        assertNull(ChatBubbleSseService.parseChatSseEventJson(""))
        assertNull(ChatBubbleSseService.parseChatSseEventJson("   "))
        assertNull(ChatBubbleManager.parsePayloadJson(""))
        assertNull(ChatBubbleManager.parsePayloadJson("   "))
    }

    @Test
    fun multiChatBubbles_capsAtThreeEvictsOldestNonExpandedAndParsesBubbleUri() {
        assertEquals(3, ChatBubbleManager.MAX_ACTIVE_BUBBLES)

        fun record(id: String, title: String, ts: Long) = ChatBubbleManager.ActiveBubbleRecord(
            conversationId = id,
            title = title,
            senderName = title,
            messageText = "Hi",
            avatarUrl = null,
            isGroup = false,
            unreadCount = 1,
            timestampMs = ts,
            postedAtMs = ts,
        )

        // Open 3 distinct bubbles -> zero eviction
        assertNull(ChatBubbleManager.trackActiveBubble(record("c1", "One", 1000L)))
        assertNull(ChatBubbleManager.trackActiveBubble(record("c2", "Two", 2000L)))
        assertNull(ChatBubbleManager.trackActiveBubble(record("c3", "Three", 3000L)))
        assertEquals(listOf("c1", "c2", "c3"), ChatBubbleManager.getActiveBubbleIds())

        // Opening a 4th while c1 is expanded evicts c2 (oldest non-expanded), keeping c1 alive!
        val evictedWithExpanded = ChatBubbleManager.trackActiveBubble(
            record = record("c4", "Four", 4000L),
            expandedConversationIds = setOf("c1"),
        )
        assertEquals("c2", evictedWithExpanded)
        assertEquals(listOf("c1", "c3", "c4"), ChatBubbleManager.getActiveBubbleIds())

        // Re-opening an already-active bubble updates recency without eviction
        assertNull(ChatBubbleManager.trackActiveBubble(record("c1", "One", 5000L)))
        assertEquals(listOf("c3", "c4", "c1"), ChatBubbleManager.getActiveBubbleIds())

        // Per-conversation removal preserves remaining active bubbles
        assertTrue(ChatBubbleManager.removeActiveBubble("c4"))
        assertEquals(listOf("c3", "c1"), ChatBubbleManager.getActiveBubbleIds())

        // Distinct BubbleChatActivity URI round-trip (`cncblog://bubble/<id>`)
        val uriStr = ChatBubbleManager.buildBubbleActivityUriString("group_42-abc")
        assertEquals("cncblog://bubble/group_42-abc", uriStr)
        assertEquals("group_42-abc", ChatBubbleManager.extractConversationIdFromUriString(uriStr))
        assertEquals(
            "dm-99",
            ChatBubbleManager.extractConversationIdFromUriString(
                "https://codeandcafe.com/_mobile/chat?conversationId=dm-99",
            ),
        )
    }

    @Test
    fun bubbleAvatarLoader_enforcesHttpsSsrfSafetyAndRasterMimeValidation() {
        // Valid public HTTPS raster URLs
        assertEquals(
            "https://api.codeandcafe.com/uploads/group-1.webp",
            BubbleAvatarLoader.validateAvatarUrl("https://api.codeandcafe.com/uploads/group-1.webp"),
        )
        assertEquals(
            "https://cdn.example.com/avatar.png?v=2",
            BubbleAvatarLoader.validateAvatarUrl("https://cdn.example.com/avatar.png?v=2"),
        )
        assertEquals(
            "https://api.dicebear.com/7.x/avataaars/png?seed=alice&size=192",
            BubbleAvatarLoader.validateAvatarUrl("https://api.dicebear.com/7.x/avataaars/svg?seed=alice"),
        )
        assertEquals(
            "https://api.dicebear.com/7.x/avataaars/png?seed=bob&size=256",
            BubbleAvatarLoader.validateAvatarUrl("https://api.dicebear.com/7.x/avataaars/svg?seed=bob&size=256"),
        )
        val generatedV7 = NativeFileBridgeHelper.generateUuidV7()
        assertEquals(7, generatedV7.version())
        assertEquals(2, generatedV7.variant())

        // Non-HTTPS, userInfo, SVG, localhost, private/link-local/CGNAT/IPv6 loopback/ULA rejected
        assertNull(BubbleAvatarLoader.validateAvatarUrl("http://api.codeandcafe.com/a.png"))
        assertNull(BubbleAvatarLoader.validateAvatarUrl("file:///etc/passwd"))
        assertNull(BubbleAvatarLoader.validateAvatarUrl("javascript:alert(1)"))
        assertNull(BubbleAvatarLoader.validateAvatarUrl("https://user:pass@cdn.example.com/a.png"))
        assertNull(BubbleAvatarLoader.validateAvatarUrl("https://cdn.example.com/icon.svg"))
        assertNull(BubbleAvatarLoader.validateAvatarUrl("https://cdn.example.com/icon.svgz"))
        assertNull(BubbleAvatarLoader.validateAvatarUrl("https://localhost/avatar.png"))
        assertNull(BubbleAvatarLoader.validateAvatarUrl("https://127.0.0.1/avatar.png"))
        assertNull(BubbleAvatarLoader.validateAvatarUrl("https://10.0.0.5/avatar.png"))
        assertNull(BubbleAvatarLoader.validateAvatarUrl("https://172.16.4.2/avatar.png"))
        assertNull(BubbleAvatarLoader.validateAvatarUrl("https://192.168.1.10/avatar.png"))
        assertNull(BubbleAvatarLoader.validateAvatarUrl("https://169.254.169.254/latest/meta-data"))
        assertNull(BubbleAvatarLoader.validateAvatarUrl("https://100.64.0.1/avatar.png"))
        assertNull(BubbleAvatarLoader.validateAvatarUrl("https://[::1]/avatar.png"))
        assertNull(BubbleAvatarLoader.validateAvatarUrl("https://[fc00::1]/avatar.png"))
        assertNull(BubbleAvatarLoader.validateAvatarUrl("https://[fe80::1]/avatar.png"))
        assertNull(BubbleAvatarLoader.validateAvatarUrl("https://metadata.google.internal/compute"))

        // Raster Content-Type allowlist
        assertTrue(BubbleAvatarLoader.isAllowedRasterContentType("image/jpeg"))
        assertTrue(BubbleAvatarLoader.isAllowedRasterContentType("image/png; charset=utf-8"))
        assertTrue(BubbleAvatarLoader.isAllowedRasterContentType("image/webp"))
        assertTrue(BubbleAvatarLoader.isAllowedRasterContentType("image/gif"))
        assertFalse(BubbleAvatarLoader.isAllowedRasterContentType("image/svg+xml"))
        assertFalse(BubbleAvatarLoader.isAllowedRasterContentType("text/html"))
        assertFalse(BubbleAvatarLoader.isAllowedRasterContentType(null))

        // Sample size computation (power-of-two downsampling keeping decoded dimensions >= reqSize)
        assertEquals(1, BubbleAvatarLoader.computeSampleSize(192, 192, 192))
        assertEquals(2, BubbleAvatarLoader.computeSampleSize(400, 400, 192))
        assertEquals(4, BubbleAvatarLoader.computeSampleSize(800, 800, 192))
        assertEquals(8, BubbleAvatarLoader.computeSampleSize(1600, 1600, 192))

        // Native upload MIME normalization for OEM Android document pickers
        assertEquals("image/jpeg", NativeFileBridgeHelper.resolveUploadMimeType("image/jpg", "avatar.jpg"))
        assertEquals(
            "image/jpeg",
            NativeFileBridgeHelper.resolveUploadMimeType("IMAGE/JPG; charset=binary", "photo.jpeg"),
        )
        assertEquals(
            "image/webp",
            NativeFileBridgeHelper.resolveUploadMimeType("application/octet-stream", "group.webp"),
        )
        assertEquals("image/png", NativeFileBridgeHelper.resolveUploadMimeType(null, "logo.png"))
        assertEquals(
            "application/octet-stream",
            NativeFileBridgeHelper.resolveUploadMimeType("application/octet-stream", "archive.unknown"),
        )
    }

    @Test
    fun sseServiceAndVault_resolveGroupAvatarNicknamesAndSelectedModeFiltering() {
        val groupEventJson = """
            {
              "kind": "message_created",
              "conversation": {
                "id": "grp-9",
                "kind": "group",
                "title": "Design Guild",
                "avatarUrl": "/uploads/groups/grp-9.png",
                "unreadCount": 2,
                "members": [
                  { "id": "u-2", "username": "minh", "fullName": "Minh Nguyen", "nickname": "Minh Lead" }
                ]
              },
              "message": {
                "conversationId": "grp-9",
                "content": "Updated mockups",
                "sender": {
                  "id": "u-2",
                  "username": "minh",
                  "fullName": "Minh Nguyen",
                  "avatarUrl": "https://cdn.example.com/minh.jpg"
                }
              }
            }
        """.trimIndent()
        val parsed = ChatBubbleSseService.parseChatSseEventJson(
            groupEventJson,
            apiBaseUrl = "https://api.codeandcafe.com",
        )
        assertEquals("grp-9", parsed?.conversationId)
        assertEquals("https://api.codeandcafe.com/uploads/groups/grp-9.png", parsed?.avatarUrl)
        assertEquals("Minh Lead", parsed?.senderName)
        assertEquals(true, parsed?.isGroup)

        // Selected mode honors selectedConversationIds when non-empty
        assertTrue(
            ChatBubbleSseService.shouldPostBackgroundBubble(
                kind = "message_created",
                senderId = "u-2",
                myUserId = "u-1",
                isMainAppForeground = false,
                systemBubbleEnabled = true,
                bubblePreference = ChatBubbleManager.BUBBLE_PREF_SELECTED,
                conversationId = "grp-9",
                selectedConversationIds = setOf("grp-9"),
            ),
        )
        assertFalse(
            ChatBubbleSseService.shouldPostBackgroundBubble(
                kind = "message_created",
                senderId = "u-2",
                myUserId = "u-1",
                isMainAppForeground = false,
                systemBubbleEnabled = true,
                bubblePreference = ChatBubbleManager.BUBBLE_PREF_SELECTED,
                conversationId = "grp-other",
                selectedConversationIds = setOf("grp-9"),
            ),
        )

        // SecurePrefsVault preserves selectedConversationIds across systemBubbleEnabled toggles
        val prefsJson = """{"systemBubbleEnabled":true,"selectedConversationIds":["c1","grp-9"]}"""
        assertEquals(
            setOf("c1", "grp-9"),
            SecurePrefsVault.extractSelectedBubbleConversationIds(prefsJson),
        )
        val mergedOff = SecurePrefsVault.mergeSystemBubbleEnabledIntoPrefsJson(prefsJson, false)
        assertEquals(false, SecurePrefsVault.extractSystemBubbleEnabled(mergedOff))
        assertEquals(
            setOf("c1", "grp-9"),
            SecurePrefsVault.extractSelectedBubbleConversationIds(mergedOff),
        )
    }
}
