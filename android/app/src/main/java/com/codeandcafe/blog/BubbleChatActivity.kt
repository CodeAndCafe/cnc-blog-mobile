package com.codeandcafe.blog

import android.Manifest
import android.content.Intent
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import java.lang.ref.WeakReference

/**
 * Embedded Activity hosted inside Android 11+ (API 30+) Native System Chat Bubbles.
 * Shares authentication tokens & preferences with [MainActivity] via [SecurePrefsVault]
 * and renders the focused chat thread full-bounds via [MobileWebViewHost] with `isBubble = true`.
 *
 * Deliberately never pauses process-wide WebView timers so active SSE streams stay live.
 */
class BubbleChatActivity : AppCompatActivity() {

    private lateinit var vault: SecurePrefsVault
    private lateinit var bubbleManager: ChatBubbleManager
    private lateinit var webViewHost: MobileWebViewHost
    private lateinit var filePickerController: ActivityFilePickerController

    @Volatile
    private var currentConversationId: String? = null

    @Volatile
    private var isActivityResumed: Boolean = false

    @Volatile
    private var hasRequestedNotificationOnce: Boolean = false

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
        super.onCreate(savedInstanceState)
        registerInstance(this)

        currentConversationId = ChatBubbleManager.extractConversationId(intent)
        vault = SecurePrefsVault(this)
        bubbleManager = ChatBubbleManager(this).apply { ensureChannel() }

        filePickerController = ActivityFilePickerController(
            activity = this,
            vaultProvider = { vault },
            webViewHostProvider = { webViewHost },
            bridgeFilePickerLauncher = bridgeFilePickerLauncher,
            webViewFileChooserLauncher = webViewFileChooserLauncher,
        )

        webViewHost = MobileWebViewHost(
            activity = this,
            vault = vault,
            bubbleManager = bubbleManager,
            isBubble = true,
            getInitialConversationId = { currentConversationId },
            getIsForeground = { isActivityResumed },
            onCanGoBackChanged = { canGoBack ->
                backPressedCallback.isEnabled = canGoBack
            },
            onOpenRauthySso = {
                // Full SSO flow runs in MainActivity rather than inside a compact bubble window.
                val convId = currentConversationId
                if (!convId.isNullOrBlank()) {
                    bubbleManager.openConversationInMainApp(this, convId)
                } else {
                    val launchIntent = Intent(this, MainActivity::class.java).apply {
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                            Intent.FLAG_ACTIVITY_SINGLE_TOP or
                            Intent.FLAG_ACTIVITY_CLEAR_TOP
                    }
                    try {
                        startActivity(launchIntent)
                    } catch (_: Throwable) {
                        // Ignore launch failures.
                    }
                }
            },
            onRequestNotificationPermission = { requestPostNotificationsPermission() },
            onCloseBubble = {
                if (isFinishing || isDestroyed) {
                    false
                } else {
                    runOnUiThread {
                        currentConversationId?.takeIf { it.isNotBlank() }?.let { convId ->
                            bubbleManager.dismissBubble(convId)
                        }
                        if (!isFinishing && !isDestroyed) {
                            finish()
                        }
                    }
                    true
                }
            },
            onOpenCallInMainApp = { payloadJson ->
                if (payloadJson.isBlank() || isFinishing || isDestroyed) {
                    false
                } else {
                    runOnUiThread {
                        bubbleManager.dismissAllBubbles()
                        BubbleChatActivity.finishAllActive()
                        CallNotificationManager.openCallInMainApp(this, payloadJson)
                        if (!isFinishing && !isDestroyed) {
                            finish()
                        }
                    }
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

        webViewHost.installRootViews()
        webViewHost.installBubbleInsets()
        onBackPressedDispatcher.addCallback(this, backPressedCallback)
        webViewHost.mountWebView()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val nextConversationId = ChatBubbleManager.extractConversationId(intent)
        if (!nextConversationId.isNullOrBlank()) {
            val prevId = currentConversationId
            currentConversationId = nextConversationId
            if (isActivityResumed) {
                if (!prevId.isNullOrBlank() && prevId != nextConversationId) {
                    ChatBubbleSseService.removeActiveBubbleConversation(prevId)
                }
                ChatBubbleSseService.addActiveBubbleConversation(nextConversationId)
            }
            webViewHost.dispatchOpenConversation(nextConversationId)
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        webViewHost.onConfigurationChanged(newConfig)
    }

    override fun onResume() {
        super.onResume()
        isActivityResumed = true
        currentConversationId?.takeIf { it.isNotBlank() }?.let { convId ->
            ChatBubbleSseService.addActiveBubbleConversation(convId)
        }
        MainActivity.notifyBubbleOpened(currentConversationId)
        webViewHost.onResume()
        webViewHost.dispatchBubbleStatusChanged(bubbleManager.getBubbleStatus().toJsonString())
        webViewHost.dispatchAppForegroundChanged(true)
    }

    override fun onPause() {
        isActivityResumed = false
        currentConversationId?.takeIf { it.isNotBlank() }?.let { convId ->
            ChatBubbleSseService.removeActiveBubbleConversation(convId)
        }
        webViewHost.dispatchAppForegroundChanged(false)
        webViewHost.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        unregisterInstance(this)
        currentConversationId?.takeIf { it.isNotBlank() }?.let { convId ->
            ChatBubbleSseService.removeActiveBubbleConversation(convId)
        }
        MainActivity.notifyActiveBubblesChanged()
        if (::filePickerController.isInitialized) {
            filePickerController.clearPending()
        }
        webViewHost.onDestroy()
        super.onDestroy()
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
        private val instancesLock = Any()
        private val activeInstances = mutableListOf<WeakReference<BubbleChatActivity>>()

        private fun registerInstance(activity: BubbleChatActivity) {
            synchronized(instancesLock) {
                activeInstances.removeAll { it.get() == null || it.get() === activity }
                activeInstances.add(WeakReference(activity))
            }
        }

        private fun unregisterInstance(activity: BubbleChatActivity) {
            synchronized(instancesLock) {
                activeInstances.removeAll { it.get() == null || it.get() === activity }
            }
        }

        fun getExpandedConversationIds(): Set<String> {
            return synchronized(instancesLock) {
                activeInstances.removeAll { it.get() == null }
                activeInstances
                    .mapNotNull { it.get() }
                    .filter { it.isActivityResumed && !it.isFinishing && !it.isDestroyed }
                    .mapNotNull { it.currentConversationId?.trim()?.takeIf { id -> id.isNotEmpty() } }
                    .toSet()
            }
        }

        fun finishForConversation(conversationId: String) {
            val cleanId = conversationId.trim()
            if (cleanId.isEmpty()) return
            val targets = synchronized(instancesLock) {
                activeInstances.removeAll { it.get() == null }
                activeInstances.mapNotNull { it.get() }.filter { it.currentConversationId == cleanId }
            }
            for (target in targets) {
                target.runOnUiThread {
                    if (!target.isFinishing && !target.isDestroyed) {
                        target.finish()
                    }
                }
            }
        }

        fun finishAllActive() {
            val targets = synchronized(instancesLock) {
                activeInstances.removeAll { it.get() == null }
                activeInstances.mapNotNull { it.get() }
            }
            for (target in targets) {
                target.runOnUiThread {
                    if (!target.isFinishing && !target.isDestroyed) {
                        target.finish()
                    }
                }
            }
        }
    }
}
