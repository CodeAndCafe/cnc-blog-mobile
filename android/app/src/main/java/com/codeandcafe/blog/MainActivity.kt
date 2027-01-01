package com.codeandcafe.blog

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.WindowManager
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowInsetsCompat
import com.codeandcafe.blog.update.AppUpdateController
import com.codeandcafe.blog.update.AppUpdateNotifier
import java.lang.ref.WeakReference
import java.util.concurrent.atomic.AtomicBoolean

class MainActivity : AppCompatActivity() {

    private lateinit var vault: SecurePrefsVault
    private lateinit var bubbleManager: ChatBubbleManager
    private lateinit var callAudioManager: CallAudioManager
    private lateinit var callNotificationManager: CallNotificationManager
    private lateinit var webViewHost: MobileWebViewHost
    private lateinit var ssoDialogController: RauthySsoDialogController
    private lateinit var filePickerController: ActivityFilePickerController
    private lateinit var pictureInPicture: CallPictureInPictureController
    private lateinit var appUpdateController: AppUpdateController

    @Volatile
    private var initialConversationId: String? = null

    @Volatile
    private var isActivityResumed: Boolean = false

    @Volatile
    private var seededSafeAreaTopDp: Int = 0

    @Volatile
    private var seededSafeAreaBottomDp: Int = 0

    @Volatile
    private var isCallSessionActive: Boolean = false

    @Volatile
    private var isRequestingCallPermissions: Boolean = false

    @Volatile
    private var initialWebViewMounted: Boolean = false

    @Volatile
    private var callSurface = CallSurfaceState()

