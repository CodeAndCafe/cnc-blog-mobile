package com.codeandcafe.blog

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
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
            else -> if (isLight) MobileWebViewHost.COLOR_BG_LIGHT else MobileWebViewHost.COLOR_BG_DARK
        }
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
