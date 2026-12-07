package com.codeandcafe.blog.bridge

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
    private val onCanGoBackChanged: (Boolean) -> Unit,
    private val onThemeChanged: (String) -> Unit,
    private val onOpenRauthySso: (String) -> Unit,
) {

    @JavascriptInterface
    fun getInitialPropsJson(): String {
        val json = JSONObject()
        json.put("apiBaseUrl", apiBaseUrl)
        vault.getToken()?.takeIf { it.isNotBlank() }?.let { json.put("token", it) }
        vault.getUserId()?.takeIf { it.isNotBlank() }?.let { json.put("userId", it) }
        json.put("theme", vault.getTheme())
        json.put("locale", vault.getLocale())
        json.put("platform", "android")
        json.put("ssoSupported", true)
        json.put("safeAreaTop", 0)
        json.put("safeAreaBottom", 0)
        return json.toString()
    }

    @JavascriptInterface
    fun setStorage(key: String?, value: String?) {
        val cleanKey = key?.trim().orEmpty()
        if (cleanKey.isEmpty() || value == null) return
        vault.setValue(cleanKey, value)
        if (cleanKey == SecurePrefsVault.KEY_THEME) {
            onThemeChanged(SecurePrefsVault.normalizeTheme(value))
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
        val normalized = SecurePrefsVault.normalizeTheme(theme)
        vault.setTheme(normalized)
        onThemeChanged(normalized)
    }

    @JavascriptInterface
    fun openRauthySso(url: String?) {
        val trimmed = url?.trim().orEmpty()
        if (trimmed.isEmpty()) return
        onOpenRauthySso(trimmed)
    }
}
