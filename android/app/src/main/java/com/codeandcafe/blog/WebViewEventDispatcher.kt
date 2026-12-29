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
    private var lastDispatchedKeyboardVisible: Boolean? = null

    @Volatile
    private var lastDispatchedKeyboardMeasured: Boolean? = null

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

    private val pendingFileUploadResultsLock = Any()
    private val pendingFileUploadResultsJson = mutableListOf<String>()

    fun onWebViewReset() {
        pageFinished = false
        resetKeyboardDispatchCache()
    }

    fun resetKeyboardDispatchCache() {
        lastDispatchedKeyboardHeightDp = -1
        lastDispatchedKeyboardVisible = null
        lastDispatchedKeyboardMeasured = null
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

    fun dispatchBubbleImeInsets(imeBottomDp: Int, imeVisible: Boolean) {
        val safeImeBottom = imeBottomDp.coerceAtLeast(0)
        val jsVisible = if (imeVisible) "true" else "false"
        getWebView()?.evaluateJavascript(
            "window.__cncImeInsets && window.__cncImeInsets($safeImeBottom, $jsVisible)",
            null,
        )
    }

    fun dispatchKeyboardMetrics(
        effectiveHeightDp: Int,
        visible: Boolean,
        measured: Boolean,
        force: Boolean,
    ) {
        val safeDp = effectiveHeightDp.coerceAtLeast(0)
        if (!force &&
            safeDp == lastDispatchedKeyboardHeightDp &&
            visible == lastDispatchedKeyboardVisible &&
            measured == lastDispatchedKeyboardMeasured
        ) {
            return
        }
        val runEval = {
            if (!activity.isDestroyed && pageFinished && getWebView() != null) {
                if (force ||
                    safeDp != lastDispatchedKeyboardHeightDp ||
                    visible != lastDispatchedKeyboardVisible ||
                    measured != lastDispatchedKeyboardMeasured
                ) {
                    lastDispatchedKeyboardHeightDp = safeDp
                    lastDispatchedKeyboardVisible = visible
                    lastDispatchedKeyboardMeasured = measured
                    val js = MobileWebViewHost.buildKeyboardMetricsJs(
                        effectiveHeightDp = safeDp,
                        visible = visible,
                        measured = measured,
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

    private fun evaluateFileUploadResult(payloadJson: String) {
        val quotedJson = JSONObject.quote(payloadJson)
        getWebView()?.evaluateJavascript(
            "window.__cncFileUploadResult && window.__cncFileUploadResult($quotedJson)",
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
