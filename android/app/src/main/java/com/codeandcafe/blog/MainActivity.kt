package com.codeandcafe.blog

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsAnimationCompat
import androidx.core.view.WindowInsetsCompat
import java.lang.ref.WeakReference

class MainActivity : AppCompatActivity() {

    private lateinit var vault: SecurePrefsVault
    private lateinit var bubbleManager: ChatBubbleManager
    private lateinit var callAudioManager: CallAudioManager
    private lateinit var callNotificationManager: CallNotificationManager
    private lateinit var webViewHost: MobileWebViewHost
    private lateinit var ssoDialogController: RauthySsoDialogController
    private lateinit var filePickerController: ActivityFilePickerController

    @Volatile
    private var initialConversationId: String? = null

    @Volatile
    private var isActivityResumed: Boolean = false

    @Volatile
    private var currentSafeAreaTopDp: Int = 0

    @Volatile
    private var currentSafeAreaBottomDp: Int = 0

    @Volatile
    private var currentImeBottomDp: Int = 0

    @Volatile
    private var currentImeVisible: Boolean = false

    @Volatile
    private var hasRequestedNotificationOnce: Boolean = false

    @Volatile
    private var isCallSessionActive: Boolean = false

    @Volatile
    private var isRequestingCallPermissions: Boolean = false

    @Volatile
    private var initialWebViewMounted: Boolean = false

    private var pendingInitialMountRunnable: Runnable? = null
    private var pendingInitialCallActionJson: String? = null

