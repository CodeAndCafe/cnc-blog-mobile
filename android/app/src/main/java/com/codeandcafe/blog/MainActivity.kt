package com.codeandcafe.blog

import android.annotation.SuppressLint
import android.app.Dialog
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsAnimationCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import com.codeandcafe.blog.bridge.AndroidBridge
import kotlin.math.ceil
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private lateinit var vault: SecurePrefsVault
    private lateinit var rootContainer: FrameLayout
    private lateinit var webViewContainer: FrameLayout
    private lateinit var errorOverlay: LinearLayout
    private lateinit var errorMessageView: TextView

    private var mainWebView: WebView? = null
    private var ssoDialog: Dialog? = null
    private var ssoWebView: WebView? = null

    @Volatile
    private var currentSafeAreaTopDp: Int = 0

    @Volatile
    private var currentSafeAreaBottomDp: Int = 0

    @Volatile
    private var currentImeBottomDp: Int = 0

    @Volatile
    private var currentImeVisible: Boolean = false

    private val backPressedCallback = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            val view = mainWebView
            if (view != null) {
                view.evaluateJavascript("window.__cncAndroidBack && window.__cncAndroidBack()", null)
            } else {
                isEnabled = false
                onBackPressedDispatcher.onBackPressed()
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)

        vault = SecurePrefsVault(this)

        rootContainer = FrameLayout(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }

        webViewContainer = FrameLayout(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            )
        }

        errorOverlay = buildErrorOverlay()
        rootContainer.addView(webViewContainer)
        rootContainer.addView(errorOverlay)
        setContentView(rootContainer)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.isStatusBarContrastEnforced = false
            window.isNavigationBarContrastEnforced = false
        } else {
            WindowCompat.setDecorFitsSystemWindows(window, true)
        }

        applyTheme(resolveEffectiveTheme(vault.getThemePreference()), vault.getThemePreset())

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

                val density = resources.displayMetrics.density.takeIf { it > 0f } ?: 1f
                val topDp = ceil(topPx / density).toInt().coerceAtLeast(0)
                val bottomDp = if (imeVisible) {
                    0
                } else {
                    ceil(navBarBottomPx / density).toInt().coerceAtLeast(0)
                }

                val changed = topDp != currentSafeAreaTopDp || bottomDp != currentSafeAreaBottomDp
                currentSafeAreaTopDp = topDp
                currentSafeAreaBottomDp = bottomDp
                if (changed) {
                    dispatchSafeAreaInsetsToWebView(topDp, bottomDp)
                }

                val imeBottomDp = computeImeBottomDp(imeInsets.bottom, imeVisible)
                val imeChanged = imeBottomDp != currentImeBottomDp || imeVisible != currentImeVisible
                currentImeBottomDp = imeBottomDp
                currentImeVisible = imeVisible
                if (imeChanged) {
                    dispatchImeInsetsToWebView(imeBottomDp, imeVisible)
                    view.post {
                        dispatchImeInsetsToWebView(currentImeBottomDp, currentImeVisible)
                    }
                }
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
                val imeBottomDp = computeImeBottomDp(imeInsets.bottom, imeVisible)
                val imeChanged = imeBottomDp != currentImeBottomDp || imeVisible != currentImeVisible
                currentImeBottomDp = imeBottomDp
                currentImeVisible = imeVisible
                if (imeChanged) {
                    dispatchImeInsetsToWebView(imeBottomDp, imeVisible)
                    view.post {
                        dispatchImeInsetsToWebView(currentImeBottomDp, currentImeVisible)
                    }
                }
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
                        val imeBottomDp = computeImeBottomDp(imeInsets.bottom, imeVisible)
                        currentImeBottomDp = imeBottomDp
                        currentImeVisible = imeVisible
                        dispatchImeInsetsToWebView(imeBottomDp, imeVisible)
                    }
                }
            },
        )
        ViewCompat.requestApplyInsets(rootContainer)

        onBackPressedDispatcher.addCallback(this, backPressedCallback)

        mountMainWebView()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        val systemTheme = getSystemTheme(newConfig)
        val effectiveTheme = resolveEffectiveTheme(vault.getThemePreference(), newConfig)
        applyTheme(effectiveTheme, vault.getThemePreset())

        val textZoom = computeTextZoom(newConfig)
        mainWebView?.settings?.textZoom = textZoom
        ssoWebView?.settings?.textZoom = textZoom

        val quotedTheme = JSONObject.quote(systemTheme)
        mainWebView?.evaluateJavascript(
            "window.__cncSystemThemeChanged && window.__cncSystemThemeChanged($quotedTheme)",
            null,
        )
    }

    override fun onResume() {
        super.onResume()
        mainWebView?.onResume()
    }

    override fun onPause() {
        mainWebView?.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        dismissSsoDialog()
        destroyMainWebView()
        super.onDestroy()
    }

    private fun getSystemTheme(config: Configuration = resources.configuration): String {
        val nightModeFlags = config.uiMode and Configuration.UI_MODE_NIGHT_MASK
        return if (nightModeFlags == Configuration.UI_MODE_NIGHT_YES) "dark" else "light"
    }

    private fun resolveEffectiveTheme(
        preference: String,
        config: Configuration = resources.configuration,
    ): String {
        return when (SecurePrefsVault.normalizeThemePreference(preference)) {
            "light" -> "light"
            "dark" -> "dark"
            else -> getSystemTheme(config)
        }
    }

    private fun computeTextZoom(config: Configuration = resources.configuration): Int {
        return (config.fontScale * 100).toInt().coerceIn(85, 200)
    }

    private fun computeImeBottomDp(imeBottomPx: Int, imeVisible: Boolean): Int {
        if (!imeVisible || imeBottomPx <= 0) {
            return 0
        }
        val density = resources.displayMetrics.density.takeIf { it > 0f } ?: 1f
        return ceil(imeBottomPx / density).toInt().coerceAtLeast(0)
    }

    private fun dispatchSafeAreaInsetsToWebView(topDp: Int, bottomDp: Int) {
        val safeTop = topDp.coerceAtLeast(0)
        val safeBottom = bottomDp.coerceAtLeast(0)
        mainWebView?.evaluateJavascript(
            "window.__cncSafeAreaInsets && window.__cncSafeAreaInsets($safeTop, $safeBottom)",
            null,
        )
    }

    private fun dispatchImeInsetsToWebView(imeBottomDp: Int, imeVisible: Boolean) {
        val safeImeBottom = imeBottomDp.coerceAtLeast(0)
        val jsVisible = if (imeVisible) "true" else "false"
        mainWebView?.evaluateJavascript(
            "window.__cncImeInsets && window.__cncImeInsets($safeImeBottom, $jsVisible)",
            null,
        )
    }

    private fun resolvePresetCanvasColor(isLight: Boolean, preset: String): Int {
        return when (SecurePrefsVault.normalizeThemePreset(preset)) {
            "espresso-roast" -> if (isLight) Color.parseColor("#F6F1EA") else Color.parseColor("#110D0B")
            "cyber-indigo" -> if (isLight) Color.parseColor("#F4F5FB") else Color.parseColor("#090D1F")
            "matcha-zen" -> if (isLight) Color.parseColor("#F2F5F0") else Color.parseColor("#0B120E")
            "nordic-aurora" -> if (isLight) Color.parseColor("#EEF3F8") else Color.parseColor("#0C131D")
            "rose-noir" -> if (isLight) Color.parseColor("#FAF2F4") else Color.parseColor("#141019")
            else -> if (isLight) COLOR_BG_LIGHT else COLOR_BG_DARK
        }
    }

    private fun applyTheme(theme: String, preset: String = vault.getThemePreset()) {
        val isLight = theme == "light"
        val bgColor = resolvePresetCanvasColor(isLight, preset)
        rootContainer.setBackgroundColor(bgColor)
        webViewContainer.setBackgroundColor(bgColor)
        mainWebView?.setBackgroundColor(bgColor)

        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.isAppearanceLightStatusBars = isLight
        controller.isAppearanceLightNavigationBars = isLight
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun mountMainWebView() {
        hideErrorOverlay()
        destroyMainWebView()

        val webView = try {
            WebView(this)
        } catch (_: Throwable) {
            showErrorOverlay(getString(R.string.error_webview_unavailable))
            return
        }

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        webView.layoutParams = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT,
        )
        webView.overScrollMode = View.OVER_SCROLL_NEVER
        webView.setBackgroundColor(
            resolvePresetCanvasColor(
                resolveEffectiveTheme(vault.getThemePreference()) == "light",
                vault.getThemePreset(),
            ),
        )

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            mediaPlaybackRequiresUserGesture = true
            cacheMode = WebSettings.LOAD_DEFAULT
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            textZoom = computeTextZoom()
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain(APP_DOMAIN)
            .addPathHandler(MOBILE_PATH_PREFIX, MimeAwareAssetsPathHandler(this, "mobile"))
            .build()

        val bridge = AndroidBridge(
            vault = vault,
            apiBaseUrl = BuildConfig.API_BASE_URL,
            getSystemTheme = { getSystemTheme() },
            getSafeAreaTop = { currentSafeAreaTopDp },
            getSafeAreaBottom = { currentSafeAreaBottomDp },
            onCanGoBackChanged = { canGoBack ->
                runOnUiThread {
                    backPressedCallback.isEnabled = canGoBack
                }
            },
            onThemeChanged = { nextTheme ->
                runOnUiThread {
                    applyTheme(nextTheme, vault.getThemePreset())
                }
            },
            onThemePreferenceChanged = { pref ->
                runOnUiThread {
                    applyTheme(resolveEffectiveTheme(pref), vault.getThemePreset())
                }
            },
            onThemePresetChanged = { preset ->
                runOnUiThread {
                    applyTheme(resolveEffectiveTheme(vault.getThemePreference()), preset)
                }
            },
            onOpenRauthySso = { url ->
                runOnUiThread {
                    openRauthySsoDialog(url)
                }
            },
            onOpenExternalUrl = { url ->
                openTrustedExternalUrl(url)
            },
            onShareText = { title, text, url ->
                shareTextWithChooser(title, text, url)
            },
            onCopyToClipboard = { text ->
                copyTextToClipboard(text)
            },
        )
        webView.addJavascriptInterface(bridge, BRIDGE_NAME)

        webView.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?,
            ) {
                callback?.invoke(origin, false, false)
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest,
            ): Boolean {
                val uri = request.url ?: return true
                if (isAppMobileUri(uri)) {
                    return false
                }
                if (uri.scheme.equals("https", ignoreCase = true)) {
                    openExternalBrowser(uri)
                }
                return true
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    dispatchSafeAreaInsetsToWebView(currentSafeAreaTopDp, currentSafeAreaBottomDp)
                }
                if (currentImeVisible || currentImeBottomDp > 0) {
                    dispatchImeInsetsToWebView(currentImeBottomDp, currentImeVisible)
                }
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError,
            ) {
                if (request.isForMainFrame) {
                    showErrorOverlay(getString(R.string.error_page_failed))
                }
            }

            override fun onReceivedHttpError(
                view: WebView,
                request: WebResourceRequest,
                errorResponse: WebResourceResponse,
            ) {
                if (request.isForMainFrame && errorResponse.statusCode >= 400) {
                    showErrorOverlay(getString(R.string.error_page_failed))
                }
            }

            override fun onRenderProcessGone(
                view: WebView,
                detail: RenderProcessGoneDetail,
            ): Boolean {
                destroyMainWebView()
                showErrorOverlay(getString(R.string.error_page_failed))
                return true
            }
        }

        mainWebView = webView
        webViewContainer.addView(webView)
        ViewCompat.requestApplyInsets(rootContainer)
        webView.loadUrl(ENTRY_URL)
    }

    private fun destroyMainWebView() {
        val current = mainWebView ?: return
        mainWebView = null
        webViewContainer.removeView(current)
        try {
            current.stopLoading()
            current.removeJavascriptInterface(BRIDGE_NAME)
            current.loadUrl("about:blank")
            current.destroy()
        } catch (_: Throwable) {
            // Ignore cleanup failures.
        }
    }

    private fun isAppMobileUri(uri: Uri): Boolean {
        return uri.scheme.equals("https", ignoreCase = true) &&
            uri.host.equals(APP_DOMAIN, ignoreCase = true) &&
            (uri.path ?: "").startsWith(MOBILE_PATH_PREFIX)
    }

    private fun openTrustedExternalUrl(rawUrl: String): Boolean {
        val uri = try {
            Uri.parse(rawUrl.trim())
        } catch (_: Throwable) {
            return false
        }
        if (!uri.scheme.equals("https", ignoreCase = true) || uri.host.isNullOrBlank()) {
            return false
        }
        runOnUiThread {
            openExternalBrowser(uri)
        }
        return true
    }

    private fun openExternalBrowser(uri: Uri) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                addCategory(Intent.CATEGORY_BROWSABLE)
            }
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            // Ignore when no external browser is available.
        }
    }

    private fun shareTextWithChooser(title: String, text: String, url: String): Boolean {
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
        runOnUiThread {
            try {
                val sendIntent = Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    if (title.isNotBlank()) {
                        putExtra(Intent.EXTRA_SUBJECT, title)
                        putExtra(Intent.EXTRA_TITLE, title)
                    }
                    putExtra(Intent.EXTRA_TEXT, shareBody)
                }
                val chooserTitle = title.ifBlank { getString(R.string.app_name) }
                startActivity(Intent.createChooser(sendIntent, chooserTitle))
            } catch (_: ActivityNotFoundException) {
                // Ignore when no external share target is available.
            }
        }
        return true
    }

    private fun copyTextToClipboard(text: String): Boolean {
        if (text.isBlank()) {
            return false
        }
        val clipboardManager = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            ?: return false
        runOnUiThread {
            try {
                val clip = ClipData.newPlainText(getString(R.string.app_name), text)
                clipboardManager.setPrimaryClip(clip)
            } catch (_: Throwable) {
                // Ignore clipboard failures on restricted devices.
            }
        }
        return true
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun openRauthySsoDialog(rawUrl: String) {
        if (!isTrustedRauthyStartUrl(rawUrl)) {
            return
        }

        dismissSsoDialog()

        val dialog = Dialog(this, R.style.Theme_CodeAndCafe)
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(COLOR_BG_DARK)
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
        }

        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(COLOR_BG_DARK)
            setPadding(dp(16), dp(12), dp(12), dp(12))
        }

        val titleView = TextView(this).apply {
            text = getString(R.string.sso_dialog_title)
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            setTypeface(typeface, Typeface.BOLD)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }

        val closeButton = Button(this).apply {
            text = "✕"
            contentDescription = getString(R.string.sso_close_desc)
            setTextColor(Color.WHITE)
            background = null
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            minWidth = dp(44)
            minHeight = dp(44)
            setOnClickListener { dismissSsoDialog() }
        }

        header.addView(titleView)
        header.addView(closeButton)

        val progressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            isIndeterminate = false
            max = 100
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(3),
            )
        }

        val authWebView = try {
            WebView(this)
        } catch (_: Throwable) {
            return
        }

        authWebView.layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            0,
            1f,
        )
        authWebView.setBackgroundColor(COLOR_BG_DARK)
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
            textZoom = computeTextZoom()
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

            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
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
            setBackgroundDrawable(ColorDrawable(COLOR_BG_DARK))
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

    private fun handleSsoCallbackIfMatched(uri: Uri): Boolean {
        if (
            !uri.scheme.equals("https", ignoreCase = true) ||
            !uri.host.equals(APP_DOMAIN, ignoreCase = true) ||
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
            dismissSsoDialog()

            val quotedToken = JSONObject.quote(token)
            val quotedUserId = JSONObject.quote(userId)
            mainWebView?.evaluateJavascript(
                "window.__cncSsoSession && window.__cncSsoSession($quotedToken, $quotedUserId)",
                null,
            )
        } else {
            dismissSsoDialog()
        }
        return true
    }

    private fun dismissSsoDialog() {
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

    private fun buildErrorOverlay(): LinearLayout {
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(COLOR_BG_DARK)
            setPadding(dp(28), dp(28), dp(28), dp(28))
            visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            )
        }

        val brandView = TextView(this).apply {
            text = getString(R.string.app_name)
            setTextColor(COLOR_AMBER)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
        }

        val titleView = TextView(this).apply {
            text = getString(R.string.error_title)
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
            setPadding(0, dp(12), 0, dp(8))
        }

        errorMessageView = TextView(this).apply {
            text = getString(R.string.error_page_failed)
            setTextColor(Color.parseColor("#CBD5E1"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, dp(20))
        }

        val retryBg = GradientDrawable().apply {
            setColor(COLOR_AMBER)
            cornerRadius = dp(12).toFloat()
        }

        val retryButton = Button(this).apply {
            text = getString(R.string.error_retry)
            isAllCaps = false
            setTextColor(COLOR_BG_DARK)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setTypeface(typeface, Typeface.BOLD)
            background = retryBg
            setPadding(dp(28), dp(12), dp(28), dp(12))
            setOnClickListener { mountMainWebView() }
        }

        layout.addView(brandView)
        layout.addView(titleView)
        layout.addView(errorMessageView)
        layout.addView(retryButton)
        return layout
    }

    private fun showErrorOverlay(message: String) {
        errorMessageView.text = message
        errorOverlay.visibility = View.VISIBLE
    }

    private fun hideErrorOverlay() {
        errorOverlay.visibility = View.GONE
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics,
        ).toInt()
    }

    companion object {
        private const val APP_DOMAIN = "codeandcafe.com"
        private const val MOBILE_PATH_PREFIX = "/_mobile/"
        private const val ENTRY_URL = "https://codeandcafe.com/_mobile/index.html"
        private const val ALLOWED_SSO_PREFIX = "https://api.codeandcafe.com/auth/rauthy"
        private const val SSO_CALLBACK_PATH = "/auth/sso-callback"
        private const val BRIDGE_NAME = "AndroidBridge"

        private val COLOR_BG_DARK = Color.parseColor("#07080C")
        private val COLOR_BG_LIGHT = Color.parseColor("#F2F2F7")
        private val COLOR_AMBER = Color.parseColor("#D9823B")

        internal fun isTrustedRauthyStartUrl(rawUrl: String): Boolean {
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
