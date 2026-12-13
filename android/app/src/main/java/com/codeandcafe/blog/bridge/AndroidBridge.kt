package com.codeandcafe.blog.bridge

import android.net.Uri
import android.webkit.JavascriptInterface
import com.codeandcafe.blog.SecurePrefsVault
import org.json.JSONObject

/**
 * JavaScript bridge exposed to the bundled `android-web-shell` as `window.AndroidBridge`.
 * Kept intact by ProGuard rules (`com.codeandcafe.blog.bridge.**`).
 */
class AndroidBridge(
    private val vault: SecurePrefsVault,
    private val apiBaseUrl: String,
    private val getSystemTheme: () -> String,
    private val getSafeAreaTop: () -> Int = { 0 },
    private val getSafeAreaBottom: () -> Int = { 0 },
    private val onCanGoBackChanged: (Boolean) -> Unit,
    private val onThemeChanged: (String) -> Unit,
    private val onThemePreferenceChanged: (String) -> Unit,
    private val onThemePresetChanged: (String) -> Unit = {},
    private val onOpenRauthySso: (String) -> Unit,
    private val onOpenExternalUrl: (String) -> Boolean,
    private val onShareText: (String, String, String) -> Boolean = { _, _, _ -> false },
    private val onCopyToClipboard: (String) -> Boolean = { false },
) {

    @JavascriptInterface
    fun getInitialPropsJson(): String {
        val themePreference = vault.getThemePreference()
        val systemTheme = if (getSystemTheme() == "light") "light" else "dark"
        val resolvedTheme = when (themePreference) {
            "light" -> "light"
            "dark" -> "dark"
            else -> systemTheme
        }

        val json = JSONObject()
        json.put("apiBaseUrl", apiBaseUrl)
        vault.getToken()?.takeIf { it.isNotBlank() }?.let { json.put("token", it) }
        vault.getUserId()?.takeIf { it.isNotBlank() }?.let { json.put("userId", it) }
        json.put("theme", resolvedTheme)
        json.put("themePreference", themePreference)
        json.put("themePreset", vault.getThemePreset())
        json.put("systemTheme", systemTheme)
        json.put("locale", vault.getLocale())
        json.put("platform", "android")
        json.put("ssoSupported", true)
        json.put("safeAreaTop", getSafeAreaTop().coerceAtLeast(0))
        json.put("safeAreaBottom", getSafeAreaBottom().coerceAtLeast(0))
        return json.toString()
    }

    @JavascriptInterface
    fun setStorage(key: String?, value: String?) {
        val cleanKey = key?.trim().orEmpty()
        if (cleanKey.isEmpty() || value == null) return
        vault.setValue(cleanKey, value)
        if (cleanKey == SecurePrefsVault.KEY_THEME) {
            onThemePreferenceChanged(SecurePrefsVault.normalizeThemePreference(value))
        } else if (cleanKey == SecurePrefsVault.KEY_THEME_PRESET) {
            onThemePresetChanged(SecurePrefsVault.normalizeThemePreset(value))
        }
    }

    @JavascriptInterface
    fun removeStorage(key: String?) {
        val cleanKey = key?.trim().orEmpty()
        if (cleanKey.isEmpty()) return
        vault.removeValue(cleanKey)
    }

    @JavascriptInterface
    fun setCanGoBack(canGoBack: Boolean) {
        onCanGoBackChanged(canGoBack)
    }

    @JavascriptInterface
    fun setTheme(theme: String?) {
        val trimmed = theme?.trim().orEmpty()
        if (trimmed == "system") {
            setThemePreference("system")
            return
        }
        val resolved = if (trimmed == "light") "light" else "dark"
        onThemeChanged(resolved)
    }

    @JavascriptInterface
    fun setThemePreference(pref: String?) {
        val normalized = SecurePrefsVault.normalizeThemePreference(pref)
        vault.setThemePreference(normalized)
        onThemePreferenceChanged(normalized)
    }

    @JavascriptInterface
    fun setThemePreset(preset: String?) {
        val normalized = SecurePrefsVault.normalizeThemePreset(preset)
        vault.setThemePreset(normalized)
        onThemePresetChanged(normalized)
    }

    @JavascriptInterface
    fun openRauthySso(url: String?) {
        val trimmed = url?.trim().orEmpty()
        if (trimmed.isEmpty()) return
        onOpenRauthySso(trimmed)
    }

    @JavascriptInterface
    fun openExternalUrl(url: String?): Boolean {
        val trimmed = url?.trim().orEmpty()
        if (trimmed.isEmpty()) return false
        val uri = try {
            Uri.parse(trimmed)
        } catch (_: Throwable) {
            return false
        }
        if (!uri.scheme.equals("https", ignoreCase = true) || uri.host.isNullOrBlank()) {
            return false
        }
        return onOpenExternalUrl(trimmed)
    }

    @JavascriptInterface
    fun shareText(title: String?, text: String?, url: String?): Boolean {
        val cleanTitle = title?.trim().orEmpty().take(300)
        val cleanText = text?.trim().orEmpty().take(2000)
        val cleanUrl = url?.trim().orEmpty().take(2048)

        if (cleanUrl.isNotEmpty()) {
            val uri = try {
                Uri.parse(cleanUrl)
            } catch (_: Throwable) {
                return false
            }
            if (!uri.scheme.equals("https", ignoreCase = true) || uri.host.isNullOrBlank()) {
                return false
            }
        }

        if (cleanTitle.isEmpty() && cleanText.isEmpty() && cleanUrl.isEmpty()) {
            return false
        }

        return onShareText(cleanTitle, cleanText, cleanUrl)
    }

    @JavascriptInterface
    fun copyToClipboard(text: String?): Boolean {
        val cleanText = text?.trim().orEmpty()
        if (cleanText.isEmpty() || cleanText.length > 8192) {
            return false
        }
        return onCopyToClipboard(cleanText)
    }
}
