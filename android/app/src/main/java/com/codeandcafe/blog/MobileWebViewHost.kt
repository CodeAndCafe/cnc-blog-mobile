package com.codeandcafe.blog

import android.annotation.SuppressLint
import android.content.res.Configuration
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.view.View
import android.view.ViewGroup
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
import android.widget.FrameLayout
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsAnimationCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import com.codeandcafe.blog.bridge.AndroidBridge

/**
 * Shared WebView hosting helper used by both [MainActivity] and [BubbleChatActivity].
 * Encapsulates hardened WebView configuration, offline asset loading, Liquid Glass canvas
 * theming, [AndroidBridge] binding, and lifecycle delegation to cohesive helpers.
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

    var webView: WebView? = null
        private set

    private val overlaysController = WebViewOverlaysController(
        activity = activity,
        isBubble = isBubble,
        onRetryMount = { mountWebView() },
    )

    private val eventDispatcher = WebViewEventDispatcher(
        activity = activity,
        isBubble = isBubble,
        getWebView = { webView },
        getIsForeground = getIsForeground,
    )

    private val webRtcPermissions = WebRtcPermissionController(
        activity = activity,
        isBubble = isBubble,
        getCallPermissions = getCallPermissions,
        onRequestCallPermissions = onRequestCallPermissions,
    )

    @Volatile
    private var bubbleImeBottomDp: Int = 0

    @Volatile
    private var bubbleImeVisible: Boolean = false

    @Volatile
    private var currentKeyboardVisible: Boolean = false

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

        rootContainer.addView(webViewContainer)
        overlaysController.installOverlays(rootContainer)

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
                eventDispatcher.dispatchBubbleImeInsets(imeBottomDp, imeVisible)
                view.post {
                    eventDispatcher.dispatchBubbleImeInsets(bubbleImeBottomDp, bubbleImeVisible)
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
                        eventDispatcher.dispatchBubbleImeInsets(imeBottomDp, imeVisible)
                        onWindowInsetsUpdated(rootInsets)
                    }
                }
            },
        )
        ViewCompat.requestApplyInsets(rootContainer)
    }

    @SuppressLint("SetJavaScriptEnabled")
    fun mountWebView() {
        overlaysController.hideErrorOverlay()
        destroyWebView()
        overlaysController.showSplashOverlay()

        val created = try {
            WebView(activity)
        } catch (_: Throwable) {
            overlaysController.showErrorOverlay(activity.getString(R.string.error_webview_unavailable))
            return
        }

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        created.layoutParams = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT,
        )
        created.overScrollMode = View.OVER_SCROLL_NEVER
        created.setBackgroundColor(
            WebViewThemeAndIntentsHelper.resolvePresetCanvasColor(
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

        created.addJavascriptInterface(buildAndroidBridge(), BRIDGE_NAME)
        installDownloadListener(created)
        created.webChromeClient = buildWebChromeClient()
        created.webViewClient = buildWebViewClient(assetLoader)

        eventDispatcher.onWebViewReset()
        webView = created
        webViewContainer.addView(created)
        ViewCompat.requestApplyInsets(rootContainer)
        created.loadUrl(ENTRY_URL)
    }

    fun destroyWebView() {
        overlaysController.cancelSplashFailsafe()
        webRtcPermissions.clearPendingRequest()
        val current = webView ?: return
        webView = null
        eventDispatcher.onWebViewReset()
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
        val systemTheme = WebViewThemeAndIntentsHelper.getSystemTheme(newConfig)
        val effectiveTheme = resolveEffectiveTheme(vault.getThemePreference(), newConfig)
        applyTheme(effectiveTheme, vault.getThemePreset())

        val textZoom = computeTextZoom(newConfig)
        webView?.settings?.textZoom = textZoom
        eventDispatcher.dispatchSystemThemeChanged(systemTheme)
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

    fun dispatchAndroidBack(): Boolean = eventDispatcher.dispatchAndroidBack()

    fun dispatchAppResumed() = eventDispatcher.dispatchAppResumed()

    fun dispatchAppForegroundChanged(isForeground: Boolean) =
        eventDispatcher.dispatchAppForegroundChanged(isForeground)

    fun dispatchSsoSession(token: String, userId: String) =
        eventDispatcher.dispatchSsoSession(token, userId)

    fun dispatchOpenConversation(conversationId: String) =
        eventDispatcher.dispatchOpenConversation(conversationId)

    fun dispatchCloseChatThread(conversationId: String? = null) =
        eventDispatcher.dispatchCloseChatThread(conversationId)

    fun dispatchBubbleStatusChanged(statusJson: String) =
        eventDispatcher.dispatchBubbleStatusChanged(statusJson)

    fun dispatchActiveBubblesChanged(idsJson: String) =
        eventDispatcher.dispatchActiveBubblesChanged(idsJson)

    fun dispatchCallAction(payloadJson: String) =
        eventDispatcher.dispatchCallAction(payloadJson)

    fun dispatchCallPermissionsResult(statusJson: String) {
        val cleanJson = statusJson.trim()
        if (cleanJson.isEmpty()) return
        activity.runOnUiThread {
            webRtcPermissions.resolvePendingRequest()
            eventDispatcher.dispatchCallPermissionsResultOnUiThread(cleanJson)
        }
    }

    fun dispatchFileUploadResult(payloadJson: String) =
        eventDispatcher.dispatchFileUploadResult(payloadJson)

    fun computeTextZoom(config: Configuration = activity.resources.configuration): Int {
        return WebViewThemeAndIntentsHelper.computeTextZoom(config)
    }

    fun computeImeBottomDp(imeBottomPx: Int, imeVisible: Boolean): Int {
        return WebViewKeyboardMetricsHelper.computeImeBottomDp(
            density = activity.resources.displayMetrics.density,
            imeBottomPx = imeBottomPx,
            imeVisible = imeVisible,
        )
    }

    fun getPersistedKeyboardHeightDp(): Int {
        return vault.getLastKeyboardHeightDp()
    }

    fun isKeyboardVisible(): Boolean {
        return currentKeyboardVisible
    }

    fun hideKeyboard(clearWebViewFocus: Boolean = true): Boolean {
        return WebViewThemeAndIntentsHelper.hideKeyboard(
            activity = activity,
            rootContainerProvider = { if (::rootContainer.isInitialized) rootContainer else null },
            webViewProvider = { webView },
            clearWebViewFocus = clearWebViewFocus,
        )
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

        if (eventDispatcher.pageFinished) {
            eventDispatcher.dispatchKeyboardMetrics(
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
        eventDispatcher.dispatchKeyboardMetrics(
            effectiveHeightDp = effectiveDp,
            visible = currentKeyboardVisible,
            measured = measured,
            force = force,
        )
    }

    fun dismissSplashOverlay(immediate: Boolean = false) {
        overlaysController.dismissSplashOverlay(immediate)
    }

    private fun buildAndroidBridge(): AndroidBridge {
        return AndroidBridge(
            vault = vault,
            apiBaseUrl = BuildConfig.API_BASE_URL,
            getSystemTheme = {
                WebViewThemeAndIntentsHelper.getSystemTheme(activity.resources.configuration)
            },
            getSafeAreaTop = getSafeAreaTop,
            getSafeAreaBottom = getSafeAreaBottom,
            isBubble = isBubble,
            getInitialConversationId = getInitialConversationId,
            readBubbleStatus = { bubbleManager.getBubbleStatus() },
            readActiveBubbleIds = { bubbleManager.getActiveBubbleIdsReconciled() },
            onCanGoBackChanged = { canGoBack ->
                activity.runOnUiThread { onCanGoBackChanged(canGoBack) }
            },
            onThemeChanged = { nextTheme ->
                activity.runOnUiThread { applyTheme(nextTheme, vault.getThemePreset()) }
            },
            onThemePreferenceChanged = { pref ->
                activity.runOnUiThread { applyTheme(resolveEffectiveTheme(pref), vault.getThemePreset()) }
            },
            onThemePresetChanged = { preset ->
                activity.runOnUiThread {
                    applyTheme(resolveEffectiveTheme(vault.getThemePreference()), preset)
                }
            },
            onOpenRauthySso = { url ->
                activity.runOnUiThread { onOpenRauthySso(url) }
            },
            onOpenExternalUrl = { url ->
                WebViewThemeAndIntentsHelper.openTrustedExternalUrl(activity, url)
            },
            onShareText = { title, text, url ->
                WebViewThemeAndIntentsHelper.shareTextWithChooser(activity, title, text, url)
            },
            onCopyToClipboard = { text ->
                WebViewThemeAndIntentsHelper.copyTextToClipboard(activity, text)
            },
            onRequestNotificationPermission = onRequestNotificationPermission,
            onOpenBubbleSettings = {
                if (activity.isFinishing || activity.isDestroyed) {
                    false
                } else {
                    activity.runOnUiThread { bubbleManager.openBubbleSettings(activity) }
                    true
                }
            },
            onSetSystemBubbleEnabled = { enabled -> handleSetSystemBubbleEnabled(enabled) },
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
            onAuthSessionChanged = { hasSession -> handleAuthSessionChanged(hasSession) },
            readCallPermissionsStatus = getCallPermissions,
            onRequestCallPermissions = onRequestCallPermissions,
            onSetCallAudioMode = onSetCallAudioMode,
            onSetSpeakerphone = onSetSpeakerphone,
            onSetKeepScreenOn = onSetKeepScreenOn,
            onSetIncomingCallAlert = onSetIncomingCallAlert,
            onOpenCallInMainApp = onOpenCallInMainApp,
            onPickAndUploadFile = onPickAndUploadFile,
            onDownloadFile = { requestJson -> handleDownloadFile(requestJson) },
            readKeyboardHeightDp = { getPersistedKeyboardHeightDp() },
            readKeyboardVisible = { isKeyboardVisible() },
            onHideKeyboard = { hideKeyboard(clearWebViewFocus = true) },
            onHideKeyboardKeepingFocus = { hideKeyboard(clearWebViewFocus = false) },
            hasNativeSplash = true,
            onWebReady = { dismissSplashOverlay(immediate = false) },
        )
    }

    private fun installDownloadListener(target: WebView) {
        target.setDownloadListener { url, _, contentDisposition, mimetype, _ ->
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
    }

    private fun buildWebChromeClient(): WebChromeClient {
        return object : WebChromeClient() {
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
                    webRtcPermissions.handlePermissionRequest(request)
                }
            }

            override fun onPermissionRequestCanceled(request: PermissionRequest?) {
                if (request == null) return
                activity.runOnUiThread {
                    webRtcPermissions.onPermissionRequestCanceled(request)
                }
            }
        }
    }

    private fun buildWebViewClient(assetLoader: WebViewAssetLoader): WebViewClient {
        return object : WebViewClient() {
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
                if (WebViewThemeAndIntentsHelper.isAppMobileUri(uri)) {
                    return false
                }
                if (uri.scheme.equals("https", ignoreCase = true)) {
                    WebViewThemeAndIntentsHelper.openExternalBrowser(activity, uri)
                }
                return true
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                eventDispatcher.onPageFinished(
                    pushKeyboardMetrics = { pushCurrentKeyboardMetrics(force = true) },
                    restoreBubbleIme = {
                        if (isBubble && (bubbleImeVisible || bubbleImeBottomDp > 0)) {
                            eventDispatcher.dispatchBubbleImeInsets(bubbleImeBottomDp, bubbleImeVisible)
                        }
                    },
                    onPageFinishedExtra = onPageFinishedExtra,
                )
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError,
            ) {
                if (request.isForMainFrame) {
                    overlaysController.showErrorOverlay(activity.getString(R.string.error_page_failed))
                }
            }

            override fun onReceivedHttpError(
                view: WebView,
                request: WebResourceRequest,
                errorResponse: WebResourceResponse,
            ) {
                if (request.isForMainFrame && errorResponse.statusCode >= 400) {
                    overlaysController.showErrorOverlay(activity.getString(R.string.error_page_failed))
                }
            }

            override fun onRenderProcessGone(
                view: WebView,
                detail: RenderProcessGoneDetail,
            ): Boolean {
                destroyWebView()
                overlaysController.showErrorOverlay(activity.getString(R.string.error_page_failed))
                return true
            }
        }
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

    private fun resolveEffectiveTheme(
        preference: String,
        config: Configuration = activity.resources.configuration,
    ): String {
        return WebViewThemeAndIntentsHelper.resolveEffectiveTheme(preference, config)
    }

    private fun applyTheme(theme: String, preset: String = vault.getThemePreset()) {
        val isLight = theme == "light"
        val bgColor = WebViewThemeAndIntentsHelper.resolvePresetCanvasColor(isLight, preset)
        try {
            activity.window.setBackgroundDrawable(ColorDrawable(bgColor))
        } catch (_: Throwable) {
            // Ignore window background update errors during teardown.
        }
        rootContainer.setBackgroundColor(bgColor)
        webViewContainer.setBackgroundColor(bgColor)
        webView?.setBackgroundColor(bgColor)
        overlaysController.updateSplashTheme(isLight, bgColor)

        val controller = WindowInsetsControllerCompat(activity.window, activity.window.decorView)
        controller.isAppearanceLightStatusBars = isLight
        controller.isAppearanceLightNavigationBars = isLight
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
            return WebViewKeyboardMetricsHelper.resolveSafeAreaInsetsDp(
                topPx = topPx,
                bottomPx = bottomPx,
                density = density,
                imeVisible = imeVisible,
            )
        }

        internal fun shouldDeferInitialWebViewMount(
            sdkInt: Int,
            initialTopDp: Int,
            initialBottomDp: Int,
        ): Boolean {
            return WebViewKeyboardMetricsHelper.shouldDeferInitialWebViewMount(
                sdkInt = sdkInt,
                initialTopDp = initialTopDp,
                initialBottomDp = initialBottomDp,
            )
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
            return WebViewKeyboardMetricsHelper.computeKeyboardMetrics(
                imeBottomPx = imeBottomPx,
                navBottomPx = navBottomPx,
                density = density,
                imeTypeVisible = imeTypeVisible,
                persistedHeightDp = persistedHeightDp,
            )
        }

        internal fun buildKeyboardMetricsJs(
            effectiveHeightDp: Int,
            visible: Boolean,
            measured: Boolean,
        ): String {
            return WebViewKeyboardMetricsHelper.buildKeyboardMetricsJs(
                effectiveHeightDp = effectiveHeightDp,
                visible = visible,
                measured = measured,
            )
        }

        internal fun isTrustedCallOrigin(scheme: String?, host: String?, isBubble: Boolean): Boolean {
            return WebRtcPermissionController.isTrustedCallOrigin(scheme, host, isBubble)
        }

        internal fun isTrustedCallOrigin(origin: Uri?, isBubble: Boolean): Boolean {
            return WebRtcPermissionController.isTrustedCallOrigin(origin, isBubble)
        }

        internal fun filterKnownWebRtcResources(requestedResources: Array<String>?): List<String> {
            return WebRtcPermissionController.filterKnownWebRtcResources(requestedResources)
        }

        internal fun filterGrantableWebRtcResources(
            requestedResources: Array<String>?,
            hasMicrophonePermission: Boolean,
            hasCameraPermission: Boolean,
        ): List<String> {
            return WebRtcPermissionController.filterGrantableWebRtcResources(
                requestedResources = requestedResources,
                hasMicrophonePermission = hasMicrophonePermission,
                hasCameraPermission = hasCameraPermission,
            )
        }
    }
}