    private var webReady: Boolean = false
    private var manualNotificationRequestAtMs: Long = 0L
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
    ) { granted ->
        val requestedAt = manualNotificationRequestAtMs
        manualNotificationRequestAtMs = 0L
        // Android answers "denied" at once, without a dialog, when the user blocked the
        // permission earlier. Only the system settings screen can help in that case.
        if (!granted && requestedAt > 0L &&
            SystemClock.elapsedRealtime() - requestedAt < SILENT_DENIAL_MS
        ) {
            bubbleManager.openNotificationSettings(this)
        }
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
        pictureInPicture = CallPictureInPictureController(this)
        appUpdateController = AppUpdateController(
            activity = this,
            dispatchToWeb = { updateJson -> webViewHost.dispatchAppUpdate(updateJson) },
        )
        if (intent?.action == AppUpdateNotifier.ACTION_OPEN_UPDATE && savedInstanceState == null) {
            appUpdateController.onOpenRequested()
        }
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
            onBeforeLaunch = { pictureInPicture.suspendUntilResume() },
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
            getSafeAreaTop = {
                if (::webViewHost.isInitialized) webViewHost.getSafeAreaTopDp() else seededSafeAreaTopDp
            },
            getSafeAreaBottom = {
                if (::webViewHost.isInitialized) webViewHost.getSafeAreaBottomDp() else seededSafeAreaBottomDp
            },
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
                    ActiveCallService.start(this, isVideo = callSurface.isVideo)
                } else {
                    callSurface = CallSurfaceState()
                    ActiveCallService.stop(this)
                    if (wasActive) {
                        runOnUiThread {
                            if (!isFinishing && !isDestroyed) {
                                applyCallLockscreenFlags(false)
                            }
                        }
                    }
                }
                runOnUiThread { onCallActiveChanged(active) }
                callAudioManager.setCallAudioMode(active, speakerOn)
            },
            getCallPictureInPictureSupported = { pictureInPicture.isSupported() },
            onEnterCallPictureInPicture = { enterCallPictureInPicture() },
            onSetCallSurfaceState = { next -> updateCallSurface(next) },
            onCheckAppUpdate = { appUpdateController.checkNow() },
            onStartAppUpdate = { appUpdateController.startDownload() },
            onSnoozeAppUpdate = { appUpdateController.snooze() },
            onWebReadyExtra = {
                webReady = true
                appUpdateController.onWebReady()
                scheduleFirstNotificationPermissionRequest()
            },
            onSignedIn = { scheduleFirstNotificationPermissionRequest() },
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
            onStageMediaPick = { requestJson ->
                filePickerController.startStageMediaPick(requestJson)
            },
            onUploadStagedMedia = { requestJson ->
                filePickerController.startUploadStagedMedia(requestJson)
            },
            onCancelUpload = { requestJson ->
                filePickerController.cancelUpload(requestJson)
            },
            onDiscardStagedMedia = { requestJson ->
                filePickerController.discardStagedMedia(requestJson)
            },
            onShowFileChooser = { callback, mimeTypes ->
                filePickerController.launchWebViewFileChooser(callback, mimeTypes)
            },
        )

        val rootContainer = webViewHost.installRootViews()
        webViewHost.installInsets(
            enableEdgeToEdgeOnApi30Plus = true,
            initialSafeAreaTopDp = seededSafeAreaTopDp,
            initialSafeAreaBottomDp = seededSafeAreaBottomDp,
            onFirstEdgeToEdgeInsets = {
                if (!initialWebViewMounted) {
                    mountInitialWebViewOnce()
                }
            },
        )
        onBackPressedDispatcher.addCallback(this, backPressedCallback)
        pendingInitialCallActionJson = initialCallActionJson
        if (MobileWebViewHost.shouldDeferInitialWebViewMount(
                Build.VERSION.SDK_INT,
                seededSafeAreaTopDp,
                seededSafeAreaBottomDp,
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
        val initialCanvasColor = WebViewThemeAndIntentsHelper.resolvePresetCanvasColor(
            isLight,
            vault.getThemePreset(),
        )
        try {
            window.setBackgroundDrawable(ColorDrawable(initialCanvasColor))
        } catch (_: Throwable) {
            // Ignore window background errors on restricted OEM devices.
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
            val metricsInsets = WindowInsetsCompat.toWindowInsetsCompat(
                windowManager.currentWindowMetrics.windowInsets,
            )
            var systemBars = metricsInsets.getInsets(WindowInsetsCompat.Type.systemBars())
            var displayCutout = metricsInsets.getInsets(WindowInsetsCompat.Type.displayCutout())
            var topPx = maxOf(systemBars.top, displayCutout.top)
            var bottomPx = maxOf(systemBars.bottom, displayCutout.bottom)
            if (topPx == 0 && bottomPx == 0) {
                window.decorView.rootWindowInsets?.let { rawRoot ->
                    val rootCompat = WindowInsetsCompat.toWindowInsetsCompat(rawRoot)
                    systemBars = rootCompat.getInsets(WindowInsetsCompat.Type.systemBars())
                    displayCutout = rootCompat.getInsets(WindowInsetsCompat.Type.displayCutout())
                    topPx = maxOf(systemBars.top, displayCutout.top)
                    bottomPx = maxOf(systemBars.bottom, displayCutout.bottom)
                }
            }
            val density = resources.displayMetrics.density
            val (topDp, bottomDp) = MobileWebViewHost.resolveSafeAreaInsetsDp(
                topPx = topPx,
                bottomPx = bottomPx,
                density = density,
                imeVisible = false,
            )
            seededSafeAreaTopDp = topDp
            seededSafeAreaBottomDp = bottomDp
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

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.action == AppUpdateNotifier.ACTION_OPEN_UPDATE) {
            appUpdateController.onOpenRequested()
            return
        }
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
        pictureInPicture.onResume()
        if (isCallSessionActive) {
            // Renews the microphone right in case the call started while the app was not visible.
            ActiveCallService.start(this, isVideo = callSurface.isVideo)
        }
        appUpdateController.onResume()
        scheduleFirstNotificationPermissionRequest()
    }

    override fun onStart() {
        super.onStart()
        isStartedForUser.set(true)
    }

    override fun onStop() {
        isStartedForUser.set(false)
        super.onStop()
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        pictureInPicture.onUserLeaveHint()
    }

    override fun onPictureInPictureModeChanged(
        isInPictureInPictureMode: Boolean,
        newConfig: Configuration,
    ) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        if (isInPictureInPictureMode) {
            webViewHost.hideKeyboard(clearWebViewFocus = true)
        }
        webViewHost.dispatchPictureInPicture(isInPictureInPictureMode)
    }

    private fun onCallActiveChanged(active: Boolean) {
        if (isFinishing || isDestroyed) return
        pictureInPicture.onCallActiveChanged(active)
        if (!active && isInPictureInPictureMode) {
            // The call ended inside the floating window: an empty window has no purpose.
            moveTaskToBack(true)
        }
    }

    private fun updateCallSurface(next: CallSurfaceState): Boolean {
        val typeChanged = callSurface.isVideo != next.isVideo
        callSurface = next
        if (typeChanged && isCallSessionActive) {
            ActiveCallService.start(this, isVideo = next.isVideo)
        }
        runOnUiThread { pictureInPicture.onSurfaceChanged(next) }
        return true
    }

    private fun enterCallPictureInPicture(): Boolean {
        if (isFinishing || isDestroyed || !isCallSessionActive) return false
        if (!pictureInPicture.isSupported()) return false
        runOnUiThread {
            if (!pictureInPicture.isAllowed()) {
                pictureInPicture.openSettings()
            } else {
                pictureInPicture.enter()
            }
        }
        return true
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
        ActiveCallService.stop(this)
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
                pictureInPicture.suspendUntilResume()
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

    /**
     * Android 13+ blocks every notification (messages and incoming calls) until the user agrees.
     * A signed-in user is asked once, shortly after the first screen is ready.
     */
    private fun scheduleFirstNotificationPermissionRequest() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || !webReady) return
        webViewHost.rootContainer.postDelayed(
            { requestFirstNotificationPermission() },
            FIRST_PERMISSION_REQUEST_DELAY_MS,
        )
    }

    private fun requestFirstNotificationPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        if (!shouldAskNotificationPermission(
                hasSession = vault.hasAuthSession(),
                alreadyAsked = vault.wasNotificationPermissionAsked(),
                hasPermission = bubbleManager.hasNotificationPermission(),
                isResumed = isActivityResumed && !isFinishing && !isDestroyed,
                isCallBusy = isCallSessionActive || isRequestingCallPermissions,
            )
        ) {
            return
        }
        vault.markNotificationPermissionAsked()
        try {
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        } catch (_: Throwable) {
            // The account screen still offers the same permission.
        }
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
                val permanentlyDenied = vault.wasNotificationPermissionAsked() &&
                    !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)
                if (permanentlyDenied) {
                    bubbleManager.openNotificationSettings(this)
                } else {
                    vault.markNotificationPermissionAsked()
                    manualNotificationRequestAtMs = SystemClock.elapsedRealtime()
                    notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                }
            }
        }
        return true
    }

    companion object {
        private val instanceLock = Any()
        private var activeInstance: WeakReference<MainActivity>? = null
        private val isStartedForUser = AtomicBoolean(false)

        private const val SILENT_DENIAL_MS = 400L
        private const val FIRST_PERMISSION_REQUEST_DELAY_MS = 1_500L

        internal fun isVisibleToUser(): Boolean = isStartedForUser.get()

        /** Runs a floating window or notification button. False when no screen owns the call. */
        internal fun dispatchCallControl(control: String): Boolean {
            val host = synchronized(instanceLock) { activeInstance?.get() } ?: return false
            if (host.isFinishing || host.isDestroyed || !host.isCallSessionActive) return false
            return host.webViewHost.dispatchCallControl(control)
        }

        internal fun shouldAskNotificationPermission(
            hasSession: Boolean,
            alreadyAsked: Boolean,
            hasPermission: Boolean,
            isResumed: Boolean,
            isCallBusy: Boolean,
        ): Boolean = hasSession && !alreadyAsked && !hasPermission && isResumed && !isCallBusy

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
