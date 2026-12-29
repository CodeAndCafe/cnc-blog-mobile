package com.codeandcafe.blog

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.net.Uri
import android.util.TypedValue
import android.view.View
import android.view.inputmethod.InputMethodManager
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * Stateless helper for Liquid Glass theme canvas colors, external browser/share/clipboard
 * intents, text zoom, and keyboard hiding used by [MobileWebViewHost].
 */
internal object WebViewThemeAndIntentsHelper {

    fun getSystemTheme(config: Configuration): String {
        val nightModeFlags = config.uiMode and Configuration.UI_MODE_NIGHT_MASK
        return if (nightModeFlags == Configuration.UI_MODE_NIGHT_YES) "dark" else "light"
    }

    fun resolveEffectiveTheme(preference: String, config: Configuration): String {
        return when (SecurePrefsVault.normalizeThemePreference(preference)) {
            "light" -> "light"
            "dark" -> "dark"
            else -> getSystemTheme(config)
        }
    }

    fun resolvePresetCanvasColor(isLight: Boolean, preset: String): Int {
        return when (SecurePrefsVault.normalizeThemePreset(preset)) {
            "espresso-roast" -> if (isLight) 0xFFF6F1EA.toInt() else 0xFF110D0B.toInt()
            "cyber-indigo" -> if (isLight) 0xFFF4F5FB.toInt() else 0xFF090D1F.toInt()
            "matcha-zen" -> if (isLight) 0xFFF2F5F0.toInt() else 0xFF0B120E.toInt()
            "nordic-aurora" -> if (isLight) 0xFFEEF3F8.toInt() else 0xFF0C131D.toInt()
            "rose-noir" -> if (isLight) 0xFFFAF2F4.toInt() else 0xFF141019.toInt()
            "catppuccin" -> if (isLight) 0xFFEFF1F5.toInt() else 0xFF181825.toInt()
            "tokyo-night" -> if (isLight) 0xFFECEEF5.toInt() else 0xFF1A1B26.toInt()
            "dracula" -> if (isLight) 0xFFF5F0DC.toInt() else 0xFF21222C.toInt()
            "gruvbox" -> if (isLight) 0xFFF5EDCC.toInt() else 0xFF1D2021.toInt()
            "solarized" -> if (isLight) 0xFFFDF6E3.toInt() else 0xFF002B36.toInt()
            "kanagawa" -> if (isLight) 0xFFF2ECBC.toInt() else 0xFF1F1F28.toInt()
            "monokai-pro" -> if (isLight) 0xFFF5EFEC.toInt() else 0xFF2D2A2E.toInt()
            "geist-mono" -> if (isLight) 0xFFFAFAFA.toInt() else 0xFF000000.toInt()
            else -> if (isLight) MobileWebViewHost.COLOR_BG_LIGHT else MobileWebViewHost.COLOR_BG_DARK
        }
    }

    fun shouldShowSplashOnPageStarted(url: String?): Boolean {
        val trimmed = url?.trim().orEmpty()
        if (trimmed.isEmpty()) return false
        return trimmed.startsWith(
            "https://${MobileWebViewHost.APP_DOMAIN}${MobileWebViewHost.MOBILE_PATH_PREFIX}",
            ignoreCase = true,
        )
    }

    fun computeTextZoom(config: Configuration): Int {
        return (config.fontScale * 100).toInt().coerceIn(85, 200)
    }

    fun isAppMobileUri(uri: Uri): Boolean {
        return uri.scheme.equals("https", ignoreCase = true) &&
            uri.host.equals(MobileWebViewHost.APP_DOMAIN, ignoreCase = true) &&
            (uri.path ?: "").startsWith(MobileWebViewHost.MOBILE_PATH_PREFIX)
    }

    fun openTrustedExternalUrl(activity: AppCompatActivity, rawUrl: String): Boolean {
        val uri = try {
            Uri.parse(rawUrl.trim())
        } catch (_: Throwable) {
            return false
        }
        if (!uri.scheme.equals("https", ignoreCase = true) || uri.host.isNullOrBlank()) {
            return false
        }
        activity.runOnUiThread {
            openExternalBrowser(activity, uri)
        }
        return true
    }

    fun openExternalBrowser(activity: AppCompatActivity, uri: Uri) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                addCategory(Intent.CATEGORY_BROWSABLE)
            }
            activity.startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            // Ignore when no external browser is available.
        }
    }

    fun shareTextWithChooser(
        activity: AppCompatActivity,
        title: String,
        text: String,
        url: String,
    ): Boolean {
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

    fun copyTextToClipboard(activity: AppCompatActivity, text: String): Boolean {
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

    fun hideKeyboard(
        activity: AppCompatActivity,
        rootContainerProvider: () -> View?,
        webViewProvider: () -> WebView?,
        clearWebViewFocus: Boolean,
    ): Boolean {
        if (activity.isFinishing || activity.isDestroyed) {
            return false
        }
        activity.runOnUiThread {
            if (activity.isFinishing || activity.isDestroyed) return@runOnUiThread
            val currentWebView = webViewProvider()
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
                    rootContainerProvider()?.requestFocus()
                } catch (_: Throwable) {
                    // Ignore focus handoff errors.
                }
            }
        }
        return true
    }

    fun dp(activity: AppCompatActivity, value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            activity.resources.displayMetrics,
        ).toInt()
    }
}
