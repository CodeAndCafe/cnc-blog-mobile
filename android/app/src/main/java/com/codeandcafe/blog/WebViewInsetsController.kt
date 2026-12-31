package com.codeandcafe.blog

import android.os.Build
import android.view.View
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsAnimationCompat
import androidx.core.view.WindowInsetsCompat

/**
 * Unified system-bar and IME inset controller shared by [MainActivity] (edge-to-edge on API 30+,
 * system-fitted on API 26-29) and [BubbleChatActivity] (system-fitted embedded bubble window).
 *
 * Applies target IME padding atomically once per open/close transition in
 * [ViewCompat.setOnApplyWindowInsetsListener] and reconciles in
 * [WindowInsetsAnimationCompat.Callback.onEnd] without resizing the Chromium WebView surface or
 * dispatching `evaluateJavascript` on every 60-120Hz `onProgress` frame.
 */
internal class WebViewInsetsController(
    private val activity: AppCompatActivity,
    private val rootContainer: View,
    private val enableEdgeToEdgeOnApi30Plus: Boolean,
    private val onSafeAreaUpdated: (topDp: Int, bottomDp: Int) -> Unit = { _, _ -> },
    private val onImeUpdated: (
        imeBottomDp: Int,
        liveHeightDp: Int,
        imeVisible: Boolean,
        animating: Boolean,
        progress: Float,
    ) -> Unit,
    private val onWindowInsetsUpdated: (
        windowInsets: WindowInsetsCompat,
        isEdgeToEdge: Boolean,
        closedBottomInsetPx: Int,
        animating: Boolean,
        progress: Float,
    ) -> Unit,
    private val onFirstEdgeToEdgeInsets: (() -> Unit)? = null,
) {
    private val isEdgeToEdge: Boolean =
        enableEdgeToEdgeOnApi30Plus && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R

    @Volatile
    private var currentSafeAreaTopDp: Int = 0

    @Volatile
    private var currentSafeAreaBottomDp: Int = 0

    @Volatile
    private var currentImeBottomDp: Int = 0

    @Volatile
    private var currentLiveHeightDp: Int = 0

    @Volatile
    private var currentImeVisible: Boolean = false

    @Volatile
    private var isImeAnimating: Boolean = false

    @Volatile
    private var lastClosedBottomInsetPx: Int = 0

    @Volatile
    private var lastSideLeftPx: Int = 0

    @Volatile
    private var lastSideRightPx: Int = 0

    @Volatile
    private var lastNonImeTopPx: Int = 0

    @Volatile
    private var lastNavBottomPx: Int = 0

    fun seedInitialSafeArea(topDp: Int, bottomDp: Int) {
        currentSafeAreaTopDp = topDp.coerceAtLeast(0)
        currentSafeAreaBottomDp = bottomDp.coerceAtLeast(0)
    }

    fun getSafeAreaTopDp(): Int = currentSafeAreaTopDp

    fun getSafeAreaBottomDp(): Int = currentSafeAreaBottomDp

    fun getImeBottomDp(): Int = currentImeBottomDp

    fun getLiveKeyboardHeightDp(): Int = currentLiveHeightDp

    fun isImeVisible(): Boolean = currentImeVisible

    fun isImeAnimating(): Boolean = isImeAnimating

    fun isEdgeToEdgeMode(): Boolean = isEdgeToEdge

    fun getClosedBottomInsetPx(): Int = lastClosedBottomInsetPx

    fun install() {
        if (isEdgeToEdge && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            @Suppress("DEPRECATION")
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                activity.window.isStatusBarContrastEnforced = false
            }
            activity.window.isNavigationBarContrastEnforced = false
        } else {
            WindowCompat.setDecorFitsSystemWindows(activity.window, true)
        }

        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, windowInsets ->
            applyWindowInsets(view, windowInsets)
            WindowInsetsCompat.CONSUMED
        }

        // Keep WindowInsetsAnimationCompat registered for gesture cancellation reconciliation
        // in onEnd, but NEVER resize rootContainer padding or stream evaluateJavascript IPC
        // on every 60-120Hz onProgress frame (resizing a Chromium WebView surface per-frame
        // triggers 30+ Blink reflows and backdrop-filter GPU passes during IME slide).
        ViewCompat.setWindowInsetsAnimationCallback(
            rootContainer,
            object : WindowInsetsAnimationCompat.Callback(DISPATCH_MODE_CONTINUE_ON_SUBTREE) {
                override fun onPrepare(animation: WindowInsetsAnimationCompat) {
                    super.onPrepare(animation)
                    if ((animation.typeMask and WindowInsetsCompat.Type.ime()) != 0) {
                        isImeAnimating = true
                    }
                }

                override fun onStart(
                    animation: WindowInsetsAnimationCompat,
                    bounds: WindowInsetsAnimationCompat.BoundsCompat,
                ): WindowInsetsAnimationCompat.BoundsCompat {
                    if ((animation.typeMask and WindowInsetsCompat.Type.ime()) != 0) {
                        isImeAnimating = true
                    }
                    return super.onStart(animation, bounds)
                }

                override fun onProgress(
                    insets: WindowInsetsCompat,
                    runningAnimations: MutableList<WindowInsetsAnimationCompat>,
                ): WindowInsetsCompat {
                    return insets
                }

                override fun onEnd(animation: WindowInsetsAnimationCompat) {
                    super.onEnd(animation)
                    if ((animation.typeMask and WindowInsetsCompat.Type.ime()) != 0) {
                        isImeAnimating = false
                        val rootInsets = ViewCompat.getRootWindowInsets(rootContainer) ?: return
                        applyWindowInsets(rootContainer, rootInsets)
                    }
                }
            },
        )

        ViewCompat.requestApplyInsets(rootContainer)
    }

    private fun applyRootPaddingIfChanged(
        view: View,
        left: Int,
        top: Int,
        right: Int,
        bottom: Int,
    ) {
        if (
            view.paddingLeft != left ||
            view.paddingTop != top ||
            view.paddingRight != right ||
            view.paddingBottom != bottom
        ) {
            view.setPadding(left, top, right, bottom)
        }
    }

    private fun applyWindowInsets(
        view: View,
        windowInsets: WindowInsetsCompat,
    ) {
        val density = activity.resources.displayMetrics.density
        val systemBars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars())
        val displayCutout = windowInsets.getInsets(WindowInsetsCompat.Type.displayCutout())
        val navBars = windowInsets.getInsets(WindowInsetsCompat.Type.navigationBars())
        val imeInsets = windowInsets.getInsets(WindowInsetsCompat.Type.ime())

        val sideLeft = maxOf(systemBars.left, displayCutout.left)
        val sideRight = maxOf(systemBars.right, displayCutout.right)
        val topPx = maxOf(systemBars.top, displayCutout.top)
        val navBottomPx = maxOf(navBars.bottom, systemBars.bottom, displayCutout.bottom)

        lastSideLeftPx = sideLeft
        lastSideRightPx = sideRight
        lastNavBottomPx = navBottomPx

        val imeVisible = if (isEdgeToEdge) {
            windowInsets.isVisible(WindowInsetsCompat.Type.ime())
        } else {
            windowInsets.isVisible(WindowInsetsCompat.Type.ime()) || imeInsets.bottom > 0
        }
        val progress = if (imeVisible) 1f else 0f

        if (isEdgeToEdge) {
            lastNonImeTopPx = 0
            val bottomPadding = WebViewKeyboardMetricsHelper.computeRootPaddingBottomPx(
                isEdgeToEdge = true,
                imeBottomPx = imeInsets.bottom,
                imeVisible = imeVisible,
                closedBottomInsetPx = 0,
                isImeAnimating = false,
            )
            // Keep top & navigation bar truly edge-to-edge while padding side cutouts & active IME.
            applyRootPaddingIfChanged(view, sideLeft, 0, sideRight, bottomPadding)

            val (topDp, bottomDp) = WebViewKeyboardMetricsHelper.resolveSafeAreaInsetsDp(
                topPx = topPx,
                bottomPx = navBottomPx,
                density = density,
                imeVisible = imeVisible,
            )
            val safeChanged = topDp != currentSafeAreaTopDp || bottomDp != currentSafeAreaBottomDp
            currentSafeAreaTopDp = topDp
            currentSafeAreaBottomDp = bottomDp
            onFirstEdgeToEdgeInsets?.invoke()
            if (safeChanged) {
                onSafeAreaUpdated(topDp, bottomDp)
            }
        } else {
            lastNonImeTopPx = topPx
            if (!imeVisible) {
                // Record the actual bottom inset applied to rootContainer while IME is closed
                // (0 when DecorView already consumed nav bar, or real navBarPx when unconsumed).
                lastClosedBottomInsetPx = maxOf(systemBars.bottom, displayCutout.bottom)
            }
            val bottomPadding = WebViewKeyboardMetricsHelper.computeRootPaddingBottomPx(
                isEdgeToEdge = false,
                imeBottomPx = imeInsets.bottom,
                imeVisible = imeVisible,
                closedBottomInsetPx = lastClosedBottomInsetPx,
                isImeAnimating = false,
            )
            applyRootPaddingIfChanged(view, sideLeft, topPx, sideRight, bottomPadding)
            currentSafeAreaTopDp = 0
            currentSafeAreaBottomDp = 0
        }

        val subtractedBottomPx = WebViewKeyboardMetricsHelper.resolveSubtractedBottomPx(
            isEdgeToEdge = isEdgeToEdge,
            navBottomPx = navBottomPx,
            closedBottomInsetPx = lastClosedBottomInsetPx,
        )
        val imeBottomDp = WebViewKeyboardMetricsHelper.computeImeBottomDp(
            density = density,
            imeBottomPx = imeInsets.bottom,
            imeVisible = imeVisible,
        )
        val liveHeightDp = if (imeVisible) {
            WebViewKeyboardMetricsHelper.computeAnimatedKeyboardHeightDp(
                imeBottomPx = imeInsets.bottom,
                subtractedBottomPx = subtractedBottomPx,
                density = density,
            )
        } else {
            0
        }

        val imeChanged =
            imeBottomDp != currentImeBottomDp ||
                liveHeightDp != currentLiveHeightDp ||
                imeVisible != currentImeVisible
        currentImeBottomDp = imeBottomDp
        currentLiveHeightDp = liveHeightDp
        currentImeVisible = imeVisible

        if (imeChanged) {
            onImeUpdated(imeBottomDp, liveHeightDp, imeVisible, false, progress)
        }
        onWindowInsetsUpdated(
            windowInsets,
            isEdgeToEdge,
            lastClosedBottomInsetPx,
            false,
            progress,
        )
    }
}
