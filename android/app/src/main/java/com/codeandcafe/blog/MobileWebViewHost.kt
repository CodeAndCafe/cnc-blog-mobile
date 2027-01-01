package com.codeandcafe.blog

import android.annotation.SuppressLint
import android.content.res.Configuration
import android.graphics.Bitmap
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
    private val getCallPictureInPictureSupported: () -> Boolean = { false },
    private val onEnterCallPictureInPicture: () -> Boolean = { false },
    private val onSetCallSurfaceState: (CallSurfaceState) -> Boolean = { false },
    private val onCheckAppUpdate: () -> Boolean = { false },
    private val onStartAppUpdate: () -> Boolean = { false },
    private val onSnoozeAppUpdate: () -> Boolean = { false },
    private val onWebReadyExtra: () -> Unit = {},
    private val onSignedIn: () -> Unit = {},
    private val onPickAndUploadFile: (String) -> Boolean = { false },
    private val onStageMediaPick: (String) -> Boolean = { false },
    private val onUploadStagedMedia: (String) -> Boolean = { false },
    private val onCancelUpload: (String) -> Boolean = { false },
    private val onDiscardStagedMedia: (String) -> Boolean = { false },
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

    private var insetsController: WebViewInsetsController? = null

    @Volatile
    private var currentKeyboardVisible: Boolean = false

    @Volatile
    private var currentLiveKeyboardHeightDp: Int = 0

    @Volatile
    private var currentKeyboardAnimating: Boolean = false

    @Volatile
    private var currentSlotStateJson: String? = null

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
     * Installs the unified [WebViewInsetsController] (system bars, API < 30 baseline tracking,
     * and per-frame [WindowInsetsAnimationCompat] IME streaming) for either [MainActivity] or
     * [BubbleChatActivity].
     */
    internal fun installInsets(
        enableEdgeToEdgeOnApi30Plus: Boolean,
        initialSafeAreaTopDp: Int = 0,
        initialSafeAreaBottomDp: Int = 0,
        onFirstEdgeToEdgeInsets: (() -> Unit)? = null,
    ): WebViewInsetsController {
        val controller = WebViewInsetsController(
            activity = activity,
            rootContainer = rootContainer,
            enableEdgeToEdgeOnApi30Plus = enableEdgeToEdgeOnApi30Plus,
            onSafeAreaUpdated = { topDp, bottomDp ->
                if (eventDispatcher.pageFinished) {
                    eventDispatcher.dispatchSafeAreaInsets(topDp, bottomDp)
                }
            },
            onImeUpdated = { imeBottomDp, liveHeightDp, imeVisible, animating, progress ->
                currentLiveKeyboardHeightDp = liveHeightDp
                currentKeyboardAnimating = animating
                if (eventDispatcher.pageFinished) {
                    eventDispatcher.dispatchImeInsets(
                        imeBottomDp = imeBottomDp,
                        imeVisible = imeVisible,
                        liveHeightDp = liveHeightDp,
                        animating = animating,
                        progress = progress,
                    )
                }
            },
            onWindowInsetsUpdated = { windowInsets, isEdgeToEdge, closedBottomInsetPx, animating, progress ->
                onWindowInsetsUpdated(
                    windowInsets = windowInsets,
                    isEdgeToEdge = isEdgeToEdge,
                    closedBottomInsetPx = closedBottomInsetPx,
                    animating = animating,
                    progress = progress,
                )
            },
            onFirstEdgeToEdgeInsets = onFirstEdgeToEdgeInsets,
        )
        controller.seedInitialSafeArea(initialSafeAreaTopDp, initialSafeAreaBottomDp)
        insetsController = controller
        controller.install()
        return controller
    }

    /**
     * Installs system-window insets and IME animation forwarding for embedded
     * Android 11+ native [BubbleChatActivity] windows via the shared [WebViewInsetsController].
     */
    fun installBubbleInsets() {
        installInsets(enableEdgeToEdgeOnApi30Plus = false)
    }

    fun getSafeAreaTopDp(): Int = insetsController?.getSafeAreaTopDp() ?: getSafeAreaTop()

    fun getSafeAreaBottomDp(): Int = insetsController?.getSafeAreaBottomDp() ?: getSafeAreaBottom()

    fun dispatchSafeAreaInsets(topDp: Int, bottomDp: Int) =
        eventDispatcher.dispatchSafeAreaInsets(topDp, bottomDp)

    fun dispatchImeInsets(
        imeBottomDp: Int,
        imeVisible: Boolean,
        liveHeightDp: Int = imeBottomDp,
        animating: Boolean = false,
        progress: Float = if (imeVisible) 1f else 0f,
    ) = eventDispatcher.dispatchImeInsets(
        imeBottomDp = imeBottomDp,
        imeVisible = imeVisible,
        liveHeightDp = liveHeightDp,
        animating = animating,
        progress = progress,
    )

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

    fun dispatchCallControl(control: String): Boolean = eventDispatcher.dispatchCallControl(control)

    fun dispatchPictureInPicture(active: Boolean) = eventDispatcher.dispatchPictureInPicture(active)

    fun dispatchAppUpdate(updateJson: String) = eventDispatcher.dispatchAppUpdate(updateJson)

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

    fun dispatchStagedMediaResult(payloadJson: String) =
        eventDispatcher.dispatchStagedMediaResult(payloadJson)

    fun dispatchUploadProgress(payloadJson: String) =
        eventDispatcher.dispatchUploadProgress(payloadJson)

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

    fun getLiveKeyboardHeightDp(): Int {
        return currentLiveKeyboardHeightDp
    }

    fun isKeyboardVisible(): Boolean {
        return currentKeyboardVisible
    }

    fun setKeyboardSlotState(payloadJson: String): Boolean {
        currentSlotStateJson = payloadJson
        return true
    }

    fun hideKeyboard(clearWebViewFocus: Boolean = true): Boolean {
        return WebViewThemeAndIntentsHelper.hideKeyboard(
            activity = activity,
            rootContainerProvider = { if (::rootContainer.isInitialized) rootContainer else null },
            webViewProvider = { webView },
            clearWebViewFocus = clearWebViewFocus,
        )
    }

    fun onWindowInsetsUpdated(
        windowInsets: WindowInsetsCompat,
        isEdgeToEdge: Boolean = insetsController?.isEdgeToEdgeMode() ?: !isBubble,
        closedBottomInsetPx: Int = insetsController?.getClosedBottomInsetPx() ?: 0,
        animating: Boolean = false,
        progress: Float = if (currentKeyboardVisible) 1f else 0f,
    ) {
        val imeBottomPx = windowInsets.getInsets(WindowInsetsCompat.Type.ime()).bottom
        val navBottomPx = windowInsets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom
        val imeTypeVisible = if (isEdgeToEdge) {
            windowInsets.isVisible(WindowInsetsCompat.Type.ime())
        } else {
            windowInsets.isVisible(WindowInsetsCompat.Type.ime()) || imeBottomPx > 0
        }
        val density = activity.resources.displayMetrics.density
        val persistedDp = vault.getLastKeyboardHeightDp()

        val snapshot = computeKeyboardMetrics(
            imeBottomPx = imeBottomPx,
            navBottomPx = navBottomPx,
            density = density,
            imeTypeVisible = imeTypeVisible,
            persistedHeightDp = persistedDp,
            isEdgeToEdge = isEdgeToEdge,
            closedBottomInsetPx = closedBottomInsetPx,
        )

        // Persist full keyboard height only when not mid-animation so intermediate frames
        // never clobber the settled keyboard height.
        if (!animating && snapshot.shouldPersistDp != null && snapshot.shouldPersistDp != persistedDp) {
            vault.setLastKeyboardHeightDp(snapshot.shouldPersistDp)
        }
        currentKeyboardVisible = snapshot.visible || (animating && snapshot.liveHeightDp > 0)
        currentLiveKeyboardHeightDp = if (currentKeyboardVisible) snapshot.liveHeightDp else 0
        currentKeyboardAnimating = animating

        if (eventDispatcher.pageFinished) {
            eventDispatcher.dispatchKeyboardMetrics(
                effectiveHeightDp = snapshot.effectiveHeightDp,
                visible = currentKeyboardVisible,
                measured = snapshot.measured,
                force = false,
                liveHeightDp = currentLiveKeyboardHeightDp,
                animating = animating,
                progress = progress,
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
            liveHeightDp = currentLiveKeyboardHeightDp,
            animating = currentKeyboardAnimating,
            progress = if (currentKeyboardVisible) 1f else 0f,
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
            readCallPictureInPictureSupported = getCallPictureInPictureSupported,
            onEnterCallPictureInPicture = onEnterCallPictureInPicture,
            onSetCallSurfaceState = onSetCallSurfaceState,
            onCheckAppUpdate = onCheckAppUpdate,
            onStartAppUpdate = onStartAppUpdate,
            onSnoozeAppUpdate = onSnoozeAppUpdate,
            onPickAndUploadFile = onPickAndUploadFile,
            onStageMediaPick = onStageMediaPick,
            onUploadStagedMedia = onUploadStagedMedia,
            onCancelUpload = onCancelUpload,
            onDiscardStagedMedia = onDiscardStagedMedia,
            onDownloadFile = { requestJson -> handleDownloadFile(requestJson) },
            readKeyboardHeightDp = { getPersistedKeyboardHeightDp() },
            readLiveKeyboardHeightDp = { getLiveKeyboardHeightDp() },
            readKeyboardVisible = { isKeyboardVisible() },
            onSetKeyboardSlotState = { payloadJson -> setKeyboardSlotState(payloadJson) },
            onHideKeyboard = { hideKeyboard(clearWebViewFocus = true) },
            onHideKeyboardKeepingFocus = { hideKeyboard(clearWebViewFocus = false) },
            hasNativeSplash = true,
            readNativeSplashVisible = { overlaysController.isSplashVisible() },
            onWebReady = {
                dismissSplashOverlay(immediate = false)
                activity.runOnUiThread { onWebReadyExtra() }
            },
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

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                if (WebViewThemeAndIntentsHelper.shouldShowSplashOnPageStarted(url)) {
                    val isLight = resolveEffectiveTheme(vault.getThemePreference()) == "light"
                    val bgColor = WebViewThemeAndIntentsHelper.resolvePresetCanvasColor(isLight, vault.getThemePreset())
                    view?.setBackgroundColor(bgColor)
                    overlaysController.updateSplashTheme(isLight, bgColor)
                    overlaysController.showSplashOverlay()
                    eventDispatcher.onWebViewReset()
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                eventDispatcher.onPageFinished(
                    pushKeyboardMetrics = { pushCurrentKeyboardMetrics(force = true) },
                    restoreBubbleIme = {
                        val ctrl = insetsController
                        if (ctrl != null) {
                            if (ctrl.isEdgeToEdgeMode()) {
                                eventDispatcher.dispatchSafeAreaInsets(
                                    ctrl.getSafeAreaTopDp(),
                                    ctrl.getSafeAreaBottomDp(),
                                )
                            }
                            if (ctrl.isImeVisible() || ctrl.getImeBottomDp() > 0) {
                                eventDispatcher.dispatchImeInsets(
                                    imeBottomDp = ctrl.getImeBottomDp(),
                                    imeVisible = ctrl.isImeVisible(),
                                    liveHeightDp = ctrl.getLiveKeyboardHeightDp(),
                                    animating = ctrl.isImeAnimating(),
                                )
                            }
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
            ActiveCallService.stop(activity)
        } else {
            ChatBubbleSseService.startServiceIfEligible(activity)
            activity.runOnUiThread { onSignedIn() }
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
        const val SPLASH_FAILSAFE_TIMEOUT_MS = 4500L
        const val SPLASH_FADE_DURATION_MS = 160L
        const val INITIAL_INSETS_WAIT_FAILSAFE_MS = 60L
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
            isEdgeToEdge: Boolean = true,
            closedBottomInsetPx: Int = 0,
        ): KeyboardMetricsSnapshot {
            return WebViewKeyboardMetricsHelper.computeKeyboardMetrics(
                imeBottomPx = imeBottomPx,
                navBottomPx = navBottomPx,
                density = density,
                imeTypeVisible = imeTypeVisible,
                persistedHeightDp = persistedHeightDp,
                isEdgeToEdge = isEdgeToEdge,
                closedBottomInsetPx = closedBottomInsetPx,
            )
        }

        internal fun resolveSubtractedBottomPx(
            isEdgeToEdge: Boolean,
            navBottomPx: Int,
            closedBottomInsetPx: Int,
        ): Int {
            return WebViewKeyboardMetricsHelper.resolveSubtractedBottomPx(
                isEdgeToEdge = isEdgeToEdge,
                navBottomPx = navBottomPx,
                closedBottomInsetPx = closedBottomInsetPx,
            )
        }

        internal fun computeRootPaddingBottomPx(
            isEdgeToEdge: Boolean,
            imeBottomPx: Int,
            imeVisible: Boolean,
            closedBottomInsetPx: Int,
            isImeAnimating: Boolean,
        ): Int {
            return WebViewKeyboardMetricsHelper.computeRootPaddingBottomPx(
                isEdgeToEdge = isEdgeToEdge,
                imeBottomPx = imeBottomPx,
                imeVisible = imeVisible,
                closedBottomInsetPx = closedBottomInsetPx,
                isImeAnimating = isImeAnimating,
            )
        }

        internal fun computeKeyboardSlotState(
            liveImeHeightDp: Int,
            trayHeightDp: Int,
            trayOpen: Boolean,
        ): WebViewKeyboardMetricsHelper.KeyboardSlotMetrics {
            return WebViewKeyboardMetricsHelper.computeKeyboardSlotState(
                liveImeHeightDp = liveImeHeightDp,
                trayHeightDp = trayHeightDp,
                trayOpen = trayOpen,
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

        internal fun buildKeyboardMetricsJs(
            effectiveHeightDp: Int,
            liveHeightDp: Int,
            visible: Boolean,
            measured: Boolean,
            animating: Boolean,
            progress: Float,
        ): String {
            return WebViewKeyboardMetricsHelper.buildKeyboardMetricsJs(
                effectiveHeightDp = effectiveHeightDp,
                liveHeightDp = liveHeightDp,
                visible = visible,
                measured = measured,
                animating = animating,
                progress = progress,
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
