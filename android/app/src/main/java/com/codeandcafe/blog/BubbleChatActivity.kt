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

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        registerInstance(this)

        currentConversationId = ChatBubbleManager.extractConversationId(intent)
        vault = SecurePrefsVault(this)
        bubbleManager = ChatBubbleManager(this).apply { ensureChannel() }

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
            currentConversationId = nextConversationId
            if (isActivityResumed) {
                ChatBubbleSseService.setActiveBubbleConversation(nextConversationId)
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
        ChatBubbleSseService.setActiveBubbleConversation(currentConversationId)
        MainActivity.notifyBubbleOpened(currentConversationId)
        webViewHost.onResume()
        webViewHost.dispatchBubbleStatusChanged(bubbleManager.getBubbleStatus().toJsonString())
    }

    override fun onPause() {
        isActivityResumed = false
        ChatBubbleSseService.setActiveBubbleConversation(null)
        webViewHost.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        unregisterInstance(this)
        ChatBubbleSseService.setActiveBubbleConversation(null)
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
