package com.codeandcafe.blog

import android.Manifest
import android.media.AudioDeviceInfo
import android.media.AudioManager
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CallNativeHelpersTest {

    @Test
    fun trustedCallOrigin_allowsOnlyHttpsCodeAndCafeOutsideBubble() {
        assertTrue(
            MobileWebViewHost.isTrustedCallOrigin(
                scheme = "https",
                host = "codeandcafe.com",
                isBubble = false,
            ),
        )
        assertTrue(
            MobileWebViewHost.isTrustedCallOrigin(
                scheme = "HTTPS",
                host = "CodeAndCafe.com",
                isBubble = false,
            ),
        )

        // Bubble mode is strictly denied even for the trusted origin.
        assertFalse(
            MobileWebViewHost.isTrustedCallOrigin(
                scheme = "https",
                host = "codeandcafe.com",
                isBubble = true,
            ),
        )

        // Non-HTTPS, subdomains, lookalikes, and appassets are strictly denied.
        assertFalse(
            MobileWebViewHost.isTrustedCallOrigin(
                scheme = "http",
                host = "codeandcafe.com",
                isBubble = false,
            ),
        )
        assertFalse(
            MobileWebViewHost.isTrustedCallOrigin(
                scheme = "https",
                host = "appassets.androidplatform.net",
                isBubble = false,
            ),
        )
        assertFalse(
            MobileWebViewHost.isTrustedCallOrigin(
                scheme = "https",
                host = "sub.codeandcafe.com",
                isBubble = false,
            ),
        )
        assertFalse(
            MobileWebViewHost.isTrustedCallOrigin(
                scheme = "https",
                host = "codeandcafe.com.evil.example",
                isBubble = false,
            ),
        )
        assertFalse(
            MobileWebViewHost.isTrustedCallOrigin(
                scheme = null,
                host = "codeandcafe.com",
                isBubble = false,
            ),
        )
        assertFalse(
            MobileWebViewHost.isTrustedCallOrigin(
                scheme = "https",
                host = null,
                isBubble = false,
            ),
        )
        assertFalse(
            MobileWebViewHost.isTrustedCallOrigin(
                origin = null,
                isBubble = false,
            ),
        )
    }

    @Test
    fun filterGrantableWebRtcResources_matchesRuntimePermissionsAndStripsUnknowns() {
        val audio = MobileWebViewHost.WEBRTC_RESOURCE_AUDIO_CAPTURE
        val video = MobileWebViewHost.WEBRTC_RESOURCE_VIDEO_CAPTURE
        val drm = "android.webkit.resource.PROTECTED_MEDIA_ID"

        assertEquals(
            listOf(audio, video),
            MobileWebViewHost.filterGrantableWebRtcResources(
                requestedResources = arrayOf(audio, video, drm, audio),
                hasMicrophonePermission = true,
                hasCameraPermission = true,
            ),
        )
        assertEquals(
            listOf(audio),
            MobileWebViewHost.filterGrantableWebRtcResources(
                requestedResources = arrayOf(audio, video, drm),
                hasMicrophonePermission = true,
                hasCameraPermission = false,
            ),
        )
        assertEquals(
            listOf(video),
            MobileWebViewHost.filterGrantableWebRtcResources(
                requestedResources = arrayOf(audio, video),
                hasMicrophonePermission = false,
                hasCameraPermission = true,
            ),
        )
        assertTrue(
            MobileWebViewHost.filterGrantableWebRtcResources(
                requestedResources = arrayOf(audio, video),
                hasMicrophonePermission = false,
                hasCameraPermission = false,
            ).isEmpty(),
        )
        assertTrue(
            MobileWebViewHost.filterGrantableWebRtcResources(
                requestedResources = arrayOf(drm),
                hasMicrophonePermission = true,
                hasCameraPermission = true,
            ).isEmpty(),
        )
        assertTrue(
            MobileWebViewHost.filterGrantableWebRtcResources(
                requestedResources = null,
                hasMicrophonePermission = true,
                hasCameraPermission = true,
            ).isEmpty(),
        )
    }

    @Test
    fun callPermissionsStatus_serializesExactContractJson() {
        assertEquals(
            "{\"camera\":false,\"microphone\":false,\"bluetoothConnect\":false}",
            CallPermissionsStatus().toJsonString(),
        )
        assertEquals(
            "{\"camera\":true,\"microphone\":true,\"bluetoothConnect\":true}",
            CallPermissionsStatus(camera = true, microphone = true, bluetoothConnect = true).toJsonString(),
        )
        assertEquals(
            "{\"camera\":false,\"microphone\":true,\"bluetoothConnect\":false}",
            CallPermissionsStatus(camera = false, microphone = true, bluetoothConnect = false).toJsonString(),
        )
    }

    @Test
    fun buildMissingCallPermissions_handlesApiLevelsAndCameraFlag() {
        // API 30: no BLUETOOTH_CONNECT runtime permission
        assertEquals(
            listOf(Manifest.permission.RECORD_AUDIO),
            MainActivity.buildMissingCallPermissions(
                sdkInt = 30,
                requireCamera = false,
                hasMicrophone = false,
                hasCamera = false,
                hasBluetoothConnect = false,
            ),
        )
        assertEquals(
            listOf(Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA),
            MainActivity.buildMissingCallPermissions(
                sdkInt = 30,
                requireCamera = true,
                hasMicrophone = false,
                hasCamera = false,
                hasBluetoothConnect = false,
            ),
        )

        // API 31+: includes BLUETOOTH_CONNECT when missing
        assertEquals(
            listOf(
                Manifest.permission.RECORD_AUDIO,
                Manifest.permission.CAMERA,
                Manifest.permission.BLUETOOTH_CONNECT,
            ),
            MainActivity.buildMissingCallPermissions(
                sdkInt = 31,
                requireCamera = true,
                hasMicrophone = false,
                hasCamera = false,
                hasBluetoothConnect = false,
            ),
        )
        assertEquals(
            listOf(Manifest.permission.BLUETOOTH_CONNECT),
            MainActivity.buildMissingCallPermissions(
                sdkInt = 35,
                requireCamera = true,
                hasMicrophone = true,
                hasCamera = true,
                hasBluetoothConnect = false,
            ),
        )
        assertTrue(
            MainActivity.buildMissingCallPermissions(
                sdkInt = 35,
                requireCamera = false,
                hasMicrophone = true,
                hasCamera = false,
                hasBluetoothConnect = true,
            ).isEmpty(),
        )
    }

    @Test
    fun callAudioManager_selectsSpeakerOrBestNonSpeakerCommunicationDevice() {
        val allTypes = listOf(
            AudioDeviceInfo.TYPE_BUILTIN_EARPIECE,
            AudioDeviceInfo.TYPE_BUILTIN_SPEAKER,
            AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
        )
        assertEquals(
            AudioDeviceInfo.TYPE_BUILTIN_SPEAKER,
            CallAudioManager.selectPreferredCommunicationDeviceType(allTypes, speakerOn = true),
        )
        assertEquals(
            AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
            CallAudioManager.selectPreferredCommunicationDeviceType(allTypes, speakerOn = false),
        )
        assertEquals(
            AudioDeviceInfo.TYPE_BUILTIN_EARPIECE,
            CallAudioManager.selectPreferredCommunicationDeviceType(
                listOf(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER, AudioDeviceInfo.TYPE_BUILTIN_EARPIECE),
                speakerOn = false,
            ),
        )
        assertNull(
            CallAudioManager.selectPreferredCommunicationDeviceType(
                listOf(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER),
                speakerOn = false,
            ),
        )
        assertNull(
            CallAudioManager.selectPreferredCommunicationDeviceType(emptyList(), speakerOn = true),
        )
    }

    @Test
    fun callNotificationHelpers_buildEscapedActionJsonAndDisjointIds() {
        val joinJson = CallNotificationManager.buildCallActionJson(
            conversationId = "conv-1",
            callId = "call-42",
            callType = "video",
            action = "join",
        )
        assertEquals(
            "{\"conversationId\":\"conv-1\",\"callId\":\"call-42\",\"callType\":\"video\",\"action\":\"join\"}",
            joinJson,
        )

        val fallbackJson = CallNotificationManager.buildCallActionJson(
            conversationId = "conv\"1\\a",
            callId = null,
            callType = "unknown",
            action = "invalid",
        )
        assertEquals(
            "{\"conversationId\":\"conv\\\"1\\\\a\",\"callType\":\"audio\",\"action\":\"incoming\"}",
            fallbackJson,
        )

        val notifId = CallNotificationManager.notificationIdForCall("call-alpha")
        val bodyCode = CallNotificationManager.bodyRequestCodeForCall("call-alpha")
        val answerCode = CallNotificationManager.answerRequestCodeForCall("call-alpha")
        val declineCode = CallNotificationManager.declineRequestCodeForCall("call-alpha")

        assertEquals(notifId, CallNotificationManager.notificationIdForCall("  call-alpha  "))
        assertTrue(notifId in 80_000 until 96_384)
        assertTrue(bodyCode in 100_000 until 116_384)
        assertTrue(answerCode in 120_000 until 136_384)
        assertTrue(declineCode in 140_000 until 156_384)
        assertNotEquals(notifId, bodyCode)
        assertNotEquals(bodyCode, answerCode)
        assertNotEquals(answerCode, declineCode)
        assertNotEquals(CallNotificationManager.ACTIVE_CALL_NOTIFICATION_ID, notifId)
    }

    @Test
    fun backgroundSseService_runsWheneverAuthenticatedRegardlessOfBubbleSupport() {
        assertTrue(ChatBubbleSseService.shouldRunBackgroundSseService(hasAuthSession = true))
        assertFalse(ChatBubbleSseService.shouldRunBackgroundSseService(hasAuthSession = false))
    }

    @Test
    fun callNotificationActionReceiver_buildsEncodedDeclineUrl() {
        assertEquals(
            "https://api.codeandcafe.com/api/chat/calls/call-42/decline",
            CallNotificationActionReceiver.buildDeclineCallUrl(
                "https://api.codeandcafe.com/",
                " call-42 ",
            ),
        )
        assertEquals(
            "https://api.codeandcafe.com/api/chat/calls/call%2F42/decline",
            CallNotificationActionReceiver.buildDeclineCallUrl(
                "https://api.codeandcafe.com",
                "call/42",
            ),
        )
    }

    @Test
    fun callAudioManager_resolvesIncomingAlertBehaviorByRingerMode() {
        val normal = CallAudioManager.resolveIncomingAlertBehavior(AudioManager.RINGER_MODE_NORMAL)
        assertTrue(normal.playRingtone)
        assertTrue(normal.vibrate)

        val vibrate = CallAudioManager.resolveIncomingAlertBehavior(AudioManager.RINGER_MODE_VIBRATE)
        assertFalse(vibrate.playRingtone)
        assertTrue(vibrate.vibrate)

        val silent = CallAudioManager.resolveIncomingAlertBehavior(AudioManager.RINGER_MODE_SILENT)
        assertFalse(silent.playRingtone)
        assertFalse(silent.vibrate)
    }

    @Test
    fun mainActivity_neverPausesWebViewDuringActiveCallOrPermissionDialog() {
        assertTrue(
            MainActivity.shouldPauseWebView(
                isCallSessionActive = false,
                isRequestingCallPermissions = false,
            ),
        )
        assertFalse(
            MainActivity.shouldPauseWebView(
                isCallSessionActive = true,
                isRequestingCallPermissions = false,
            ),
        )
        assertFalse(
            MainActivity.shouldPauseWebView(
                isCallSessionActive = false,
                isRequestingCallPermissions = true,
            ),
        )
        assertFalse(
            MainActivity.shouldPauseWebView(
                isCallSessionActive = true,
                isRequestingCallPermissions = true,
            ),
        )
    }

    @Test
    fun parseCallSseEventJson_parsesCallStartedAndCallEndedPayloads() {
        val startedJson = """
            {
              "kind": "call_started",
              "conversationId": "conv-100",
              "totalUnread": 2,
              "call": {
                "id": "call-900",
                "conversationId": "conv-100",
                "conversationKind": "group",
                "conversationTitle": "Coffee Devs",
                "roomName": "cnc-call-call-900",
                "callType": "video",
                "status": "ringing",
                "initiator": {
                  "id": "user-2",
                  "username": "minhdev",
                  "fullName": "Nguy\u1ec5n Minh",
                  "avatarUrl": "https://api.codeandcafe.com/images/a.png"
                },
                "participants": [
                  { "userId": "user-2", "state": "joined" }
                ],
                "activeParticipantCount": 1
              }
            }
        """.trimIndent()

        val parsedStart = ChatBubbleSseService.parseCallSseEventJson(startedJson)
        assertNotNull(parsedStart)
        assertEquals("call_started", parsedStart!!.kind)
        assertEquals("call-900", parsedStart.callId)
        assertEquals("conv-100", parsedStart.conversationId)
        assertEquals("video", parsedStart.callType)
        assertEquals("ringing", parsedStart.status)
        assertEquals("group", parsedStart.conversationKind)
        assertEquals("Coffee Devs", parsedStart.conversationTitle)
        assertEquals("user-2", parsedStart.initiatorId)
        assertEquals("Nguyễn Minh", parsedStart.initiatorName)

        // Fallback to username when fullName is empty, and default audio callType.
        val directStartedJson = """
            {
              "kind": "call_started",
              "conversationId": "conv-200",
              "call": {
                "id": "call-901",
                "conversationId": "conv-200",
                "conversationKind": "direct",
                "callType": "audio",
                "status": "ringing",
                "initiator": {
                  "id": "user-3",
                  "username": "alice",
                  "fullName": ""
                }
              }
            }
        """.trimIndent()
        val parsedDirect = ChatBubbleSseService.parseCallSseEventJson(directStartedJson)
        assertNotNull(parsedDirect)
        assertEquals("audio", parsedDirect!!.callType)
        assertEquals("alice", parsedDirect.initiatorName)
        assertEquals("direct", parsedDirect.conversationKind)

        // call_ended parses callId cleanly even with minimal payload.
        val endedJson = """
            {
              "kind": "call_ended",
              "conversationId": "conv-100",
              "call": {
                "id": "call-900",
                "conversationId": "conv-100",
                "status": "ended",
                "endReason": "completed"
              }
            }
        """.trimIndent()
        val parsedEnd = ChatBubbleSseService.parseCallSseEventJson(endedJson)
        assertNotNull(parsedEnd)
        assertEquals("call_ended", parsedEnd!!.kind)
        assertEquals("call-900", parsedEnd.callId)
        assertEquals("ended", parsedEnd.status)

        // Non-call SSE events and malformed/blank payloads return null.
        assertNull(ChatBubbleSseService.parseCallSseEventJson("{\"kind\":\"message_created\",\"conversationId\":\"c1\"}"))
        assertNull(ChatBubbleSseService.parseCallSseEventJson("{\"kind\":\"call_started\",\"conversationId\":\"c1\"}"))
        assertNull(ChatBubbleSseService.parseCallSseEventJson(""))
        assertNull(ChatBubbleSseService.parseCallSseEventJson("{broken"))
    }

    @Test
    fun shouldShowIncomingCallNotification_enforcesForegroundAndInitiatorGuards() {
        assertTrue(
            ChatBubbleSseService.shouldShowIncomingCallNotification(
                kind = "call_started",
                initiatorId = "user-2",
                myUserId = "user-1",
                isMainAppForeground = false,
                callId = "call-1",
                conversationId = "conv-1",
            ),
        )
        // Must NOT notify while main app is foreground
        assertFalse(
            ChatBubbleSseService.shouldShowIncomingCallNotification(
                kind = "call_started",
                initiatorId = "user-2",
                myUserId = "user-1",
                isMainAppForeground = true,
                callId = "call-1",
                conversationId = "conv-1",
            ),
        )
        // Must NOT notify for own outgoing call
        assertFalse(
            ChatBubbleSseService.shouldShowIncomingCallNotification(
                kind = "call_started",
                initiatorId = "user-1",
                myUserId = "user-1",
                isMainAppForeground = false,
                callId = "call-1",
                conversationId = "conv-1",
            ),
        )
        // Must NOT notify for call_ended or call_updated
        assertFalse(
            ChatBubbleSseService.shouldShowIncomingCallNotification(
                kind = "call_ended",
                initiatorId = "user-2",
                myUserId = "user-1",
                isMainAppForeground = false,
                callId = "call-1",
                conversationId = "conv-1",
            ),
        )
        // Must NOT notify if callId or conversationId is blank
        assertFalse(
            ChatBubbleSseService.shouldShowIncomingCallNotification(
                kind = "call_started",
                initiatorId = "user-2",
                myUserId = "user-1",
                isMainAppForeground = false,
                callId = "",
                conversationId = "conv-1",
            ),
        )
    }
}
