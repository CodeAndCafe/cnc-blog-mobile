package com.codeandcafe.blog

import android.os.Looper
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONObject

/**
 * Queues and evaluates native-to-JS bridge events on the active WebView inside
 * [MobileWebViewHost], buffering events raised before `onPageFinished`.
 */
internal class WebViewEventDispatcher(
    private val activity: AppCompatActivity,
    private val isBubble: Boolean,
    private val getWebView: () -> WebView?,
    private val getIsForeground: () -> Boolean,
) {
    @Volatile
    var pageFinished: Boolean = false
        private set

    @Volatile
    private var lastDispatchedKeyboardHeightDp: Int = -1

    @Volatile
    private var lastDispatchedKeyboardLiveHeightDp: Int = -1

    @Volatile
    private var lastDispatchedKeyboardVisible: Boolean? = null

    @Volatile
    private var lastDispatchedKeyboardMeasured: Boolean? = null

    @Volatile
    private var lastDispatchedKeyboardAnimating: Boolean? = null

    @Volatile
    private var lastDispatchedKeyboardProgress: Float = -1f

    @Volatile
    private var lastDispatchedSafeAreaTopDp: Int = -1

    @Volatile
    private var lastDispatchedSafeAreaBottomDp: Int = -1

    @Volatile
    private var lastDispatchedImeBottomDp: Int = -1

    @Volatile
    private var lastDispatchedImeLiveHeightDp: Int = -1

    @Volatile
    private var lastDispatchedImeVisible: Boolean? = null

    @Volatile
    private var lastDispatchedImeAnimating: Boolean? = null

    @Volatile
    private var pendingConversationId: String? = null

    @Volatile
    private var pendingCloseChatThread: Boolean = false

    @Volatile
    private var pendingCloseChatThreadConversationId: String? = null

    @Volatile
    private var pendingBubbleStatusJson: String? = null

    @Volatile
    private var pendingActiveBubblesJson: String? = null

    @Volatile
    private var pendingCallActionJson: String? = null

    @Volatile
    private var pendingCallPermissionsResultJson: String? = null

    @Volatile
    private var pendingForegroundState: Boolean? = null

    @Volatile
    private var pendingAppUpdateJson: String? = null

    private val pendingFileUploadResultsLock = Any()
    private val pendingFileUploadResultsJson = mutableListOf<String>()
    private val pendingStagedMediaResultsJson = mutableListOf<String>()

    fun onWebViewReset() {
        pageFinished = false
        resetKeyboardDispatchCache()
    }

    fun resetKeyboardDispatchCache() {
        lastDispatchedKeyboardHeightDp = -1
        lastDispatchedKeyboardLiveHeightDp = -1
        lastDispatchedKeyboardVisible = null
        lastDispatchedKeyboardMeasured = null
        lastDispatchedKeyboardAnimating = null
        lastDispatchedKeyboardProgress = -1f
        lastDispatchedSafeAreaTopDp = -1
        lastDispatchedSafeAreaBottomDp = -1
        lastDispatchedImeBottomDp = -1
        lastDispatchedImeLiveHeightDp = -1
        lastDispatchedImeVisible = null
        lastDispatchedImeAnimating = null
    }

    fun onPageFinished(
        pushKeyboardMetrics: () -> Unit,
        restoreBubbleIme: () -> Unit,
        onPageFinishedExtra: (() -> Unit)?,
    ) {
        pageFinished = true
        pushKeyboardMetrics()
        restoreBubbleIme()
        onPageFinishedExtra?.invoke()
        pendingConversationId?.let { convId ->
            pendingConversationId = null
            pendingCloseChatThread = false
            pendingCloseChatThreadConversationId = null
            evaluateOpenConversation(convId)
        }
        if (pendingCloseChatThread) {
            val targetConvId = pendingCloseChatThreadConversationId
            pendingCloseChatThread = false
            pendingCloseChatThreadConversationId = null
            evaluateCloseChatThread(targetConvId)
        }
        pendingBubbleStatusJson?.let { statusJson ->
            pendingBubbleStatusJson = null
            evaluateBubbleStatusChanged(statusJson)
        }
        pendingActiveBubblesJson?.let { idsJson ->
            pendingActiveBubblesJson = null
            evaluateActiveBubblesChanged(idsJson)
        }
        pendingCallPermissionsResultJson?.let { permsJson ->
            pendingCallPermissionsResultJson = null
            evaluateCallPermissionsResult(permsJson)
        }
        pendingCallActionJson?.let { actionJson ->
            pendingCallActionJson = null
            evaluateCallAction(actionJson)
        }
        pendingAppUpdateJson?.let { updateJson ->
            pendingAppUpdateJson = null
            evaluateAppUpdate(updateJson)
        }
        val queuedForeground = pendingForegroundState
        pendingForegroundState = null
        evaluateAppForegroundChanged(queuedForeground ?: getIsForeground())
        val queuedUploads = synchronized(pendingFileUploadResultsLock) {
            if (pendingFileUploadResultsJson.isEmpty()) {
                emptyList()
            } else {
                val copy = ArrayList(pendingFileUploadResultsJson)
                pendingFileUploadResultsJson.clear()
                copy
            }
        }
        for (uploadJson in queuedUploads) {
            evaluateFileUploadResult(uploadJson)
        }
        val queuedStaged = synchronized(pendingFileUploadResultsLock) {
            if (pendingStagedMediaResultsJson.isEmpty()) {
                emptyList()
            } else {
                val copy = ArrayList(pendingStagedMediaResultsJson)
                pendingStagedMediaResultsJson.clear()
                copy
            }
        }
        for (stagedJson in queuedStaged) {
            evaluateStagedMediaResult(stagedJson)
        }
    }

    fun dispatchAndroidBack(): Boolean {
        val current = getWebView() ?: return false
        current.evaluateJavascript("window.__cncAndroidBack && window.__cncAndroidBack()", null)
        return true
    }

    fun dispatchAppResumed() {
        activity.runOnUiThread {
            if (!pageFinished || getWebView() == null) return@runOnUiThread
            getWebView()?.evaluateJavascript(
                "window.__cncAppResumed && window.__cncAppResumed()",
                null,
            )
        }
    }

    fun dispatchAppForegroundChanged(isForeground: Boolean) {
        activity.runOnUiThread {
            if (!pageFinished || getWebView() == null) {
                pendingForegroundState = isForeground
                return@runOnUiThread
            }
            pendingForegroundState = null
            evaluateAppForegroundChanged(isForeground)
        }
    }

    fun dispatchSystemThemeChanged(systemTheme: String) {
        val quotedTheme = JSONObject.quote(systemTheme)
        getWebView()?.evaluateJavascript(
            "window.__cncSystemThemeChanged && window.__cncSystemThemeChanged($quotedTheme)",
            null,
        )
    }

    fun dispatchSsoSession(token: String, userId: String) {
        val quotedToken = JSONObject.quote(token)
        val quotedUserId = JSONObject.quote(userId)
        activity.runOnUiThread {
            getWebView()?.evaluateJavascript(
                "window.__cncSsoSession && window.__cncSsoSession($quotedToken, $quotedUserId)",
                null,
            )
        }
    }

    fun dispatchOpenConversation(conversationId: String) {
        val cleanId = conversationId.trim()
        if (cleanId.isEmpty()) return
        activity.runOnUiThread {
            pendingCloseChatThread = false
            if (!pageFinished || getWebView() == null) {
                pendingConversationId = cleanId
            } else {
                evaluateOpenConversation(cleanId)
            }
        }
    }

    fun dispatchCloseChatThread(conversationId: String? = null) {
        if (isBubble) return
        activity.runOnUiThread {
            val cleanId = conversationId?.trim()?.takeIf { it.isNotEmpty() }
            if (cleanId != null && pendingConversationId == cleanId) {
                pendingConversationId = null
            }
            if (!pageFinished || getWebView() == null) {
                pendingCloseChatThread = true
                pendingCloseChatThreadConversationId = cleanId
            } else {
                evaluateCloseChatThread(cleanId)
            }
        }
    }

    fun dispatchBubbleStatusChanged(statusJson: String) {
        if (statusJson.isBlank()) return
        activity.runOnUiThread {
            if (!pageFinished || getWebView() == null) {
                pendingBubbleStatusJson = statusJson
            } else {
                evaluateBubbleStatusChanged(statusJson)
            }
        }
    }

    fun dispatchActiveBubblesChanged(idsJson: String) {
        if (isBubble || idsJson.isBlank()) return
        activity.runOnUiThread {
            if (!pageFinished || getWebView() == null) {
                pendingActiveBubblesJson = idsJson
            } else {
                evaluateActiveBubblesChanged(idsJson)
            }
        }
    }

    fun dispatchCallAction(payloadJson: String) {
        val cleanJson = payloadJson.trim()
        if (cleanJson.isEmpty()) return
        activity.runOnUiThread {
            if (!pageFinished || getWebView() == null) {
                pendingCallActionJson = cleanJson
            } else {
                evaluateCallAction(cleanJson)
            }
        }
    }

    /** Must run on the main thread. Returns false when no page is loaded to handle the action. */
    fun dispatchCallControl(control: String): Boolean {
        val current = getWebView()
        if (!pageFinished || current == null) return false
        val quotedControl = JSONObject.quote(control)
        current.evaluateJavascript(
            "window.__cncCallControl && window.__cncCallControl($quotedControl)",
            null,
        )
        return true
    }

    /** Must run on the main thread. */
    fun dispatchPictureInPicture(active: Boolean) {
        getWebView()?.evaluateJavascript(
            "window.__cncPictureInPicture && window.__cncPictureInPicture($active)",
            null,
        )
    }

    fun dispatchAppUpdate(updateJson: String) {
        if (isBubble || updateJson.isBlank()) return
        activity.runOnUiThread {
            if (!pageFinished || getWebView() == null) {
                pendingAppUpdateJson = updateJson
            } else {
                evaluateAppUpdate(updateJson)
            }
        }
    }

    fun dispatchCallPermissionsResultOnUiThread(cleanJson: String) {
        if (!pageFinished || getWebView() == null) {
            pendingCallPermissionsResultJson = cleanJson
        } else {
            evaluateCallPermissionsResult(cleanJson)
        }
    }

    fun dispatchFileUploadResult(payloadJson: String) {
        val cleanJson = payloadJson.trim()
        if (cleanJson.isEmpty()) return
        activity.runOnUiThread {
            if (activity.isDestroyed) return@runOnUiThread
            if (!pageFinished || getWebView() == null) {
                synchronized(pendingFileUploadResultsLock) {
                    pendingFileUploadResultsJson.add(cleanJson)
                }
            } else {
                evaluateFileUploadResult(cleanJson)
            }
        }
    }

    fun dispatchStagedMediaResult(payloadJson: String) {
        val cleanJson = payloadJson.trim()
        if (cleanJson.isEmpty()) return
        activity.runOnUiThread {
            if (activity.isDestroyed) return@runOnUiThread
            if (!pageFinished || getWebView() == null) {
                synchronized(pendingFileUploadResultsLock) {
                    pendingStagedMediaResultsJson.add(cleanJson)
                }
            } else {
                evaluateStagedMediaResult(cleanJson)
            }
        }
    }

    fun dispatchUploadProgress(payloadJson: String) {
        val cleanJson = payloadJson.trim()
        if (cleanJson.isEmpty()) return
        activity.runOnUiThread {
            if (activity.isDestroyed || !pageFinished || getWebView() == null) return@runOnUiThread
            evaluateUploadProgress(cleanJson)
        }
    }

    fun dispatchSafeAreaInsets(topDp: Int, bottomDp: Int) {
        val safeTop = topDp.coerceAtLeast(0)
        val safeBottom = bottomDp.coerceAtLeast(0)
        if (safeTop == lastDispatchedSafeAreaTopDp && safeBottom == lastDispatchedSafeAreaBottomDp) {
            return
        }
        val current = getWebView() ?: return
        lastDispatchedSafeAreaTopDp = safeTop
        lastDispatchedSafeAreaBottomDp = safeBottom
        current.evaluateJavascript(
            "window.__cncSafeAreaInsets && window.__cncSafeAreaInsets($safeTop, $safeBottom)",
            null,
        )
    }

    fun dispatchImeInsets(
        imeBottomDp: Int,
        imeVisible: Boolean,
        liveHeightDp: Int = imeBottomDp,
        animating: Boolean = false,
        progress: Float = if (imeVisible) 1f else 0f,
    ) {
        val safeImeBottom = imeBottomDp.coerceAtLeast(0)
        val safeLiveHeight = liveHeightDp.coerceAtLeast(0)
        if (
            safeImeBottom == lastDispatchedImeBottomDp &&
            safeLiveHeight == lastDispatchedImeLiveHeightDp &&
            imeVisible == lastDispatchedImeVisible &&
            animating == lastDispatchedImeAnimating
        ) {
            return
        }
        val current = getWebView() ?: return
        lastDispatchedImeBottomDp = safeImeBottom
        lastDispatchedImeLiveHeightDp = safeLiveHeight
        lastDispatchedImeVisible = imeVisible
        lastDispatchedImeAnimating = animating
        val jsVisible = if (imeVisible) "true" else "false"
        val jsAnimating = if (animating) "true" else "false"
        val clampedProgress = if (progress.isFinite()) progress.coerceIn(0f, 1f) else 0f
        current.evaluateJavascript(
            "window.__cncImeInsets && window.__cncImeInsets($safeImeBottom, $jsVisible, $safeLiveHeight, $jsAnimating, $clampedProgress)",
            null,
        )
    }

    fun dispatchBubbleImeInsets(imeBottomDp: Int, imeVisible: Boolean) {
        dispatchImeInsets(imeBottomDp = imeBottomDp, imeVisible = imeVisible)
    }

    fun dispatchKeyboardMetrics(
        effectiveHeightDp: Int,
        visible: Boolean,
        measured: Boolean,
        force: Boolean,
        liveHeightDp: Int = if (visible) effectiveHeightDp else 0,
        animating: Boolean = false,
        progress: Float = if (visible) 1f else 0f,
    ) {
        val safeDp = effectiveHeightDp.coerceAtLeast(0)
        val safeLiveDp = liveHeightDp.coerceAtLeast(0)
        val clampedProgress = if (progress.isFinite()) progress.coerceIn(0f, 1f) else 0f
        val unchanged = !force &&
            safeDp == lastDispatchedKeyboardHeightDp &&
            safeLiveDp == lastDispatchedKeyboardLiveHeightDp &&
            visible == lastDispatchedKeyboardVisible &&
            measured == lastDispatchedKeyboardMeasured &&
            animating == lastDispatchedKeyboardAnimating &&
            clampedProgress == lastDispatchedKeyboardProgress
        if (unchanged) {
            return
        }
        val runEval = {
            if (!activity.isDestroyed && pageFinished && getWebView() != null) {
                val stillUnchanged = !force &&
                    safeDp == lastDispatchedKeyboardHeightDp &&
                    safeLiveDp == lastDispatchedKeyboardLiveHeightDp &&
                    visible == lastDispatchedKeyboardVisible &&
                    measured == lastDispatchedKeyboardMeasured &&
                    animating == lastDispatchedKeyboardAnimating &&
                    clampedProgress == lastDispatchedKeyboardProgress
                if (!stillUnchanged) {
                    lastDispatchedKeyboardHeightDp = safeDp
                    lastDispatchedKeyboardLiveHeightDp = safeLiveDp
                    lastDispatchedKeyboardVisible = visible
                    lastDispatchedKeyboardMeasured = measured
                    lastDispatchedKeyboardAnimating = animating
                    lastDispatchedKeyboardProgress = clampedProgress
                    val js = WebViewKeyboardMetricsHelper.buildKeyboardMetricsJs(
                        effectiveHeightDp = safeDp,
                        liveHeightDp = safeLiveDp,
                        visible = visible,
                        measured = measured,
                        animating = animating,
                        progress = clampedProgress,
                    )
                    getWebView()?.evaluateJavascript(js, null)
                }
            }
        }
        if (Looper.myLooper() == Looper.getMainLooper()) {
            runEval()
        } else {
            activity.runOnUiThread(runEval)
        }
    }

    private fun evaluateOpenConversation(conversationId: String) {
        val quotedId = JSONObject.quote(conversationId)
        getWebView()?.evaluateJavascript(
            "window.__cncOpenConversation && window.__cncOpenConversation($quotedId)",
            null,
        )
    }

    private fun evaluateCloseChatThread(conversationId: String? = null) {
        val arg = if (!conversationId.isNullOrBlank()) JSONObject.quote(conversationId) else ""
        getWebView()?.evaluateJavascript(
            "window.__cncCloseChatThread && window.__cncCloseChatThread($arg)",
            null,
        )
    }

    private fun evaluateBubbleStatusChanged(statusJson: String) {
        val quotedJson = JSONObject.quote(statusJson)
        getWebView()?.evaluateJavascript(
            "window.__cncBubbleStatusChanged && window.__cncBubbleStatusChanged($quotedJson)",
            null,
        )
    }

    private fun evaluateActiveBubblesChanged(idsJson: String) {
        val quotedJson = JSONObject.quote(idsJson)
        getWebView()?.evaluateJavascript(
            "window.__cncActiveBubblesChanged && window.__cncActiveBubblesChanged($quotedJson)",
            null,
        )
    }

    private fun evaluateCallAction(payloadJson: String) {
        val quotedJson = JSONObject.quote(payloadJson)
        getWebView()?.evaluateJavascript(
            "window.__cncCallAction && window.__cncCallAction($quotedJson)",
            null,
        )
    }

    private fun evaluateCallPermissionsResult(statusJson: String) {
        val quotedJson = JSONObject.quote(statusJson)
        getWebView()?.evaluateJavascript(
            "window.__cncCallPermissionsResult && window.__cncCallPermissionsResult($quotedJson)",
            null,
        )
    }

    private fun evaluateAppUpdate(updateJson: String) {
        val quotedJson = JSONObject.quote(updateJson)
        getWebView()?.evaluateJavascript(
            "window.__cncAppUpdate && window.__cncAppUpdate($quotedJson)",
            null,
        )
    }

    private fun evaluateFileUploadResult(payloadJson: String) {
        val quotedJson = JSONObject.quote(payloadJson)
        getWebView()?.evaluateJavascript(
            "window.__cncFileUploadResult && window.__cncFileUploadResult($quotedJson)",
            null,
        )
    }

    private fun evaluateStagedMediaResult(payloadJson: String) {
        val quotedJson = JSONObject.quote(payloadJson)
        getWebView()?.evaluateJavascript(
            "window.__cncStagedMediaResult && window.__cncStagedMediaResult($quotedJson)",
            null,
        )
    }

    private fun evaluateUploadProgress(payloadJson: String) {
        val quotedJson = JSONObject.quote(payloadJson)
        getWebView()?.evaluateJavascript(
            "window.__cncUploadProgress && window.__cncUploadProgress($quotedJson)",
            null,
        )
    }

    private fun evaluateAppForegroundChanged(isForeground: Boolean) {
        val jsFlag = if (isForeground) "true" else "false"
        getWebView()?.evaluateJavascript(
            "window.__cncAppForegroundChanged && window.__cncAppForegroundChanged($jsFlag)",
            null,
        )
    }
}
