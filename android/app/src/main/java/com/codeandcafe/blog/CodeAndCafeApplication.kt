package com.codeandcafe.blog

import android.app.Application
import android.os.Looper
import android.webkit.CookieManager
import androidx.webkit.WebViewCompat
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Lightweight Application entrypoint that warms [SecurePrefsVault] (SharedPreferences XML +
 * AndroidKeyStore AES-GCM session cache) and Chromium WebView provider metadata off the critical
 * UI paint path so [MainActivity.onCreate] and first WebView mount avoid synchronous cold stalls.
 */
class CodeAndCafeApplication : Application() {

    override fun onCreate() {
        super.onCreate()
        scheduleBackgroundWarmUp()
        scheduleIdleWebViewProviderWarmUp()
    }

    private fun scheduleBackgroundWarmUp() {
        if (!bgWarmUpStarted.compareAndSet(false, true)) {
            return
        }
        val appCtx = applicationContext
        Thread(
            {
                try {
                    SecurePrefsVault(appCtx).warmUp()
                } catch (_: Throwable) {
                    // Ignore keystore/storage warmup errors; lazy reads still handle recovery.
                }
                try {
                    WebViewCompat.getCurrentWebViewPackage(appCtx)
                } catch (_: Throwable) {
                    // Ignore when WebView package metadata is unavailable on restricted devices.
                }
            },
            "cnc-app-warmup",
        ).apply {
            isDaemon = true
            priority = Thread.NORM_PRIORITY
        }.start()
    }

    private fun scheduleIdleWebViewProviderWarmUp() {
        if (!webViewWarmUpScheduled.compareAndSet(false, true)) {
            return
        }
        try {
            Looper.myQueue().addIdleHandler {
                try {
                    // Touches Chromium WebViewFactory provider lazily when main looper has an idle
                    // slot before or after first paint without blocking Application.onCreate().
                    CookieManager.getInstance()
                } catch (_: Throwable) {
                    // Ignore devices without a WebView provider.
                }
                false
            }
        } catch (_: Throwable) {
            // Ignore when Looper queue is unavailable (e.g. non-UI test environments).
        }
    }

    companion object {
        private val bgWarmUpStarted = AtomicBoolean(false)
        private val webViewWarmUpScheduled = AtomicBoolean(false)
    }
}
