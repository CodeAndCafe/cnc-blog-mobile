package com.codeandcafe.blog

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.graphics.text.LineBreaker
import android.net.Uri
import android.os.Build
import android.os.Looper
import android.text.Layout
import android.text.SpannableString
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsAnimationCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import com.codeandcafe.blog.bridge.AndroidBridge
import kotlin.math.ceil
import kotlin.math.roundToInt
import org.json.JSONObject

/**
 * Shared WebView hosting helper used by both [MainActivity] and [BubbleChatActivity].
 * Encapsulates hardened WebView configuration, offline asset loading, Liquid Glass canvas
 * theming, [AndroidBridge] binding, external intents/clipboard/share, error overlay, and
 * JS event dispatch.
 *
 * NOTE: Deliberately never pauses process-wide WebView timers because doing so from a
 * bubble window would freeze SSE streams inside [MainActivity].
 */
class MobileWebViewHost(
    private val activity: AppCompatActivity,
    private val vault: SecurePrefsVault,
    private val bubbleManager: ChatBubbleManager,
    private val isBubble: Boolean,
    private val getSafeAreaTop: () -> Int = { 0 },
    private val getSafeAreaBottom: () -> Int = { 0 },
    private val getInitialConversationId: () -> String?,
    private val getIsForeground: () -> Boolean,
    private val onCanGoBackChanged: (Boolean) -> Unit,
    private val onOpenRauthySso: (String) -> Unit,
    private val onRequestNotificationPermission: () -> Boolean,
    private val onCloseBubble: () -> Boolean,
    private val onPageFinishedExtra: (() -> Unit)? = null,
    private val getCallPermissions: () -> CallPermissionsStatus = { CallPermissionsStatus() },
    private val onRequestCallPermissions: (Boolean) -> Boolean = { false },
    private val onSetCallAudioMode: (Boolean, Boolean) -> Boolean = { _, _ -> false },
    private val onSetSpeakerphone: (Boolean) -> Boolean = { false },
    private val onSetKeepScreenOn: (Boolean) -> Boolean = { false },
    private val onSetIncomingCallAlert: (Boolean) -> Boolean = { false },
    private val onOpenCallInMainApp: (String) -> Boolean = { false },
    private val onPickAndUploadFile: (String) -> Boolean = { false },
    private val onShowFileChooser: (ValueCallback<Array<Uri>>, Array<String>) -> Boolean = { _, _ -> false },
) {

    lateinit var rootContainer: FrameLayout
        private set
    private lateinit var webViewContainer: FrameLayout
    private lateinit var splashOverlay: FrameLayout
    private var splashBadgeView: FrameLayout? = null
    private var splashIconView: ImageView? = null
    private var splashWordmarkView: TextView? = null
    private var splashTaglineView: TextView? = null
    private lateinit var errorOverlay: LinearLayout
    private lateinit var errorMessageView: TextView

    @Volatile
    private var splashDismissed: Boolean = false

    private var splashFailsafeRunnable: Runnable? = null

    var webView: WebView? = null
        private set

    @Volatile
    private var bubbleImeBottomDp: Int = 0

    @Volatile
    private var bubbleImeVisible: Boolean = false

    @Volatile
    private var currentKeyboardVisible: Boolean = false

    @Volatile
    private var lastDispatchedKeyboardHeightDp: Int = -1

    @Volatile
    private var lastDispatchedKeyboardVisible: Boolean? = null

    @Volatile
    private var lastDispatchedKeyboardMeasured: Boolean? = null

    @Volatile
    private var pageFinished: Boolean = false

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

    private var pendingWebRtcPermissionRequest: PermissionRequest? = null

    fun installRootViews(): FrameLayout {
        rootContainer = FrameLayout(activity).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
            isFocusable = true
            isFocusableInTouchMode = true
            defaultFocusHighlightEnabled = false
        }

        webViewContainer = FrameLayout(activity).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            )
        }

        splashOverlay = buildSplashOverlay()
        errorOverlay = buildErrorOverlay()

        rootContainer.addView(webViewContainer)
        rootContainer.addView(splashOverlay)
        rootContainer.addView(errorOverlay)

        activity.setContentView(rootContainer)
        applyTheme(resolveEffectiveTheme(vault.getThemePreference()), vault.getThemePreset())
        return rootContainer
    }

    /**
     * Installs system-window insets and IME animation forwarding for embedded
     * Android 11+ native [BubbleChatActivity] windows.
     */
    fun installBubbleInsets() {
        WindowCompat.setDecorFitsSystemWindows(activity.window, true)
        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, windowInsets ->
            val insets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime(),
            )
            view.setPadding(insets.left, insets.top, insets.right, insets.bottom)

            val imeInsets = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
            val imeVisible =
                windowInsets.isVisible(WindowInsetsCompat.Type.ime()) || imeInsets.bottom > 0
            val imeBottomDp = computeImeBottomDp(imeInsets.bottom, imeVisible)
            val imeChanged = imeBottomDp != bubbleImeBottomDp || imeVisible != bubbleImeVisible
            bubbleImeBottomDp = imeBottomDp
            bubbleImeVisible = imeVisible
            if (imeChanged) {
                dispatchBubbleImeInsets(imeBottomDp, imeVisible)
                view.post {
                    dispatchBubbleImeInsets(bubbleImeBottomDp, bubbleImeVisible)
                }
            }
            onWindowInsetsUpdated(windowInsets)
            WindowInsetsCompat.CONSUMED
        }

        ViewCompat.setWindowInsetsAnimationCallback(
            rootContainer,
            object : WindowInsetsAnimationCompat.Callback(DISPATCH_MODE_CONTINUE_ON_SUBTREE) {
                override fun onProgress(
                    insets: WindowInsetsCompat,
                    runningAnimations: MutableList<WindowInsetsAnimationCompat>,
                ): WindowInsetsCompat {
                    return insets
                }

                override fun onEnd(animation: WindowInsetsAnimationCompat) {
                    super.onEnd(animation)
                    if ((animation.typeMask and WindowInsetsCompat.Type.ime()) != 0) {
                        val rootInsets = ViewCompat.getRootWindowInsets(rootContainer) ?: return
                        val imeInsets = rootInsets.getInsets(WindowInsetsCompat.Type.ime())
                        val imeVisible =
                            rootInsets.isVisible(WindowInsetsCompat.Type.ime()) || imeInsets.bottom > 0
                        val imeBottomDp = computeImeBottomDp(imeInsets.bottom, imeVisible)
                        bubbleImeBottomDp = imeBottomDp
                        bubbleImeVisible = imeVisible
                        dispatchBubbleImeInsets(imeBottomDp, imeVisible)
                        onWindowInsetsUpdated(rootInsets)
                    }
                }
            },
        )
        ViewCompat.requestApplyInsets(rootContainer)
    }

    @SuppressLint("SetJavaScriptEnabled")
    fun mountWebView() {
        hideErrorOverlay()
        destroyWebView()
        showSplashOverlay()

        val created = try {
            WebView(activity)
        } catch (_: Throwable) {
            showErrorOverlay(activity.getString(R.string.error_webview_unavailable))
            return
        }

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        created.layoutParams = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT,
        )
        created.overScrollMode = View.OVER_SCROLL_NEVER
        created.setBackgroundColor(
            resolvePresetCanvasColor(
                resolveEffectiveTheme(vault.getThemePreference()) == "light",
                vault.getThemePreset(),
            ),
        )

        created.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_DEFAULT
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            textZoom = computeTextZoom()
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain(APP_DOMAIN)
            .addPathHandler(MOBILE_PATH_PREFIX, MimeAwareAssetsPathHandler(activity, "mobile"))
            .build()

        val bridge = AndroidBridge(
            vault = vault,
            apiBaseUrl = BuildConfig.API_BASE_URL,
            getSystemTheme = { getSystemTheme() },
            getSafeAreaTop = getSafeAreaTop,
            getSafeAreaBottom = getSafeAreaBottom,
            isBubble = isBubble,
            getInitialConversationId = getInitialConversationId,
            readBubbleStatus = { bubbleManager.getBubbleStatus() },
            readActiveBubbleIds = { bubbleManager.getActiveBubbleIdsReconciled() },
            onCanGoBackChanged = { canGoBack ->
                activity.runOnUiThread {
                    onCanGoBackChanged(canGoBack)
                }
            },
            onThemeChanged = { nextTheme ->
                activity.runOnUiThread {
                    applyTheme(nextTheme, vault.getThemePreset())
                }
            },
            onThemePreferenceChanged = { pref ->
                activity.runOnUiThread {
                    applyTheme(resolveEffectiveTheme(pref), vault.getThemePreset())
                }
            },
            onThemePresetChanged = { preset ->
                activity.runOnUiThread {
                    applyTheme(resolveEffectiveTheme(vault.getThemePreference()), preset)
                }
            },
            onOpenRauthySso = { url ->
                activity.runOnUiThread {
                    onOpenRauthySso(url)
                }
            },
            onOpenExternalUrl = { url ->
                openTrustedExternalUrl(url)
            },
            onShareText = { title, text, url ->
                shareTextWithChooser(title, text, url)
            },
            onCopyToClipboard = { text ->
                copyTextToClipboard(text)
            },
            onRequestNotificationPermission = onRequestNotificationPermission,
            onOpenBubbleSettings = {
                if (activity.isFinishing || activity.isDestroyed) {
                    false
                } else {
                    activity.runOnUiThread {
                        bubbleManager.openBubbleSettings(activity)
                    }
                    true
                }
            },
            onSetSystemBubbleEnabled = { enabled ->
                handleSetSystemBubbleEnabled(enabled)
            },
            onShowChatBubble = { payloadJson ->
                // Post official Android Native Bubble while keeping MainActivity foreground
                // so setAutoExpandBubble(true) expands immediately.
                bubbleManager.showBubbleFromJson(payloadJson, getIsForeground())
            },
            onSyncBubbleMetadata = { payloadJson ->
                bubbleManager.syncBubbleMetadataFromJson(payloadJson)
            },
            onDismissChatBubble = { conversationId ->
                val cleanId = conversationId.trim()
                if (cleanId == ChatBubbleManager.DISMISS_ALL_TARGET) {
                    bubbleManager.dismissAllBubbles()
                    BubbleChatActivity.finishAllActive()
                    true
                } else if (cleanId.isNotEmpty()) {
                    BubbleChatActivity.finishForConversation(cleanId)
                    bubbleManager.dismissBubble(cleanId)
                } else {
                    false
                }
            },
            onOpenConversationInMainApp = { conversationId ->
                val cleanId = conversationId.trim()
                if (cleanId.isEmpty() || activity.isFinishing || activity.isDestroyed) {
                    false
                } else {
                    activity.runOnUiThread {
                        bubbleManager.dismissBubble(cleanId)
                        BubbleChatActivity.finishForConversation(cleanId)
                        bubbleManager.openConversationInMainApp(activity, cleanId)
                        if (isBubble && !activity.isFinishing && !activity.isDestroyed) {
                            activity.finish()
                        }
                    }
                    true
                }
            },
            onCloseBubble = onCloseBubble,
            onAuthSessionChanged = { hasSession ->
                handleAuthSessionChanged(hasSession)
            },
            readCallPermissionsStatus = getCallPermissions,
            onRequestCallPermissions = onRequestCallPermissions,
            onSetCallAudioMode = onSetCallAudioMode,
            onSetSpeakerphone = onSetSpeakerphone,
            onSetKeepScreenOn = onSetKeepScreenOn,
            onSetIncomingCallAlert = onSetIncomingCallAlert,
            onOpenCallInMainApp = onOpenCallInMainApp,
            onPickAndUploadFile = onPickAndUploadFile,
            onDownloadFile = { requestJson ->
                handleDownloadFile(requestJson)
            },
            readKeyboardHeightDp = { getPersistedKeyboardHeightDp() },
            readKeyboardVisible = { isKeyboardVisible() },
            onHideKeyboard = { hideKeyboard(clearWebViewFocus = true) },
            onHideKeyboardKeepingFocus = { hideKeyboard(clearWebViewFocus = false) },
            hasNativeSplash = true,
            onWebReady = { dismissSplashOverlay(immediate = false) },
        )
        created.addJavascriptInterface(bridge, BRIDGE_NAME)

        created.setDownloadListener { url, _, contentDisposition, mimetype, _ ->
            if (activity.isFinishing || activity.isDestroyed) return@setDownloadListener
            val cleanUrl = url?.trim().orEmpty()
            if (!NativeFileBridgeHelper.isTrustedDownloadUrl(cleanUrl)) {
                return@setDownloadListener
            }
            val guessedName = try {
                URLUtil.guessFileName(cleanUrl, contentDisposition, mimetype)
            } catch (_: Throwable) {
                NativeFileBridgeHelper.extractFallbackFileNameFromUrl(cleanUrl)
            }
            val request = NativeFileBridgeHelper.FileDownloadRequest(
                url = cleanUrl,
                filename = NativeFileBridgeHelper.sanitizeFileName(guessedName),
                mimeType = mimetype?.trim()?.takeIf { it.isNotEmpty() },
                token = null,
            )
            NativeFileBridgeHelper.enqueueDownloadAsync(
                context = activity.applicationContext,
                request = request,
                fallbackApiToken = vault.getToken(),
            )
        }

        created.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?,
            ) {
                callback?.invoke(origin, false, false)
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?,
            ): Boolean {
                if (filePathCallback == null || activity.isFinishing || activity.isDestroyed) {
                    return false
                }
                val mimeTypes =
                    NativeFileBridgeHelper.parseAcceptTypesFromArray(fileChooserParams?.acceptTypes)
                return onShowFileChooser(filePathCallback, mimeTypes)
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                activity.runOnUiThread {
                    handleWebRtcPermissionRequest(request)
                }
            }

            override fun onPermissionRequestCanceled(request: PermissionRequest?) {
                if (request == null) return
                activity.runOnUiThread {
                    if (pendingWebRtcPermissionRequest === request) {
                        pendingWebRtcPermissionRequest = null
                    }
                }
            }
        }

        created.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest,
            ): Boolean {
                val uri = request.url ?: return true
                if (isAppMobileUri(uri)) {
                    return false
                }
                if (uri.scheme.equals("https", ignoreCase = true)) {
                    openExternalBrowser(uri)
                }
                return true
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                pageFinished = true
                pushCurrentKeyboardMetrics(force = true)
                if (isBubble && (bubbleImeVisible || bubbleImeBottomDp > 0)) {
                    dispatchBubbleImeInsets(bubbleImeBottomDp, bubbleImeVisible)
                }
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

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError,
            ) {
                if (request.isForMainFrame) {
                    showErrorOverlay(activity.getString(R.string.error_page_failed))
                }
            }

            override fun onReceivedHttpError(
                view: WebView,
                request: WebResourceRequest,
                errorResponse: WebResourceResponse,
            ) {
                if (request.isForMainFrame && errorResponse.statusCode >= 400) {
                    showErrorOverlay(activity.getString(R.string.error_page_failed))
                }
            }

            override fun onRenderProcessGone(
                view: WebView,
                detail: RenderProcessGoneDetail,
            ): Boolean {
                destroyWebView()
                showErrorOverlay(activity.getString(R.string.error_page_failed))
                return true
            }
        }

        pageFinished = false
        resetKeyboardDispatchCache()
        webView = created
        webViewContainer.addView(created)
        ViewCompat.requestApplyInsets(rootContainer)
        created.loadUrl(ENTRY_URL)
    }

    fun destroyWebView() {
        cancelSplashFailsafe()
        val pendingPerm = pendingWebRtcPermissionRequest
        pendingWebRtcPermissionRequest = null
        if (pendingPerm != null) {
            safeDenyPermissionRequest(pendingPerm)
        }
        val current = webView ?: return
        webView = null
        pageFinished = false
        resetKeyboardDispatchCache()
        webViewContainer.removeView(current)
        try {
            current.stopLoading()
            current.removeJavascriptInterface(BRIDGE_NAME)
            current.loadUrl("about:blank")
            current.destroy()
        } catch (_: Throwable) {
            // Ignore cleanup failures.
        }
    }

    fun onConfigurationChanged(newConfig: Configuration) {
        val systemTheme = getSystemTheme(newConfig)
        val effectiveTheme = resolveEffectiveTheme(vault.getThemePreference(), newConfig)
        applyTheme(effectiveTheme, vault.getThemePreset())

        val textZoom = computeTextZoom(newConfig)
        webView?.settings?.textZoom = textZoom

        val quotedTheme = JSONObject.quote(systemTheme)
        webView?.evaluateJavascript(
            "window.__cncSystemThemeChanged && window.__cncSystemThemeChanged($quotedTheme)",
            null,
        )
    }

    fun onResume() {
        webView?.onResume()
    }

    fun onPause() {
        // Deliberately never pause process-wide WebView timers so SSE stays live.
        webView?.onPause()
    }

    fun onDestroy() {
        destroyWebView()
    }

    fun dispatchAndroidBack(): Boolean {
        val current = webView ?: return false
        current.evaluateJavascript("window.__cncAndroidBack && window.__cncAndroidBack()", null)
        return true
    }

    fun dispatchAppResumed() {
        activity.runOnUiThread {
            if (!pageFinished || webView == null) return@runOnUiThread
            webView?.evaluateJavascript(
                "window.__cncAppResumed && window.__cncAppResumed()",
                null,
            )
        }
    }

    fun dispatchAppForegroundChanged(isForeground: Boolean) {
        activity.runOnUiThread {
            if (!pageFinished || webView == null) {
                pendingForegroundState = isForeground
                return@runOnUiThread
            }
            pendingForegroundState = null
            evaluateAppForegroundChanged(isForeground)
        }
    }

    fun dispatchSsoSession(token: String, userId: String) {
        val quotedToken = JSONObject.quote(token)
        val quotedUserId = JSONObject.quote(userId)
        activity.runOnUiThread {
            webView?.evaluateJavascript(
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
            if (!pageFinished || webView == null) {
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
            if (!pageFinished || webView == null) {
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
            if (!pageFinished || webView == null) {
                pendingBubbleStatusJson = statusJson
            } else {
                evaluateBubbleStatusChanged(statusJson)
            }
        }
    }

    fun dispatchActiveBubblesChanged(idsJson: String) {
        if (isBubble || idsJson.isBlank()) return
        activity.runOnUiThread {
            if (!pageFinished || webView == null) {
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
            if (!pageFinished || webView == null) {
                pendingCallActionJson = cleanJson
            } else {
                evaluateCallAction(cleanJson)
            }
        }
    }

    fun dispatchCallPermissionsResult(statusJson: String) {
        val cleanJson = statusJson.trim()
        if (cleanJson.isEmpty()) return
        activity.runOnUiThread {
            resolvePendingWebRtcPermissionRequest()
            if (!pageFinished || webView == null) {
                pendingCallPermissionsResultJson = cleanJson
            } else {
                evaluateCallPermissionsResult(cleanJson)
            }
        }
    }

    fun dispatchFileUploadResult(payloadJson: String) {
        val cleanJson = payloadJson.trim()
        if (cleanJson.isEmpty()) return
        activity.runOnUiThread {
            if (activity.isDestroyed) return@runOnUiThread
            if (!pageFinished || webView == null) {
                synchronized(pendingFileUploadResultsLock) {
                    pendingFileUploadResultsJson.add(cleanJson)
                }
            } else {
                evaluateFileUploadResult(cleanJson)
            }
        }
    }

    fun computeTextZoom(config: Configuration = activity.resources.configuration): Int {
        return (config.fontScale * 100).toInt().coerceIn(85, 200)
    }

    fun computeImeBottomDp(imeBottomPx: Int, imeVisible: Boolean): Int {
        if (!imeVisible || imeBottomPx <= 0) {
            return 0
        }
        val density = activity.resources.displayMetrics.density.takeIf { it > 0f } ?: 1f
        return ceil(imeBottomPx / density).toInt().coerceAtLeast(0)
    }

    fun getPersistedKeyboardHeightDp(): Int {
        return vault.getLastKeyboardHeightDp()
    }

    fun isKeyboardVisible(): Boolean {
        return currentKeyboardVisible
    }

    fun hideKeyboard(clearWebViewFocus: Boolean = true): Boolean {
        if (activity.isFinishing || activity.isDestroyed) {
            return false
        }
        activity.runOnUiThread {
            if (activity.isFinishing || activity.isDestroyed) return@runOnUiThread
            val currentWebView = webView
            val targetView = activity.currentFocus ?: currentWebView ?: activity.window.decorView
            try {
                WindowInsetsControllerCompat(activity.window, targetView)
                    .hide(WindowInsetsCompat.Type.ime())
            } catch (_: Throwable) {
                // Fall through to InputMethodManager fallback.
            }
            try {
                val imm =
                    activity.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                val token = targetView.windowToken
                    ?: currentWebView?.windowToken
                    ?: activity.window.decorView.windowToken
                if (token != null) {
                    imm?.hideSoftInputFromWindow(token, 0)
                }
            } catch (_: Throwable) {
                // Ignore OEM InputMethodManager errors.
            }
            if (clearWebViewFocus) {
                try {
                    if (currentWebView != null && currentWebView.hasFocus()) {
                        currentWebView.clearFocus()
                    }
                    if (::rootContainer.isInitialized) {
                        rootContainer.requestFocus()
                    }
                } catch (_: Throwable) {
                    // Ignore focus handoff errors.
                }
            }
        }
        return true
    }

    fun onWindowInsetsUpdated(windowInsets: WindowInsetsCompat) {
        val imeBottomPx = windowInsets.getInsets(WindowInsetsCompat.Type.ime()).bottom
        val navBottomPx = windowInsets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom
        val imeTypeVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime())
        val density = activity.resources.displayMetrics.density
        val persistedDp = vault.getLastKeyboardHeightDp()

        val snapshot = computeKeyboardMetrics(
            imeBottomPx = imeBottomPx,
            navBottomPx = navBottomPx,
            density = density,
            imeTypeVisible = imeTypeVisible,
            persistedHeightDp = persistedDp,
        )

        if (snapshot.shouldPersistDp != null && snapshot.shouldPersistDp != persistedDp) {
            vault.setLastKeyboardHeightDp(snapshot.shouldPersistDp)
        }
        currentKeyboardVisible = snapshot.visible

        if (pageFinished) {
            dispatchKeyboardMetricsToWebView(
                effectiveHeightDp = snapshot.effectiveHeightDp,
                visible = snapshot.visible,
                measured = snapshot.measured,
                force = false,
            )
        }
    }

    fun pushCurrentKeyboardMetrics(force: Boolean = false) {
        val persistedDp = vault.getLastKeyboardHeightDp()
        val effectiveDp = persistedDp.coerceAtLeast(0)
        val measured = effectiveDp > 0
        dispatchKeyboardMetricsToWebView(
            effectiveHeightDp = effectiveDp,
            visible = currentKeyboardVisible,
            measured = measured,
            force = force,
        )
    }

    private fun resetKeyboardDispatchCache() {
        lastDispatchedKeyboardHeightDp = -1
        lastDispatchedKeyboardVisible = null
        lastDispatchedKeyboardMeasured = null
    }

    private fun dispatchKeyboardMetricsToWebView(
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
            if (!activity.isDestroyed && pageFinished && webView != null) {
                if (force ||
                    safeDp != lastDispatchedKeyboardHeightDp ||
                    visible != lastDispatchedKeyboardVisible ||
                    measured != lastDispatchedKeyboardMeasured
                ) {
                    lastDispatchedKeyboardHeightDp = safeDp
                    lastDispatchedKeyboardVisible = visible
                    lastDispatchedKeyboardMeasured = measured
                    val js = buildKeyboardMetricsJs(
                        effectiveHeightDp = safeDp,
                        visible = visible,
                        measured = measured,
                    )
                    webView?.evaluateJavascript(js, null)
                }
            }
        }
        if (Looper.myLooper() == Looper.getMainLooper()) {
            runEval()
        } else {
            activity.runOnUiThread(runEval)
        }
    }

    private fun dispatchBubbleImeInsets(imeBottomDp: Int, imeVisible: Boolean) {
        val safeImeBottom = imeBottomDp.coerceAtLeast(0)
        val jsVisible = if (imeVisible) "true" else "false"
        webView?.evaluateJavascript(
            "window.__cncImeInsets && window.__cncImeInsets($safeImeBottom, $jsVisible)",
            null,
        )
    }

    private fun evaluateOpenConversation(conversationId: String) {
        val quotedId = JSONObject.quote(conversationId)
        webView?.evaluateJavascript(
            "window.__cncOpenConversation && window.__cncOpenConversation($quotedId)",
            null,
        )
    }

    private fun evaluateCloseChatThread(conversationId: String? = null) {
        val arg = if (!conversationId.isNullOrBlank()) JSONObject.quote(conversationId) else ""
        webView?.evaluateJavascript(
            "window.__cncCloseChatThread && window.__cncCloseChatThread($arg)",
            null,
        )
    }

    private fun evaluateBubbleStatusChanged(statusJson: String) {
        val quotedJson = JSONObject.quote(statusJson)
        webView?.evaluateJavascript(
            "window.__cncBubbleStatusChanged && window.__cncBubbleStatusChanged($quotedJson)",
            null,
        )
    }

    private fun evaluateActiveBubblesChanged(idsJson: String) {
        val quotedJson = JSONObject.quote(idsJson)
        webView?.evaluateJavascript(
            "window.__cncActiveBubblesChanged && window.__cncActiveBubblesChanged($quotedJson)",
            null,
        )
    }

    private fun evaluateCallAction(payloadJson: String) {
        val quotedJson = JSONObject.quote(payloadJson)
        webView?.evaluateJavascript(
            "window.__cncCallAction && window.__cncCallAction($quotedJson)",
            null,
        )
    }

    private fun evaluateCallPermissionsResult(statusJson: String) {
        val quotedJson = JSONObject.quote(statusJson)
        webView?.evaluateJavascript(
            "window.__cncCallPermissionsResult && window.__cncCallPermissionsResult($quotedJson)",
            null,
        )
    }

    private fun evaluateFileUploadResult(payloadJson: String) {
        val quotedJson = JSONObject.quote(payloadJson)
        webView?.evaluateJavascript(
            "window.__cncFileUploadResult && window.__cncFileUploadResult($quotedJson)",
            null,
        )
    }

    private fun evaluateAppForegroundChanged(isForeground: Boolean) {
        val jsFlag = if (isForeground) "true" else "false"
        webView?.evaluateJavascript(
            "window.__cncAppForegroundChanged && window.__cncAppForegroundChanged($jsFlag)",
            null,
        )
    }

    private fun handleDownloadFile(requestJson: String): Boolean {
        if (activity.isFinishing || activity.isDestroyed) {
            return false
        }
        return NativeFileBridgeHelper.enqueueDownloadFromJson(
            context = activity.applicationContext,
            requestJson = requestJson,
            fallbackApiToken = vault.getToken(),
        )
    }

    private fun handleWebRtcPermissionRequest(request: PermissionRequest) {
        if (activity.isFinishing || activity.isDestroyed || !isTrustedCallOrigin(request.origin, isBubble)) {
            safeDenyPermissionRequest(request)
            return
        }

        val requestedKnown = filterKnownWebRtcResources(request.resources)
        if (requestedKnown.isEmpty()) {
            safeDenyPermissionRequest(request)
            return
        }

        val perms = getCallPermissions()
        val grantable = filterGrantableWebRtcResources(
            requestedResources = requestedKnown.toTypedArray(),
            hasMicrophonePermission = perms.microphone,
            hasCameraPermission = perms.camera,
        )
        if (grantable.size == requestedKnown.size) {
            safeGrantPermissionRequest(request, grantable.toTypedArray())
            return
        }

        val previousPending = pendingWebRtcPermissionRequest
        pendingWebRtcPermissionRequest = request
        if (previousPending != null && previousPending !== request) {
            safeDenyPermissionRequest(previousPending)
        }

        val requireCamera = requestedKnown.contains(WEBRTC_RESOURCE_VIDEO_CAPTURE)
        val launched = onRequestCallPermissions(requireCamera)
        if (!launched && pendingWebRtcPermissionRequest === request) {
            pendingWebRtcPermissionRequest = null
            if (grantable.isNotEmpty()) {
                safeGrantPermissionRequest(request, grantable.toTypedArray())
            } else {
                safeDenyPermissionRequest(request)
            }
        }
    }

    private fun resolvePendingWebRtcPermissionRequest() {
        val pending = pendingWebRtcPermissionRequest ?: return
        pendingWebRtcPermissionRequest = null
        if (activity.isFinishing || activity.isDestroyed || !isTrustedCallOrigin(pending.origin, isBubble)) {
            safeDenyPermissionRequest(pending)
            return
        }
        val perms = getCallPermissions()
        val grantable = filterGrantableWebRtcResources(
            requestedResources = pending.resources,
            hasMicrophonePermission = perms.microphone,
            hasCameraPermission = perms.camera,
        )
        if (grantable.isNotEmpty()) {
            safeGrantPermissionRequest(pending, grantable.toTypedArray())
        } else {
            safeDenyPermissionRequest(pending)
        }
    }

    private fun safeGrantPermissionRequest(request: PermissionRequest, resources: Array<String>) {
        try {
            request.grant(resources)
        } catch (_: Throwable) {
            // Ignore stale or already-resolved WebView permission requests.
        }
    }

    private fun safeDenyPermissionRequest(request: PermissionRequest) {
        try {
            request.deny()
        } catch (_: Throwable) {
            // Ignore stale or already-resolved WebView permission requests.
        }
    }

    private fun getSystemTheme(config: Configuration = activity.resources.configuration): String {
        val nightModeFlags = config.uiMode and Configuration.UI_MODE_NIGHT_MASK
        return if (nightModeFlags == Configuration.UI_MODE_NIGHT_YES) "dark" else "light"
    }

    private fun resolveEffectiveTheme(
        preference: String,
        config: Configuration = activity.resources.configuration,
    ): String {
        return when (SecurePrefsVault.normalizeThemePreference(preference)) {
            "light" -> "light"
            "dark" -> "dark"
            else -> getSystemTheme(config)
        }
    }

    private fun resolvePresetCanvasColor(isLight: Boolean, preset: String): Int {
        return when (SecurePrefsVault.normalizeThemePreset(preset)) {
            "espresso-roast" -> if (isLight) Color.parseColor("#F6F1EA") else Color.parseColor("#110D0B")
            "cyber-indigo" -> if (isLight) Color.parseColor("#F4F5FB") else Color.parseColor("#090D1F")
            "matcha-zen" -> if (isLight) Color.parseColor("#F2F5F0") else Color.parseColor("#0B120E")
            "nordic-aurora" -> if (isLight) Color.parseColor("#EEF3F8") else Color.parseColor("#0C131D")
            "rose-noir" -> if (isLight) Color.parseColor("#FAF2F4") else Color.parseColor("#141019")
            "catppuccin" -> if (isLight) Color.parseColor("#EFF1F5") else Color.parseColor("#181825")
            "tokyo-night" -> if (isLight) Color.parseColor("#ECEEF5") else Color.parseColor("#1A1B26")
            "dracula" -> if (isLight) Color.parseColor("#F5F0DC") else Color.parseColor("#21222C")
            "gruvbox" -> if (isLight) Color.parseColor("#F5EDCC") else Color.parseColor("#1D2021")
            "solarized" -> if (isLight) Color.parseColor("#FDF6E3") else Color.parseColor("#002B36")
            "kanagawa" -> if (isLight) Color.parseColor("#F2ECBC") else Color.parseColor("#1F1F28")
            "monokai-pro" -> if (isLight) Color.parseColor("#F5EFEC") else Color.parseColor("#2D2A2E")
            "geist-mono" -> if (isLight) Color.parseColor("#FAFAFA") else Color.parseColor("#000000")
            else -> if (isLight) COLOR_BG_LIGHT else COLOR_BG_DARK
        }
    }

    private fun handleSetSystemBubbleEnabled(enabled: Boolean): Boolean {
        vault.setSystemBubbleEnabled(enabled)
        // Keep the background SSE service alive while logged in so incoming calls always arrive
        // even when chat bubbles are disabled; only logout stops the SSE service.
        if (vault.hasAuthSession()) {
            ChatBubbleSseService.startServiceIfEligible(activity)
        } else if (ChatBubbleSseService.isRunning.get()) {
            ChatBubbleSseService.stopAndClear(activity)
        }
        if (!enabled) {
            bubbleManager.dismissAllBubbles()
            BubbleChatActivity.finishAllActive()
        }
        dispatchBubbleStatusWithServiceSync()
        return true
    }

    private fun handleAuthSessionChanged(hasSession: Boolean) {
        if (!hasSession) {
            ChatBubbleSseService.stopAndClear(activity)
            bubbleManager.dismissAllBubbles()
            val callNotifManager = CallNotificationManager(activity)
            callNotifManager.cancelIncomingCall(null)
            callNotifManager.cancelOngoingCall()
        } else {
            ChatBubbleSseService.startServiceIfEligible(activity)
        }
        dispatchBubbleStatusWithServiceSync()
    }

    private fun dispatchBubbleStatusWithServiceSync() {
        dispatchBubbleStatusChanged(bubbleManager.getBubbleStatus().toJsonString())
        activity.runOnUiThread {
            if (::rootContainer.isInitialized) {
                rootContainer.postDelayed(
                    {
                        if (!activity.isFinishing && !activity.isDestroyed) {
                            dispatchBubbleStatusChanged(bubbleManager.getBubbleStatus().toJsonString())
                        }
                    },
                    SERVICE_STATUS_SYNC_DELAY_MS,
                )
            }
        }
    }

    private fun applyTheme(theme: String, preset: String = vault.getThemePreset()) {
        val isLight = theme == "light"
        val bgColor = resolvePresetCanvasColor(isLight, preset)
        try {
            activity.window.setBackgroundDrawable(ColorDrawable(bgColor))
        } catch (_: Throwable) {
            // Ignore window background update errors during teardown.
        }
        rootContainer.setBackgroundColor(bgColor)
        webViewContainer.setBackgroundColor(bgColor)
        webView?.setBackgroundColor(bgColor)
        updateSplashOverlayTheme(isLight, bgColor)

        val controller = WindowInsetsControllerCompat(activity.window, activity.window.decorView)
        controller.isAppearanceLightStatusBars = isLight
        controller.isAppearanceLightNavigationBars = isLight
    }

    private fun isAppMobileUri(uri: Uri): Boolean {
        return uri.scheme.equals("https", ignoreCase = true) &&
            uri.host.equals(APP_DOMAIN, ignoreCase = true) &&
            (uri.path ?: "").startsWith(MOBILE_PATH_PREFIX)
    }

    private fun openTrustedExternalUrl(rawUrl: String): Boolean {
        val uri = try {
            Uri.parse(rawUrl.trim())
        } catch (_: Throwable) {
            return false
        }
        if (!uri.scheme.equals("https", ignoreCase = true) || uri.host.isNullOrBlank()) {
            return false
        }
        activity.runOnUiThread {
            openExternalBrowser(uri)
        }
        return true
    }

    private fun openExternalBrowser(uri: Uri) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                addCategory(Intent.CATEGORY_BROWSABLE)
            }
            activity.startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            // Ignore when no external browser is available.
        }
    }

    private fun shareTextWithChooser(title: String, text: String, url: String): Boolean {
        val parts = buildList {
            if (text.isNotBlank()) {
                add(text)
            } else if (title.isNotBlank()) {
                add(title)
            }
            if (url.isNotBlank() && !text.contains(url)) {
                add(url)
            }
        }
        val shareBody = parts.joinToString("\n\n").trim()
        if (shareBody.isEmpty()) {
            return false
        }
        activity.runOnUiThread {
            try {
                val sendIntent = Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    if (title.isNotBlank()) {
                        putExtra(Intent.EXTRA_SUBJECT, title)
                        putExtra(Intent.EXTRA_TITLE, title)
                    }
                    putExtra(Intent.EXTRA_TEXT, shareBody)
                }
                val chooserTitle = title.ifBlank { activity.getString(R.string.app_name) }
                activity.startActivity(Intent.createChooser(sendIntent, chooserTitle))
            } catch (_: ActivityNotFoundException) {
                // Ignore when no external share target is available.
            }
        }
        return true
    }

    private fun copyTextToClipboard(text: String): Boolean {
        if (text.isBlank()) {
            return false
        }
        val clipboardManager =
            activity.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                ?: return false
        activity.runOnUiThread {
            try {
                val clip = ClipData.newPlainText(activity.getString(R.string.app_name), text)
                clipboardManager.setPrimaryClip(clip)
            } catch (_: Throwable) {
                // Ignore clipboard failures on restricted devices.
            }
        }
        return true
    }

    private fun buildSplashOverlay(): FrameLayout {
        val overlay = FrameLayout(activity).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            )
            visibility = View.VISIBLE
            alpha = 1f
            isClickable = true
            isFocusable = false
        }

        if (isBubble) {
            splashBadgeView = null
            splashIconView = null
            splashWordmarkView = null
            splashTaglineView = null
            return overlay
        }

        val content = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER,
            )
            setPadding(dp(24), dp(28), dp(24), dp(28))
            clipChildren = false
            clipToPadding = false
        }

        val badge = FrameLayout(activity).apply {
            layoutParams = LinearLayout.LayoutParams(dp(78), dp(78)).apply {
                gravity = Gravity.CENTER_HORIZONTAL
            }
        }

        val icon = ImageView(activity).apply {
            layoutParams = FrameLayout.LayoutParams(dp(46), dp(46), Gravity.CENTER)
            scaleType = ImageView.ScaleType.FIT_CENTER
            contentDescription = null
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        badge.addView(icon)

        val horizontalPadPx = dp(SPLASH_TEXT_HORIZONTAL_PADDING_DP)

        val wordmark = TextView(activity).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 24f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            gravity = Gravity.CENTER_HORIZONTAL
            textAlignment = View.TEXT_ALIGNMENT_CENTER
            letterSpacing = SPLASH_WORDMARK_LETTER_SPACING
            includeFontPadding = true
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                breakStrategy = LineBreaker.BREAK_STRATEGY_SIMPLE
            }
            hyphenationFrequency = Layout.HYPHENATION_FREQUENCY_NONE
            ellipsize = null
            setPadding(horizontalPadPx, dp(18), horizontalPadPx, 0)
        }

        val tagline = TextView(activity).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            text = activity.getString(R.string.splash_tagline)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            gravity = Gravity.CENTER_HORIZONTAL
            textAlignment = View.TEXT_ALIGNMENT_CENTER
            letterSpacing = 0f
            includeFontPadding = true
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                breakStrategy = LineBreaker.BREAK_STRATEGY_SIMPLE
            }
            hyphenationFrequency = Layout.HYPHENATION_FREQUENCY_NONE
            ellipsize = null
            setPadding(horizontalPadPx, dp(6), horizontalPadPx, 0)
        }

        content.addView(badge)
        content.addView(wordmark)
        content.addView(tagline)
        overlay.addView(content)

        splashBadgeView = badge
        splashIconView = icon
        splashWordmarkView = wordmark
        splashTaglineView = tagline
        return overlay
    }

    private fun updateSplashOverlayTheme(isLight: Boolean, bgColor: Int) {
        if (!::splashOverlay.isInitialized) return
        splashOverlay.setBackgroundColor(bgColor)
        if (isBubble) return

        val badgeBg = GradientDrawable().apply {
            cornerRadius = dp(24).toFloat()
            if (isLight) {
                setColor(Color.argb(180, 255, 255, 255))
                setStroke(dp(1), Color.argb(30, 28, 28, 30))
            } else {
                setColor(Color.argb(140, 28, 29, 36))
                setStroke(dp(1), Color.argb(46, 255, 255, 255))
            }
        }
        splashBadgeView?.background = badgeBg
        splashIconView?.setImageResource(
            if (isLight) R.drawable.ic_splash_brand_light else R.drawable.ic_splash_brand_dark,
        )

        val fgColor = if (isLight) Color.parseColor("#1C1C1E") else Color.parseColor("#F5F5F7")
        val ampColor = if (isLight) Color.parseColor("#A85218") else COLOR_AMBER
        val mutedColor = if (isLight) Color.parseColor("#636366") else Color.parseColor("#A1A1A6")

        val brandText = activity.getString(R.string.app_name)
        val spannable = SpannableString(brandText)
        val ampIdx = findBrandAmpersandIndex(brandText)
        if (ampIdx >= 0) {
            spannable.setSpan(
                ForegroundColorSpan(ampColor),
                ampIdx,
                ampIdx + 1,
                Spanned.SPAN_EXCLUSIVE_EXCLUSIVE,
            )
        }
        splashWordmarkView?.setTextColor(fgColor)
        splashWordmarkView?.text = spannable
        splashTaglineView?.setTextColor(mutedColor)
    }

    private fun cancelSplashFailsafe() {
        val pending = splashFailsafeRunnable
        splashFailsafeRunnable = null
        if (pending != null && ::rootContainer.isInitialized) {
            rootContainer.removeCallbacks(pending)
        }
    }

    private fun showSplashOverlay() {
        if (!::splashOverlay.isInitialized) return
        cancelSplashFailsafe()
        splashDismissed = false
        splashOverlay.animate().cancel()
        splashOverlay.alpha = 1f
        splashOverlay.visibility = View.VISIBLE
        val failsafe = Runnable {
            if (!activity.isFinishing && !activity.isDestroyed) {
                dismissSplashOverlay(immediate = false)
            }
        }
        splashFailsafeRunnable = failsafe
        rootContainer.postDelayed(failsafe, SPLASH_FAILSAFE_TIMEOUT_MS)
    }

    fun dismissSplashOverlay(immediate: Boolean = false) {
        val runDismiss = {
            if (!activity.isDestroyed && ::splashOverlay.isInitialized && !splashDismissed) {
                splashDismissed = true
                cancelSplashFailsafe()
                splashOverlay.animate().cancel()
                val shouldAnimate =
                    !immediate &&
                        !isBubble &&
                        splashOverlay.visibility == View.VISIBLE &&
                        ValueAnimator.areAnimatorsEnabled()
                if (!shouldAnimate) {
                    splashOverlay.alpha = 0f
                    splashOverlay.visibility = View.GONE
                } else {
                    splashOverlay.animate()
                        .alpha(0f)
                        .setDuration(SPLASH_FADE_DURATION_MS)
                        .setListener(
                            object : AnimatorListenerAdapter() {
                                override fun onAnimationEnd(animation: Animator) {
                                    splashOverlay.visibility = View.GONE
                                    splashOverlay.animate().setListener(null)
                                }

                                override fun onAnimationCancel(animation: Animator) {
                                    splashOverlay.visibility = View.GONE
                                    splashOverlay.animate().setListener(null)
                                }
                            },
                        )
                        .start()
                }
            }
        }
        if (Looper.myLooper() == Looper.getMainLooper()) {
            runDismiss()
        } else {
            activity.runOnUiThread(runDismiss)
        }
    }

    private fun buildErrorOverlay(): LinearLayout {
        val layout = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(COLOR_BG_DARK)
            setPadding(dp(28), dp(28), dp(28), dp(28))
            visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            )
        }

        val brandView = TextView(activity).apply {
            text = activity.getString(R.string.app_name)
            setTextColor(COLOR_AMBER)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
        }

        val titleView = TextView(activity).apply {
            text = activity.getString(R.string.error_title)
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
            setPadding(0, dp(12), 0, dp(8))
        }

        errorMessageView = TextView(activity).apply {
            text = activity.getString(R.string.error_page_failed)
            setTextColor(Color.parseColor("#CBD5E1"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, dp(20))
        }

        val retryBg = GradientDrawable().apply {
            setColor(COLOR_AMBER)
            cornerRadius = dp(12).toFloat()
        }

        val retryButton = Button(activity).apply {
            text = activity.getString(R.string.error_retry)
            isAllCaps = false
            setTextColor(COLOR_BG_DARK)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setTypeface(typeface, Typeface.BOLD)
            background = retryBg
            setPadding(dp(28), dp(12), dp(28), dp(12))
            setOnClickListener { mountWebView() }
        }

        layout.addView(brandView)
        layout.addView(titleView)
        layout.addView(errorMessageView)
        layout.addView(retryButton)
        return layout
    }

    private fun showErrorOverlay(message: String) {
        dismissSplashOverlay(immediate = true)
        errorMessageView.text = message
        errorOverlay.visibility = View.VISIBLE
    }

    private fun hideErrorOverlay() {
        errorOverlay.visibility = View.GONE
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            activity.resources.displayMetrics,
        ).toInt()
    }

    companion object {
        const val APP_DOMAIN = "codeandcafe.com"
        const val MOBILE_PATH_PREFIX = "/_mobile/"
        const val ENTRY_URL = "https://codeandcafe.com/_mobile/index.html"
        const val BRIDGE_NAME = "AndroidBridge"

        const val WEBRTC_RESOURCE_AUDIO_CAPTURE = "android.webkit.resource.AUDIO_CAPTURE"
        const val WEBRTC_RESOURCE_VIDEO_CAPTURE = "android.webkit.resource.VIDEO_CAPTURE"

        const val COLOR_BG_DARK = 0xFF07080C.toInt()
        const val COLOR_BG_LIGHT = 0xFFF2F2F7.toInt()
        const val COLOR_AMBER = 0xFFD9823B.toInt()

        const val MIN_VISIBLE_KEYBOARD_HEIGHT_DP = 120
        const val MIN_PERSIST_KEYBOARD_HEIGHT_DP = 160
        const val MIN_CLAMPED_KEYBOARD_HEIGHT_DP = SecurePrefsVault.MIN_PERSISTED_KEYBOARD_HEIGHT_DP
        const val MAX_CLAMPED_KEYBOARD_HEIGHT_DP = SecurePrefsVault.MAX_PERSISTED_KEYBOARD_HEIGHT_DP

        private const val SERVICE_STATUS_SYNC_DELAY_MS = 250L
        const val SPLASH_FAILSAFE_TIMEOUT_MS = 3000L
        const val SPLASH_FADE_DURATION_MS = 160L
        const val INITIAL_INSETS_WAIT_FAILSAFE_MS = 150L
        const val SPLASH_WORDMARK_LETTER_SPACING = 0f
        const val SPLASH_TEXT_HORIZONTAL_PADDING_DP = 8
        const val CANONICAL_APP_NAME = "Code & Cafe"
        const val CANONICAL_SPLASH_TAGLINE = "Brewing Ideas. Building Futures."

        internal fun findBrandAmpersandIndex(brandText: String): Int {
            return brandText.indexOf('&')
        }

        internal fun shouldClearWebViewFocusOnKeyboardHide(keepCaretFocus: Boolean): Boolean {
            return !keepCaretFocus
        }

        internal fun resolveSafeAreaInsetsDp(
            topPx: Int,
            bottomPx: Int,
            density: Float,
            imeVisible: Boolean,
        ): Pair<Int, Int> {
            val safeDensity = if (density.isFinite() && density > 0f) density else 1f
            val topDp = ceil(topPx.coerceAtLeast(0) / safeDensity).toInt().coerceAtLeast(0)
            val bottomDp = if (imeVisible) {
                0
            } else {
                ceil(bottomPx.coerceAtLeast(0) / safeDensity).toInt().coerceAtLeast(0)
            }
            return topDp to bottomDp
        }

        internal fun shouldDeferInitialWebViewMount(
            sdkInt: Int,
            initialTopDp: Int,
            initialBottomDp: Int,
        ): Boolean {
            return sdkInt >= Build.VERSION_CODES.R && initialTopDp <= 0 && initialBottomDp <= 0
        }

        internal data class KeyboardMetricsSnapshot(
            val liveHeightDp: Int,
            val effectiveHeightDp: Int,
            val visible: Boolean,
            val measured: Boolean,
            val shouldPersistDp: Int?,
        )

        internal fun computeKeyboardMetrics(
            imeBottomPx: Int,
            navBottomPx: Int,
            density: Float,
            imeTypeVisible: Boolean,
            persistedHeightDp: Int,
        ): KeyboardMetricsSnapshot {
            val safeDensity = if (density.isFinite() && density > 0f) density else 1f
            val keyboardPx = maxOf(0, imeBottomPx - navBottomPx)
            val liveHeightDp = (keyboardPx / safeDensity).roundToInt().coerceAtLeast(0)
            val visible = imeTypeVisible && liveHeightDp >= MIN_VISIBLE_KEYBOARD_HEIGHT_DP

            val normalizedPersisted =
                if (persistedHeightDp in MIN_CLAMPED_KEYBOARD_HEIGHT_DP..MAX_CLAMPED_KEYBOARD_HEIGHT_DP) {
                    persistedHeightDp
                } else {
                    0
                }

            val shouldPersistDp = if (visible && liveHeightDp >= MIN_PERSIST_KEYBOARD_HEIGHT_DP) {
                liveHeightDp.coerceIn(
                    MIN_CLAMPED_KEYBOARD_HEIGHT_DP,
                    MAX_CLAMPED_KEYBOARD_HEIGHT_DP,
                )
            } else {
                null
            }

            val effectiveHeightDp = shouldPersistDp ?: normalizedPersisted
            val measured = effectiveHeightDp > 0

            return KeyboardMetricsSnapshot(
                liveHeightDp = liveHeightDp,
                effectiveHeightDp = effectiveHeightDp,
                visible = visible,
                measured = measured,
                shouldPersistDp = shouldPersistDp,
            )
        }

        internal fun buildKeyboardMetricsJs(
            effectiveHeightDp: Int,
            visible: Boolean,
            measured: Boolean,
        ): String {
            val safeDp = effectiveHeightDp.coerceAtLeast(0)
            val jsVisible = if (visible) "true" else "false"
            val jsMeasured = if (measured) "true" else "false"
            val cssPropStatement = if (safeDp > 0) {
                "document.documentElement.style.setProperty('--cnc-keyboard-height','${safeDp}px');"
            } else {
                "document.documentElement.style.removeProperty('--cnc-keyboard-height');"
            }
            return "(function(){" +
                "try{" +
                "if(document&&document.documentElement&&document.documentElement.style){" +
                cssPropStatement +
                "}" +
                "window.__CNC_KEYBOARD_HEIGHT_DP__=$safeDp;" +
                "window.dispatchEvent(new CustomEvent('cnc-keyboard-metrics',{detail:{heightDp:$safeDp,visible:$jsVisible,measured:$jsMeasured}}));" +
                "}catch(_e){}" +
                "})()"
        }

        internal fun isTrustedCallOrigin(scheme: String?, host: String?, isBubble: Boolean): Boolean {
            if (isBubble) return false
            return scheme.equals("https", ignoreCase = true) &&
                host.equals(APP_DOMAIN, ignoreCase = true)
        }

        internal fun isTrustedCallOrigin(origin: Uri?, isBubble: Boolean): Boolean {
            if (origin == null) return false
            return isTrustedCallOrigin(origin.scheme, origin.host, isBubble)
        }

        internal fun filterKnownWebRtcResources(requestedResources: Array<String>?): List<String> {
            if (requestedResources.isNullOrEmpty()) return emptyList()
            return requestedResources.distinct().filter { resource ->
                resource == WEBRTC_RESOURCE_AUDIO_CAPTURE ||
                    resource == WEBRTC_RESOURCE_VIDEO_CAPTURE
            }
        }

        internal fun filterGrantableWebRtcResources(
            requestedResources: Array<String>?,
            hasMicrophonePermission: Boolean,
            hasCameraPermission: Boolean,
        ): List<String> {
            if (requestedResources.isNullOrEmpty()) return emptyList()
            return requestedResources.distinct().filter { resource ->
                when (resource) {
                    WEBRTC_RESOURCE_AUDIO_CAPTURE -> hasMicrophonePermission
                    WEBRTC_RESOURCE_VIDEO_CAPTURE -> hasCameraPermission
                    else -> false
                }
            }
        }
    }
}
