package com.codeandcafe.blog

import android.content.pm.ServiceInfo
import android.os.Build
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotificationAndCallOutsideAppTest {

    private fun record(id: String) = ChatBubbleManager.ActiveBubbleRecord(
        conversationId = id,
        title = "Title $id",
        senderName = "Sender",
        messageText = "Hello",
        avatarUrl = null,
        isGroup = false,
        unreadCount = 1,
        timestampMs = 1L,
        postedAtMs = 1L,
    )

    @Test
    fun plainNotifications_areNotLimitedLikeBubblesAndNeverEvictThem() {
        ChatBubbleStateStore.clearPlainNotifications()
        ChatBubbleStateStore.clearActiveBubbles()
        try {
            ChatBubbleStateStore.trackActiveBubble(record("bubble-1"))
            for (index in 1..10) {
                ChatBubbleStateStore.trackPlainNotification(record("plain-$index"))
            }
            assertEquals(listOf("bubble-1"), ChatBubbleStateStore.getActiveBubbleIds())
            assertEquals("plain-1", ChatBubbleStateStore.getPlainNotification("plain-1")?.conversationId)
            assertTrue(ChatBubbleStateStore.removePlainNotification("plain-1"))
            assertNull(ChatBubbleStateStore.getPlainNotification("plain-1"))
            assertEquals(9, ChatBubbleStateStore.clearPlainNotifications().size)
        } finally {
            ChatBubbleStateStore.clearPlainNotifications()
            ChatBubbleStateStore.clearActiveBubbles()
        }
    }

    @Test
    fun notificationPermission_isAskedOnceAndNeverDuringACall() {
        fun shouldAsk(
            hasSession: Boolean = true,
            alreadyAsked: Boolean = false,
            hasPermission: Boolean = false,
            isResumed: Boolean = true,
            isCallBusy: Boolean = false,
        ) = MainActivity.shouldAskNotificationPermission(
            hasSession = hasSession,
            alreadyAsked = alreadyAsked,
            hasPermission = hasPermission,
            isResumed = isResumed,
            isCallBusy = isCallBusy,
        )
        assertTrue(shouldAsk())
        assertFalse(shouldAsk(hasSession = false))
        assertFalse(shouldAsk(alreadyAsked = true))
        assertFalse(shouldAsk(hasPermission = true))
        assertFalse(shouldAsk(isResumed = false))
        assertFalse(shouldAsk(isCallBusy = true))
    }

    @Test
    fun activeCallService_usesMicrophoneTypeOnlyWhereItExistsAndIsAllowed() {
        assertEquals(
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE,
            ActiveCallService.resolveForegroundType(Build.VERSION_CODES.VANILLA_ICE_CREAM, true),
        )
        assertEquals(
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE,
            ActiveCallService.resolveForegroundType(Build.VERSION_CODES.R, true),
        )
        assertEquals(0, ActiveCallService.resolveForegroundType(Build.VERSION_CODES.Q, true))
        assertEquals(0, ActiveCallService.resolveForegroundType(Build.VERSION_CODES.R, false))
    }

    @Test
    fun floatingCallWindow_followsTheVideoShapeWithinAndroidLimits() {
        fun ratio(width: Int, height: Int) =
            CallPictureInPictureController.resolveAspectRatio(width, height)
        // Voice calls and unknown video sizes use a compact square
        assertEquals(1 to 1, ratio(0, 0))
        assertEquals(1 to 1, ratio(720, 0))
        // Normal camera shapes are kept as they are
        assertEquals(9 to 16, ratio(720, 1280))
        assertEquals(600 to 800, ratio(600, 800))
        assertEquals(640 to 480, ratio(640, 480))
        // Extreme shapes would make Android reject the window
        assertEquals(9 to 16, ratio(400, 1200))
        assertEquals(16 to 9, ratio(3000, 900))
    }

    @Test
    fun nativeTexts_followTheLanguageChosenInTheApp() {
        assertEquals("Hang up", NativeTexts.forLocale("en").hangUp)
        assertEquals("通話を終了", NativeTexts.forLocale("ja").hangUp)
        assertEquals("Kết thúc cuộc gọi", NativeTexts.forLocale("vi").hangUp)
        assertEquals("Kết thúc cuộc gọi", NativeTexts.forLocale(null).hangUp)
    }
}
