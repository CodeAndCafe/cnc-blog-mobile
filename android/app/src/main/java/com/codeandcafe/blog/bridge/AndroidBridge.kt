package com.codeandcafe.blog.bridge

import android.net.Uri
import android.webkit.JavascriptInterface
import com.codeandcafe.blog.CallPermissionsStatus
import com.codeandcafe.blog.CallSurfaceState
import com.codeandcafe.blog.ChatBubbleManager
import com.codeandcafe.blog.SecurePrefsVault
import org.json.JSONArray
import org.json.JSONObject

/**
 * JavaScript bridge exposed to the bundled `android-web-shell` as `window.AndroidBridge`.
 * Kept intact by ProGuard rules (`com.codeandcafe.blog.bridge.**`).
 */
class AndroidBridge(
    private val vault: SecurePrefsVault,
    private val apiBaseUrl: String,
    private val getSystemTheme: () -> String,
    private val getSafeAreaTop: () -> Int = { 0 },
    private val getSafeAreaBottom: () -> Int = { 0 },
    private val isBubble: Boolean = false,
    private val getInitialConversationId: () -> String? = { null },
    private val readBubbleStatus: () -> ChatBubbleManager.BubbleStatus = {
        ChatBubbleManager.BubbleStatus(
            bubblesSupported = false,
            notificationsEnabled = false,
            bubblesAllowed = false,
            bubblePreference = ChatBubbleManager.BUBBLE_PREF_NONE,
            globalBubblesEnabled = false,
            permissionGranted = false,
            serviceRunning = false,
        )
    },
    private val readActiveBubbleIds: () -> List<String> = { emptyList() },
    private val onCanGoBackChanged: (Boolean) -> Unit,
    private val onThemeChanged: (String) -> Unit,
    private val onThemePreferenceChanged: (String) -> Unit,
    private val onThemePresetChanged: (String) -> Unit = {},
    private val onOpenRauthySso: (String) -> Unit,
    private val onOpenExternalUrl: (String) -> Boolean,
    private val onShareText: (String, String, String) -> Boolean = { _, _, _ -> false },
    private val onCopyToClipboard: (String) -> Boolean = { false },
    private val onRequestNotificationPermission: () -> Boolean = { false },
    private val onOpenBubbleSettings: () -> Boolean = { false },
    private val onSetSystemBubbleEnabled: (Boolean) -> Boolean = { false },
    private val onShowChatBubble: (String) -> Boolean = { false },
    private val onSyncBubbleMetadata: (String) -> Boolean = { false },
    private val onDismissChatBubble: (String) -> Boolean = { false },
    private val onOpenConversationInMainApp: (String) -> Boolean = { false },
    private val onCloseBubble: () -> Boolean = { false },
    private val onAuthSessionChanged: (Boolean) -> Unit = {},
    private val readCallPermissionsStatus: () -> CallPermissionsStatus = { CallPermissionsStatus() },
    private val onRequestCallPermissions: (Boolean) -> Boolean = { false },
    private val onSetCallAudioMode: (Boolean, Boolean) -> Boolean = { _, _ -> false },
    private val onSetSpeakerphone: (Boolean) -> Boolean = { false },
    private val onSetKeepScreenOn: (Boolean) -> Boolean = { false },
    private val onSetIncomingCallAlert: (Boolean) -> Boolean = { false },
    private val onOpenCallInMainApp: (String) -> Boolean = { false },
    private val readCallPictureInPictureSupported: () -> Boolean = { false },
    private val onEnterCallPictureInPicture: () -> Boolean = { false },
    private val onSetCallSurfaceState: (CallSurfaceState) -> Boolean = { false },
    private val onCheckAppUpdate: () -> Boolean = { false },
    private val onStartAppUpdate: () -> Boolean = { false },
    private val onSnoozeAppUpdate: () -> Boolean = { false },
    private val onPickAndUploadFile: (String) -> Boolean = { false },
    private val onStageMediaPick: (String) -> Boolean = { false },
    private val onUploadStagedMedia: (String) -> Boolean = { false },
    private val onCancelUpload: (String) -> Boolean = { false },
    private val onDiscardStagedMedia: (String) -> Boolean = { false },
    private val onDownloadFile: (String) -> Boolean = { false },
    private val readKeyboardHeightDp: () -> Int = { 0 },
    private val readLiveKeyboardHeightDp: () -> Int = { 0 },
    private val readKeyboardVisible: () -> Boolean = { false },
    private val onSetKeyboardSlotState: (String) -> Boolean = { false },
    private val onHideKeyboard: () -> Boolean = { false },
    private val onHideKeyboardKeepingFocus: () -> Boolean = onHideKeyboard,
    private val hasNativeSplash: Boolean = false,
    private val readNativeSplashVisible: () -> Boolean = { hasNativeSplash },
    private val onWebReady: () -> Unit = {},
) {

    @JavascriptInterface
    fun getInitialPropsJson(): String {
        val themePreference = vault.getThemePreference()
        val systemTheme = if (getSystemTheme() == "light") "light" else "dark"
        val resolvedTheme = when (themePreference) {
            "light" -> "light"
            "dark" -> "dark"
            else -> systemTheme
        }
        val bubbleStatus = readBubbleStatus()

        val json = JSONObject()
        json.put("apiBaseUrl", apiBaseUrl)
        vault.getToken()?.takeIf { it.isNotBlank() }?.let { json.put("token", it) }
        vault.getUserId()?.takeIf { it.isNotBlank() }?.let { json.put("userId", it) }
        vault.getChatBubblePrefs()?.takeIf { it.isNotBlank() }?.let {
            json.put("chatBubblePrefs", it)
        }
        json.put("theme", resolvedTheme)
        json.put("themePreference", themePreference)
        json.put("themePreset", vault.getThemePreset())
        json.put("systemTheme", systemTheme)
        json.put("locale", vault.getLocale())
        json.put("platform", "android")
        json.put("ssoSupported", true)
        json.put("safeAreaTop", getSafeAreaTop().coerceAtLeast(0))
        json.put("safeAreaBottom", getSafeAreaBottom().coerceAtLeast(0))
        json.put("nativeSplash", readNativeSplashVisible())
        json.put("keyboardHeightDp", readKeyboardHeightDp().coerceAtLeast(0))
        json.put("keyboardVisible", readKeyboardVisible())
        json.put("isBubble", isBubble)
        getInitialConversationId()?.trim()?.takeIf { it.isNotEmpty() }?.let {
            json.put("initialConversationId", it)
        }
        json.put("bubblesSupported", bubbleStatus.bubblesSupported)
        json.put("notificationsEnabled", bubbleStatus.notificationsEnabled)
        json.put("bubblesAllowed", bubbleStatus.bubblesAllowed)
        json.put("bubblePreference", bubbleStatus.bubblePreference)
        json.put("globalBubblesEnabled", bubbleStatus.globalBubblesEnabled)
        json.put("permissionGranted", bubbleStatus.permissionGranted)
        json.put("bubblesEnabled", bubbleStatus.bubblesEnabled)
        json.put("systemBubbleEnabled", vault.isSystemBubbleEnabled())
        json.put("serviceRunning", bubbleStatus.serviceRunning)
        json.put("activeBubbleIds", JSONArray(readActiveBubbleIds()))
        return json.toString()
    }

    @JavascriptInterface
    fun getStorage(key: String?): String? {
        val cleanKey = key?.trim().orEmpty()
        if (cleanKey.isEmpty()) return null
        return vault.getValue(cleanKey)
    }

    @JavascriptInterface
    fun setStorage(key: String?, value: String?) {
        val cleanKey = key?.trim().orEmpty()
        if (cleanKey.isEmpty() || value == null) return
        vault.setValue(cleanKey, value)
        when (cleanKey) {
            SecurePrefsVault.KEY_THEME -> {
                onThemePreferenceChanged(SecurePrefsVault.normalizeThemePreference(value))
            }
            SecurePrefsVault.KEY_THEME_PRESET -> {
                onThemePresetChanged(SecurePrefsVault.normalizeThemePreset(value))
            }
            SecurePrefsVault.KEY_TOKEN,
            SecurePrefsVault.KEY_USER_ID,
            -> {
                onAuthSessionChanged(vault.hasAuthSession())
            }
        }
    }

    @JavascriptInterface
    fun removeStorage(key: String?) {
        val cleanKey = key?.trim().orEmpty()
        if (cleanKey.isEmpty()) return
        vault.removeValue(cleanKey)
        if (cleanKey == SecurePrefsVault.KEY_TOKEN || cleanKey == SecurePrefsVault.KEY_USER_ID) {
            onAuthSessionChanged(false)
        }
    }

    @JavascriptInterface
    fun setCanGoBack(canGoBack: Boolean) {
        onCanGoBackChanged(canGoBack)
    }

    @JavascriptInterface
    fun setTheme(theme: String?) {
        val trimmed = theme?.trim().orEmpty()
        if (trimmed == "system") {
            setThemePreference("system")
            return
        }
        val resolved = if (trimmed == "light") "light" else "dark"
        onThemeChanged(resolved)
    }

    @JavascriptInterface
    fun setThemePreference(pref: String?) {
        val normalized = SecurePrefsVault.normalizeThemePreference(pref)
        vault.setThemePreference(normalized)
        onThemePreferenceChanged(normalized)
    }

    @JavascriptInterface
    fun setThemePreset(preset: String?) {
        val normalized = SecurePrefsVault.normalizeThemePreset(preset)
        vault.setThemePreset(normalized)
        onThemePresetChanged(normalized)
    }

    @JavascriptInterface
    fun openRauthySso(url: String?) {
        val trimmed = url?.trim().orEmpty()
        if (trimmed.isEmpty()) return
        onOpenRauthySso(trimmed)
    }

    @JavascriptInterface
    fun openExternalUrl(url: String?): Boolean {
        val trimmed = url?.trim().orEmpty()
        if (trimmed.isEmpty()) return false
        val uri = try {
            Uri.parse(trimmed)
        } catch (_: Throwable) {
            return false
        }
        if (!uri.scheme.equals("https", ignoreCase = true) || uri.host.isNullOrBlank()) {
            return false
        }
        return onOpenExternalUrl(trimmed)
    }

    @JavascriptInterface
    fun shareText(title: String?, text: String?, url: String?): Boolean {
        val cleanTitle = title?.trim().orEmpty().take(300)
        val cleanText = text?.trim().orEmpty().take(2000)
        val cleanUrl = url?.trim().orEmpty().take(2048)

        if (cleanUrl.isNotEmpty()) {
            val uri = try {
                Uri.parse(cleanUrl)
            } catch (_: Throwable) {
                return false
            }
            if (!uri.scheme.equals("https", ignoreCase = true) || uri.host.isNullOrBlank()) {
                return false
            }
        }

        if (cleanTitle.isEmpty() && cleanText.isEmpty() && cleanUrl.isEmpty()) {
            return false
        }

        return onShareText(cleanTitle, cleanText, cleanUrl)
    }

    @JavascriptInterface
    fun copyToClipboard(text: String?): Boolean {
        val cleanText = text?.trim().orEmpty()
        if (cleanText.isEmpty() || cleanText.length > 8192) {
            return false
        }
        return onCopyToClipboard(cleanText)
    }

    @JavascriptInterface
    fun getBubbleStatus(): String {
        return readBubbleStatus().toJsonString()
    }

    @JavascriptInterface
    fun getActiveBubbleIds(): String {
        return JSONArray(readActiveBubbleIds()).toString()
    }

    @JavascriptInterface
    fun syncBubbleMetadata(payloadJson: String?): Boolean {
        val trimmed = payloadJson?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > MAX_BUBBLE_PAYLOAD_LENGTH) {
            return false
        }
        return onSyncBubbleMetadata(trimmed)
    }

    @JavascriptInterface
    fun requestNotificationPermission(): Boolean {
        return onRequestNotificationPermission()
    }

    @JavascriptInterface
    fun openBubbleSettings(): Boolean {
        return onOpenBubbleSettings()
    }

    @JavascriptInterface
    fun setSystemBubbleEnabled(enabled: Boolean): Boolean {
        return onSetSystemBubbleEnabled(enabled)
    }

    @JavascriptInterface
    fun showChatBubble(payloadJson: String?): Boolean {
        val trimmed = payloadJson?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > MAX_BUBBLE_PAYLOAD_LENGTH) {
            return false
        }
        return onShowChatBubble(trimmed)
    }

    @JavascriptInterface
    fun dismissChatBubble(conversationId: String?): Boolean {
        val trimmed = conversationId?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > MAX_CONVERSATION_ID_LENGTH) {
            return false
        }
        return onDismissChatBubble(trimmed)
    }

    @JavascriptInterface
    fun openConversationInMainApp(conversationId: String?): Boolean {
        val trimmed = conversationId?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > MAX_CONVERSATION_ID_LENGTH) {
            return false
        }
        return onOpenConversationInMainApp(trimmed)
    }

    @JavascriptInterface
    fun closeBubble(): Boolean {
        return onCloseBubble()
    }

    @JavascriptInterface
    fun getCallPermissionsStatus(): String {
        return readCallPermissionsStatus().toJsonString()
    }

    @JavascriptInterface
    fun requestCallPermissions(requireCamera: Boolean): Boolean {
        return onRequestCallPermissions(requireCamera)
    }

    @JavascriptInterface
    fun setCallAudioMode(active: Boolean, speakerOn: Boolean): Boolean {
        return onSetCallAudioMode(active, speakerOn)
    }

    @JavascriptInterface
    fun setSpeakerphone(enabled: Boolean): Boolean {
        return onSetSpeakerphone(enabled)
    }

    @JavascriptInterface
    fun setKeepScreenOn(enabled: Boolean): Boolean {
        return onSetKeepScreenOn(enabled)
    }

    @JavascriptInterface
    fun setIncomingCallAlert(active: Boolean): Boolean {
        return onSetIncomingCallAlert(active)
    }

    /** True when calls can keep playing in a small floating window outside the app. */
    @JavascriptInterface
    fun isCallPictureInPictureSupported(): Boolean {
        return readCallPictureInPictureSupported()
    }

    @JavascriptInterface
    fun enterCallPictureInPicture(): Boolean {
        return onEnterCallPictureInPicture()
    }

    /** Keeps the floating window shape and its mute button in step with the call screen. */
    @JavascriptInterface
    fun setCallSurfaceState(
        isVideo: Boolean,
        micEnabled: Boolean,
        videoWidth: Int,
        videoHeight: Int,
    ): Boolean {
        return onSetCallSurfaceState(
            CallSurfaceState(
                isVideo = isVideo,
                micEnabled = micEnabled,
                videoWidth = videoWidth.coerceIn(0, MAX_VIDEO_DIMENSION),
                videoHeight = videoHeight.coerceIn(0, MAX_VIDEO_DIMENSION),
            ),
        )
    }

    @JavascriptInterface
    fun checkAppUpdate(): Boolean {
        return onCheckAppUpdate()
    }

    @JavascriptInterface
    fun startAppUpdate(): Boolean {
        return onStartAppUpdate()
    }

    @JavascriptInterface
    fun snoozeAppUpdate(): Boolean {
        return onSnoozeAppUpdate()
    }

    @JavascriptInterface
    fun openCallInMainApp(payloadJson: String?): Boolean {
        val trimmed = payloadJson?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > MAX_CALL_PAYLOAD_LENGTH) {
            return false
        }
        return onOpenCallInMainApp(trimmed)
    }

    @JavascriptInterface
    fun pickAndUploadFile(requestJson: String?): Boolean {
        val trimmed = requestJson?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > MAX_FILE_PAYLOAD_LENGTH) {
            return false
        }
        return onPickAndUploadFile(trimmed)
    }

    @JavascriptInterface
    fun stageMediaPick(requestJson: String?): Boolean {
        val trimmed = requestJson?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > MAX_FILE_PAYLOAD_LENGTH) {
            return false
        }
        return onStageMediaPick(trimmed)
    }

    @JavascriptInterface
    fun uploadStagedMedia(requestJson: String?): Boolean {
        val trimmed = requestJson?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > MAX_FILE_PAYLOAD_LENGTH) {
            return false
        }
        return onUploadStagedMedia(trimmed)
    }

    @JavascriptInterface
    fun cancelUpload(requestJson: String?): Boolean {
        val trimmed = requestJson?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > MAX_CONVERSATION_ID_LENGTH) {
            return false
        }
        return onCancelUpload(trimmed)
    }

    @JavascriptInterface
    fun discardStagedMedia(requestJson: String?): Boolean {
        val trimmed = requestJson?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > MAX_FILE_PAYLOAD_LENGTH) {
            return false
        }
        return onDiscardStagedMedia(trimmed)
    }

    @JavascriptInterface
    fun downloadFile(requestJson: String?): Boolean {
        val trimmed = requestJson?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > MAX_FILE_PAYLOAD_LENGTH) {
            return false
        }
        return onDownloadFile(trimmed)
    }

    @JavascriptInterface
    fun getKeyboardHeightDp(): Int {
        return readKeyboardHeightDp().coerceAtLeast(0)
    }

    @JavascriptInterface
    fun getLiveKeyboardHeightDp(): Int {
        return readLiveKeyboardHeightDp().coerceAtLeast(0)
    }

    @JavascriptInterface
    fun setKeyboardSlotState(payloadJson: String?): Boolean {
        val trimmed = payloadJson?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > MAX_CONVERSATION_ID_LENGTH) {
            return false
        }
        return onSetKeyboardSlotState(trimmed)
    }

    @JavascriptInterface
    fun hideKeyboard(): Boolean {
        return onHideKeyboard()
    }

    @JavascriptInterface
    fun hideKeyboardKeepingFocus(): Boolean {
        return onHideKeyboardKeepingFocus()
    }

    @JavascriptInterface
    fun isKeyboardVisible(): Boolean {
        return readKeyboardVisible()
    }

    @JavascriptInterface
    fun getSafeAreaInsetsJson(): String {
        val json = JSONObject()
        json.put("safeAreaTop", getSafeAreaTop().coerceAtLeast(0))
        json.put("safeAreaBottom", getSafeAreaBottom().coerceAtLeast(0))
        return json.toString()
    }

    @JavascriptInterface
    fun isNativeSplashVisible(): Boolean {
        return readNativeSplashVisible()
    }

    @JavascriptInterface
    fun notifyWebReady() {
        onWebReady()
    }

    companion object {
        private const val MAX_BUBBLE_PAYLOAD_LENGTH = 16_384
        private const val MAX_VIDEO_DIMENSION = 8_192
        private const val MAX_CALL_PAYLOAD_LENGTH = 16_384
        private const val MAX_FILE_PAYLOAD_LENGTH = 32_768
        private const val MAX_CONVERSATION_ID_LENGTH = 256
    }
}