    private val backPressedCallback = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            if (!webViewHost.dispatchAndroidBack()) {
                isEnabled = false
                onBackPressedDispatcher.onBackPressed()
            }
        }
    }

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { _ ->
        webViewHost.dispatchBubbleStatusChanged(bubbleManager.getBubbleStatus().toJsonString())
    }

    private val callPermissionsLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { _ ->
        isRequestingCallPermissions = false
        webViewHost.dispatchCallPermissionsResult(readCallPermissionsStatus().toJsonString())
    }

    private val bridgeFilePickerLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        if (::filePickerController.isInitialized) {
            filePickerController.handleBridgeFilesPicked(result.resultCode, result.data)
        }
    }

    private val webViewFileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument(),
    ) { uri ->
        if (::filePickerController.isInitialized) {
            filePickerController.handleWebViewFileChooserResult(uri)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        registerActiveInstance(this)

        val initialCallActionJson = CallNotificationManager.extractCallActionJson(intent)
        if (intent?.action == CallNotificationManager.ACTION_OPEN_CALL ||
            !initialCallActionJson.isNullOrBlank()
        ) {
            applyCallLockscreenFlags(true)
        }
        initialConversationId = if (initialCallActionJson.isNullOrBlank()) {
            ChatBubbleManager.extractConversationId(intent)
        } else {
            null
        }
        vault = SecurePrefsVault(this)
        applyInitialEdgeToEdgeBarStyle()
        seedInitialSafeAreaInsetsFromWindowMetrics()
        bubbleManager = ChatBubbleManager(this).apply { ensureChannel() }
        callAudioManager = CallAudioManager(this)
        callNotificationManager = CallNotificationManager(this).apply { ensureChannel() }
        if (!initialCallActionJson.isNullOrBlank()) {
            callNotificationManager.cancelIncomingCall(null)
            bubbleManager.dismissAllBubbles()
            BubbleChatActivity.finishAllActive()
        } else if (!initialConversationId.isNullOrBlank()) {
            val targetConvId = initialConversationId!!
            bubbleManager.dismissBubble(targetConvId)
            BubbleChatActivity.finishForConversation(targetConvId)
        }

        filePickerController = ActivityFilePickerController(
            activity = this,
            vaultProvider = { vault },
            webViewHostProvider = { webViewHost },
            bridgeFilePickerLauncher = bridgeFilePickerLauncher,
            webViewFileChooserLauncher = webViewFileChooserLauncher,
        )

        ssoDialogController = RauthySsoDialogController(
            activity = this,
            vault = vault,
            computeTextZoom = { config ->
                if (config != null) webViewHost.computeTextZoom(config) else webViewHost.computeTextZoom()
            },
            onSessionAuthenticated = { token, userId ->
                webViewHost.dispatchSsoSession(token, userId)
            },
        )

        webViewHost = MobileWebViewHost(
            activity = this,
            vault = vault,
            bubbleManager = bubbleManager,
            isBubble = false,
            getSafeAreaTop = { currentSafeAreaTopDp },
            getSafeAreaBottom = { currentSafeAreaBottomDp },
            getInitialConversationId = { initialConversationId },
            getIsForeground = { isActivityResumed },
            onCanGoBackChanged = { canGoBack ->
                backPressedCallback.isEnabled = canGoBack
            },
            onOpenRauthySso = { url ->
                ssoDialogController.open(url)
            },
            onRequestNotificationPermission = { requestPostNotificationsPermission() },
            onCloseBubble = { false },
            onPageFinishedExtra = {
                initialConversationId = null
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    dispatchSafeAreaInsetsToWebView(currentSafeAreaTopDp, currentSafeAreaBottomDp)
                }
                if (currentImeVisible || currentImeBottomDp > 0) {
                    dispatchImeInsetsToWebView(currentImeBottomDp, currentImeVisible)
                }
            },
            getCallPermissions = { readCallPermissionsStatus() },
            onRequestCallPermissions = { requireCamera ->
                requestCallPermissions(requireCamera)
            },
            onSetCallAudioMode = { active, speakerOn ->
                val wasActive = isCallSessionActive
                isCallSessionActive = active
                if (active) {
                    callNotificationManager.cancelIncomingCall(null)
                    callNotificationManager.showOngoingCall(
                        title = null,
                        isVideo = speakerOn,
                    )
                } else {
                    callNotificationManager.cancelOngoingCall()
                    if (wasActive) {
                        runOnUiThread {
                            if (!isFinishing && !isDestroyed) {
                                applyCallLockscreenFlags(false)
                            }
                        }
                    }
                }
                callAudioManager.setCallAudioMode(active, speakerOn)
            },
            onSetSpeakerphone = { enabled ->
                callAudioManager.setSpeakerphone(enabled)
            },
            onSetKeepScreenOn = { enabled ->
                setKeepScreenOn(enabled)
            },
            onSetIncomingCallAlert = { active ->
                callAudioManager.setIncomingCallAlert(active)
            },
            onOpenCallInMainApp = { payloadJson ->
                if (payloadJson.isBlank() || isFinishing || isDestroyed) {
                    false
                } else {
                    callNotificationManager.cancelIncomingCall(null)
                    bubbleManager.dismissAllBubbles()
                    BubbleChatActivity.finishAllActive()
                    webViewHost.dispatchCallAction(payloadJson)
                    true
                }
            },
            onPickAndUploadFile = { requestJson ->
                filePickerController.startPickAndUploadFile(requestJson)
            },
            onShowFileChooser = { callback, mimeTypes ->
                filePickerController.launchWebViewFileChooser(callback, mimeTypes)
            },
        )

        val rootContainer = webViewHost.installRootViews()
        installEdgeToEdgeInsets(rootContainer)
        onBackPressedDispatcher.addCallback(this, backPressedCallback)
        pendingInitialCallActionJson = initialCallActionJson
        if (MobileWebViewHost.shouldDeferInitialWebViewMount(
                Build.VERSION.SDK_INT,
                currentSafeAreaTopDp,
                currentSafeAreaBottomDp,
            )
        ) {
            val failsafeMount = Runnable {
                mountInitialWebViewOnce()
            }
            pendingInitialMountRunnable = failsafeMount
            rootContainer.postDelayed(
                failsafeMount,
                MobileWebViewHost.INITIAL_INSETS_WAIT_FAILSAFE_MS,
            )
        } else {
            mountInitialWebViewOnce()
        }
    }

    private fun applyInitialEdgeToEdgeBarStyle() {
        val pref = vault.getThemePreference()
        val isLight = when (pref) {
            "light" -> true
            "dark" -> false
            else -> {
                val nightModeFlags =
                    resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
                nightModeFlags != Configuration.UI_MODE_NIGHT_YES
            }
        }
        val barStyle = if (isLight) {
            SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
        } else {
            SystemBarStyle.dark(Color.TRANSPARENT)
        }
        try {
            enableEdgeToEdge(
                statusBarStyle = barStyle,
                navigationBarStyle = barStyle,
            )
        } catch (_: Throwable) {
            // Fall back to default edge-to-edge configuration if OEM window rejects update.
        }
    }

    private fun seedInitialSafeAreaInsetsFromWindowMetrics() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            return
        }
        try {
            val metricsInsets = windowManager.currentWindowMetrics.windowInsets
            val compatInsets = WindowInsetsCompat.toWindowInsetsCompat(metricsInsets)
            val systemBars = compatInsets.getInsets(WindowInsetsCompat.Type.systemBars())
            val displayCutout = compatInsets.getInsets(WindowInsetsCompat.Type.displayCutout())
            val topPx = maxOf(systemBars.top, displayCutout.top)
            val bottomPx = maxOf(systemBars.bottom, displayCutout.bottom)
            val density = resources.displayMetrics.density
            val (topDp, bottomDp) = MobileWebViewHost.resolveSafeAreaInsetsDp(
                topPx = topPx,
                bottomPx = bottomPx,
                density = density,
                imeVisible = false,
            )
            currentSafeAreaTopDp = topDp
            currentSafeAreaBottomDp = bottomDp
        } catch (_: Throwable) {
            // Ignore when currentWindowMetrics is unavailable; OnApplyWindowInsetsListener will populate.
        }
    }

    private fun mountInitialWebViewOnce() {
        if (initialWebViewMounted || isFinishing || isDestroyed) {
            return
        }
        initialWebViewMounted = true
        pendingInitialMountRunnable?.let { runnable ->
            pendingInitialMountRunnable = null
            webViewHost.rootContainer.removeCallbacks(runnable)
        }
        webViewHost.mountWebView()
        val queuedCallAction = pendingInitialCallActionJson
        pendingInitialCallActionJson = null
        if (!queuedCallAction.isNullOrBlank()) {
            webViewHost.dispatchCallAction(queuedCallAction)
        }
    }

    private fun installEdgeToEdgeInsets(rootContainer: View) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.isStatusBarContrastEnforced = false
            window.isNavigationBarContrastEnforced = false
        } else {
            WindowCompat.setDecorFitsSystemWindows(window, true)
        }

        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, windowInsets ->
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val systemBars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars())
                val displayCutout = windowInsets.getInsets(WindowInsetsCompat.Type.displayCutout())
                val imeInsets = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
                val imeVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime())

                val sideLeft = maxOf(systemBars.left, displayCutout.left)
                val sideRight = maxOf(systemBars.right, displayCutout.right)
                val topPx = maxOf(systemBars.top, displayCutout.top)
                val navBarBottomPx = maxOf(systemBars.bottom, displayCutout.bottom)

                // Keep top & navigation bar truly edge-to-edge so Liquid Glass chrome floats over
                // the live canvas behind transparent system bars. Pad only side cutouts and active IME.
                view.setPadding(sideLeft, 0, sideRight, if (imeVisible) imeInsets.bottom else 0)

                val density = resources.displayMetrics.density
                val (topDp, bottomDp) = MobileWebViewHost.resolveSafeAreaInsetsDp(
                    topPx = topPx,
                    bottomPx = navBarBottomPx,
                    density = density,
                    imeVisible = imeVisible,
                )

                val changed = topDp != currentSafeAreaTopDp || bottomDp != currentSafeAreaBottomDp
                currentSafeAreaTopDp = topDp
                currentSafeAreaBottomDp = bottomDp
                if (!initialWebViewMounted) {
                    mountInitialWebViewOnce()
                } else if (changed) {
                    dispatchSafeAreaInsetsToWebView(topDp, bottomDp)
                }

                val imeBottomDp = webViewHost.computeImeBottomDp(imeInsets.bottom, imeVisible)
                val imeChanged = imeBottomDp != currentImeBottomDp || imeVisible != currentImeVisible
                currentImeBottomDp = imeBottomDp
                currentImeVisible = imeVisible
                if (imeChanged) {
                    dispatchImeInsetsToWebView(imeBottomDp, imeVisible)
                    view.post {
                        dispatchImeInsetsToWebView(currentImeBottomDp, currentImeVisible)
                    }
                }
                webViewHost.onWindowInsetsUpdated(windowInsets)
            } else {
                val insets = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() or
                        WindowInsetsCompat.Type.displayCutout() or
                        WindowInsetsCompat.Type.ime(),
                )
                view.setPadding(insets.left, insets.top, insets.right, insets.bottom)
                currentSafeAreaTopDp = 0
                currentSafeAreaBottomDp = 0

                val imeInsets = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
                val imeVisible =
                    windowInsets.isVisible(WindowInsetsCompat.Type.ime()) || imeInsets.bottom > 0
                val imeBottomDp = webViewHost.computeImeBottomDp(imeInsets.bottom, imeVisible)
                val imeChanged = imeBottomDp != currentImeBottomDp || imeVisible != currentImeVisible
                currentImeBottomDp = imeBottomDp
                currentImeVisible = imeVisible
                if (imeChanged) {
                    dispatchImeInsetsToWebView(imeBottomDp, imeVisible)
                    view.post {
                        dispatchImeInsetsToWebView(currentImeBottomDp, currentImeVisible)
                    }
                }
                webViewHost.onWindowInsetsUpdated(windowInsets)
            }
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
                        val imeBottomDp = webViewHost.computeImeBottomDp(imeInsets.bottom, imeVisible)
                        currentImeBottomDp = imeBottomDp
                        currentImeVisible = imeVisible
                        dispatchImeInsetsToWebView(imeBottomDp, imeVisible)
                        webViewHost.onWindowInsetsUpdated(rootInsets)
                    }
                }
            },
        )
        ViewCompat.requestApplyInsets(rootContainer)
    }

    private fun dispatchSafeAreaInsetsToWebView(topDp: Int, bottomDp: Int) {
        val safeTop = topDp.coerceAtLeast(0)
        val safeBottom = bottomDp.coerceAtLeast(0)
        webViewHost.webView?.evaluateJavascript(
            "window.__cncSafeAreaInsets && window.__cncSafeAreaInsets($safeTop, $safeBottom)",
            null,
        )
    }

    private fun dispatchImeInsetsToWebView(imeBottomDp: Int, imeVisible: Boolean) {
        val safeImeBottom = imeBottomDp.coerceAtLeast(0)
        val jsVisible = if (imeVisible) "true" else "false"
        webViewHost.webView?.evaluateJavascript(
            "window.__cncImeInsets && window.__cncImeInsets($safeImeBottom, $jsVisible)",
            null,
        )
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val callActionJson = CallNotificationManager.extractCallActionJson(intent)
        if (intent.action == CallNotificationManager.ACTION_OPEN_CALL ||
            !callActionJson.isNullOrBlank()
        ) {
            applyCallLockscreenFlags(true)
        }
        if (!callActionJson.isNullOrBlank()) {
            callNotificationManager.cancelIncomingCall(null)
            bubbleManager.dismissAllBubbles()
            BubbleChatActivity.finishAllActive()
            webViewHost.dispatchCallAction(callActionJson)
            return
        }
        val conversationId = ChatBubbleManager.extractConversationId(intent)
        if (!conversationId.isNullOrBlank()) {
            bubbleManager.dismissBubble(conversationId)
            BubbleChatActivity.finishForConversation(conversationId)
            if (webViewHost.webView == null) {
                initialConversationId = conversationId
            }
            webViewHost.dispatchOpenConversation(conversationId)
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        webViewHost.onConfigurationChanged(newConfig)
        if (::ssoDialogController.isInitialized) {
            ssoDialogController.onConfigurationChanged(newConfig)
        }
    }

    override fun onResume() {
        super.onResume()
        isActivityResumed = true
        callNotificationManager.cancelIncomingCall(null)
        ChatBubbleSseService.notifyMainAppForeground(this)
        if (vault.hasAuthSession()) {
            ChatBubbleSseService.startServiceIfEligible(this)
        } else if (ChatBubbleSseService.isRunning.get()) {
            ChatBubbleSseService.stopAndClear(this)
        }
        webViewHost.onResume()
        webViewHost.dispatchBubbleStatusChanged(bubbleManager.getBubbleStatus().toJsonString())
        webViewHost.dispatchActiveBubblesChanged(bubbleManager.getActiveBubbleIdsReconciledJson())
        webViewHost.dispatchAppResumed()
        webViewHost.dispatchAppForegroundChanged(true)
    }

    override fun onPause() {
        isActivityResumed = false
        ChatBubbleSseService.notifyMainAppBackground(this)
        webViewHost.dispatchAppForegroundChanged(false)
        if (shouldPauseWebView(isCallSessionActive, isRequestingCallPermissions)) {
            webViewHost.onPause()
        }
        super.onPause()
    }

    override fun onDestroy() {
        isCallSessionActive = false
        isRequestingCallPermissions = false
        unregisterActiveInstance(this)
        callAudioManager.release()
        callNotificationManager.cancelOngoingCall()
        try {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } catch (_: Throwable) {
            // Ignore teardown window errors.
        }
        if (::ssoDialogController.isInitialized) {
            ssoDialogController.dismiss()
        }
        if (::filePickerController.isInitialized) {
            filePickerController.clearPending()
        }
        pendingInitialMountRunnable?.let { runnable ->
            pendingInitialMountRunnable = null
            if (::webViewHost.isInitialized) {
                webViewHost.rootContainer.removeCallbacks(runnable)
            }
        }
        webViewHost.onDestroy()
        super.onDestroy()
    }

    private fun readCallPermissionsStatus(): CallPermissionsStatus {
        val hasCamera = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.CAMERA,
        ) == PackageManager.PERMISSION_GRANTED
        val hasMicrophone = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO,
        ) == PackageManager.PERMISSION_GRANTED
        val hasBluetoothConnect = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.BLUETOOTH_CONNECT,
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
        return CallPermissionsStatus(
            camera = hasCamera,
            microphone = hasMicrophone,
            bluetoothConnect = hasBluetoothConnect,
        )
    }

    private fun requestCallPermissions(requireCamera: Boolean): Boolean {
        if (isFinishing || isDestroyed) return false
        val current = readCallPermissionsStatus()
        val missing = buildMissingCallPermissions(
            sdkInt = Build.VERSION.SDK_INT,
            requireCamera = requireCamera,
            hasMicrophone = current.microphone,
            hasCamera = current.camera,
            hasBluetoothConnect = current.bluetoothConnect,
        )
        if (missing.isEmpty()) {
            webViewHost.dispatchCallPermissionsResult(current.toJsonString())
            return true
        }
        isRequestingCallPermissions = true
        runOnUiThread {
            if (!isFinishing && !isDestroyed) {
                try {
                    callPermissionsLauncher.launch(missing.toTypedArray())
                } catch (_: Throwable) {
                    isRequestingCallPermissions = false
                    webViewHost.dispatchCallPermissionsResult(readCallPermissionsStatus().toJsonString())
                }
            } else {
                isRequestingCallPermissions = false
            }
        }
        return true
    }

    private fun applyCallLockscreenFlags(enabled: Boolean) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                setShowWhenLocked(enabled)
                setTurnScreenOn(enabled)
            } else {
                @Suppress("DEPRECATION")
                val lockFlags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                if (enabled) {
                    window.addFlags(lockFlags)
                } else {
                    window.clearFlags(lockFlags)
                }
            }
        } catch (_: Throwable) {
            // Ignore OEM lockscreen window flag errors.
        }
    }

    private fun setKeepScreenOn(enabled: Boolean): Boolean {
        if (isFinishing || isDestroyed) return false
        runOnUiThread {
            if (!isFinishing && !isDestroyed) {
                if (enabled) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
            }
        }
        return true
    }

    private fun requestPostNotificationsPermission(): Boolean {
        if (isFinishing || isDestroyed) return false
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            if (!bubbleManager.areNotificationsEnabled()) {
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        bubbleManager.openNotificationSettings(this)
                    }
                }
            }
            webViewHost.dispatchBubbleStatusChanged(bubbleManager.getBubbleStatus().toJsonString())
            return true
        }
        if (bubbleManager.hasNotificationPermission()) {
            if (!bubbleManager.areNotificationsEnabled()) {
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        bubbleManager.openNotificationSettings(this)
                    }
                }
            }
            webViewHost.dispatchBubbleStatusChanged(bubbleManager.getBubbleStatus().toJsonString())
            return true
        }
        runOnUiThread {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !isFinishing && !isDestroyed) {
                val permanentlyDenied = hasRequestedNotificationOnce &&
                    !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)
                if (permanentlyDenied) {
                    bubbleManager.openNotificationSettings(this)
                } else {
                    hasRequestedNotificationOnce = true
                    notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                }
            }
        }
        return true
    }

    companion object {
        private val instanceLock = Any()
        private var activeInstance: WeakReference<MainActivity>? = null

        private fun registerActiveInstance(activity: MainActivity) {
            synchronized(instanceLock) {
                activeInstance = WeakReference(activity)
            }
        }

        private fun unregisterActiveInstance(activity: MainActivity) {
            synchronized(instanceLock) {
                if (activeInstance?.get() === activity) {
                    activeInstance = null
                }
            }
        }

        fun notifyBubbleOpened(conversationId: String?) {
            val host = synchronized(instanceLock) { activeInstance?.get() } ?: return
            if (host.isFinishing || host.isDestroyed) return
            host.webViewHost.dispatchCloseChatThread(conversationId)
            host.webViewHost.dispatchActiveBubblesChanged(
                host.bubbleManager.getActiveBubbleIdsReconciledJson(),
            )
        }

        fun notifyActiveBubblesChanged() {
            val host = synchronized(instanceLock) { activeInstance?.get() } ?: return
            if (host.isFinishing || host.isDestroyed) return
            host.webViewHost.dispatchActiveBubblesChanged(
                host.bubbleManager.getActiveBubbleIdsReconciledJson(),
            )
        }

        internal fun shouldPauseWebView(
            isCallSessionActive: Boolean,
            isRequestingCallPermissions: Boolean,
        ): Boolean {
            return !isCallSessionActive && !isRequestingCallPermissions
        }

        internal fun buildMissingCallPermissions(
            sdkInt: Int,
            requireCamera: Boolean,
            hasMicrophone: Boolean,
            hasCamera: Boolean,
            hasBluetoothConnect: Boolean,
        ): List<String> {
            return buildList {
                if (!hasMicrophone) {
                    add(Manifest.permission.RECORD_AUDIO)
                }
                if (requireCamera && !hasCamera) {
                    add(Manifest.permission.CAMERA)
                }
                if (sdkInt >= Build.VERSION_CODES.S && !hasBluetoothConnect) {
                    add(Manifest.permission.BLUETOOTH_CONNECT)
                }
            }
        }

        internal fun isTrustedRauthyStartUrl(rawUrl: String): Boolean =
            RauthySsoDialogController.isTrustedRauthyStartUrl(rawUrl)
    }
}
