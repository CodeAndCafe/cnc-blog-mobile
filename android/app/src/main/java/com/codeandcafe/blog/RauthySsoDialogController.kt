package com.codeandcafe.blog

import android.annotation.SuppressLint
import android.app.Dialog
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

/**
 * Manages the full-screen Rauthy OIDC/SSO login dialog hosted by [MainActivity].
 * Strictly restricts start URLs to `https://api.codeandcafe.com/auth/rauthy*` and
 * intercepts the `https://codeandcafe.com/auth/sso-callback` token handoff.
 */
internal class RauthySsoDialogController(
    private val activity: AppCompatActivity,
    private val vault: SecurePrefsVault,
    private val computeTextZoom: (Configuration?) -> Int,
    private val onSessionAuthenticated: (token: String, userId: String) -> Unit,
) {
    private var ssoDialog: Dialog? = null
    private var ssoWebView: WebView? = null

    @SuppressLint("SetJavaScriptEnabled")
    fun open(rawUrl: String) {
        if (!isTrustedRauthyStartUrl(rawUrl)) {
            return
        }

        dismiss()

        val dialog = Dialog(activity, R.style.Theme_CodeAndCafe)
        val container = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(MobileWebViewHost.COLOR_BG_DARK)
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }

        val header = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(MobileWebViewHost.COLOR_BG_DARK)
            setPadding(dp(16), dp(12), dp(12), dp(12))
        }

        val titleView = TextView(activity).apply {
            text = activity.getString(R.string.sso_dialog_title)
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            setTypeface(typeface, Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }

        val closeButton = Button(activity).apply {
            text = "✕"
            contentDescription = activity.getString(R.string.sso_close_desc)
            setTextColor(Color.WHITE)
            background = null
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            minWidth = dp(44)
            minHeight = dp(44)
            setOnClickListener { dismiss() }
        }

        header.addView(titleView)
        header.addView(closeButton)

        val progressBar = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal).apply {
            isIndeterminate = false
            max = 100
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(3),
            )
        }

        val authWebView = try {
            WebView(activity)
        } catch (_: Throwable) {
            return
        }

        authWebView.layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            0,
            1f,
        )
        authWebView.setBackgroundColor(MobileWebViewHost.COLOR_BG_DARK)
        authWebView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportZoom(true)
            builtInZoomControls = false
            displayZoomControls = false
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            textZoom = computeTextZoom(null)
        }

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(authWebView, true)

        authWebView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                progressBar.progress = newProgress
                progressBar.visibility = if (newProgress >= 100) View.GONE else View.VISIBLE
            }
        }

        authWebView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest,
            ): Boolean {
                val uri = request.url ?: return true
                if (handleSsoCallbackIfMatched(uri)) {
                    return true
                }
                // Allow HTTPS redirects across Rauthy SSO and API callback flow only.
                return !uri.scheme.equals("https", ignoreCase = true)
            }

            override fun onPageStarted(
                view: WebView?,
                url: String?,
                favicon: Bitmap?,
            ) {
                val parsed = url?.let { Uri.parse(it) } ?: return
                if (handleSsoCallbackIfMatched(parsed)) {
                    view?.stopLoading()
                }
            }
        }

        container.addView(header)
        container.addView(progressBar)
        container.addView(authWebView)

        ViewCompat.setOnApplyWindowInsetsListener(container) { view, windowInsets ->
            val insets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime(),
            )
            view.setPadding(insets.left, insets.top, insets.right, insets.bottom)
            WindowInsetsCompat.CONSUMED
        }

        dialog.setContentView(container)
        dialog.window?.apply {
            setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            setBackgroundDrawable(ColorDrawable(MobileWebViewHost.COLOR_BG_DARK))
            WindowCompat.setDecorFitsSystemWindows(this, false)
            WindowInsetsControllerCompat(this, decorView).apply {
                isAppearanceLightStatusBars = false
                isAppearanceLightNavigationBars = false
            }
        }
        dialog.setOnDismissListener { cleanupSsoWebView() }

        ssoDialog = dialog
        ssoWebView = authWebView
        dialog.show()
        dialog.window?.setLayout(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT,
        )
        ViewCompat.requestApplyInsets(container)
        authWebView.loadUrl(rawUrl)
    }

    fun onConfigurationChanged(newConfig: Configuration) {
        ssoWebView?.settings?.textZoom = computeTextZoom(newConfig)
    }

    fun dismiss() {
        val currentDialog = ssoDialog
        ssoDialog = null
        if (currentDialog != null && currentDialog.isShowing) {
            try {
                currentDialog.dismiss()
            } catch (_: Throwable) {
                // Ignore dismiss errors during teardown.
            }
        }
        cleanupSsoWebView()
    }

    private fun handleSsoCallbackIfMatched(uri: Uri): Boolean {
        if (
            !uri.scheme.equals("https", ignoreCase = true) ||
            !uri.host.equals(MobileWebViewHost.APP_DOMAIN, ignoreCase = true) ||
            uri.path != SSO_CALLBACK_PATH
        ) {
            return false
        }

        val token = uri.getQueryParameter("token")?.trim().orEmpty()
        val userId = uri.getQueryParameter("userId")?.trim().orEmpty()

        if (token.isNotEmpty()) {
            vault.setToken(token)
            if (userId.isNotEmpty()) {
                vault.setUserId(userId)
            }
            if (vault.hasAuthSession()) {
                ChatBubbleSseService.startServiceIfEligible(activity)
            }
            dismiss()
            onSessionAuthenticated(token, userId)
        } else {
            dismiss()
        }
        return true
    }

    private fun cleanupSsoWebView() {
        val webView = ssoWebView ?: return
        ssoWebView = null
        try {
            CookieManager.getInstance().flush()
            webView.stopLoading()
            webView.loadUrl("about:blank")
            (webView.parent as? ViewGroup)?.removeView(webView)
            webView.destroy()
        } catch (_: Throwable) {
            // Ignore cleanup failures.
        }
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            activity.resources.displayMetrics,
        ).toInt()
    }

    companion object {
        private const val ALLOWED_SSO_PREFIX = "https://api.codeandcafe.com/auth/rauthy"
        private const val SSO_CALLBACK_PATH = "/auth/sso-callback"

        fun isTrustedRauthyStartUrl(rawUrl: String): Boolean {
            if (!rawUrl.startsWith(ALLOWED_SSO_PREFIX)) return false
            val uri = try {
                Uri.parse(rawUrl)
            } catch (_: Throwable) {
                return false
            }
            return uri.scheme.equals("https", ignoreCase = true) &&
                uri.host.equals("api.codeandcafe.com", ignoreCase = true) &&
                (uri.path == "/auth/rauthy" || (uri.path ?: "").startsWith("/auth/rauthy/"))
        }
    }
}
