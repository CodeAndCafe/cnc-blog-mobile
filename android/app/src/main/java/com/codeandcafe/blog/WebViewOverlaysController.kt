package com.codeandcafe.blog

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.text.LineBreaker
import android.os.Build
import android.os.Looper
import android.text.Layout
import android.text.SpannableString
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

/**
 * Manages the native boot splash overlay (zero-jitter handoff to web ready)
 * and the fallback error/retry overlay hosted inside [MobileWebViewHost].
 */
internal class WebViewOverlaysController(
    private val activity: AppCompatActivity,
    private val isBubble: Boolean,
    private val onRetryMount: () -> Unit,
) {
    private var rootContainer: FrameLayout? = null
    private var splashOverlay: FrameLayout? = null
    private var splashBadgeView: FrameLayout? = null
    private var splashIconView: ImageView? = null
    private var splashWordmarkView: TextView? = null
    private var splashTaglineView: TextView? = null
    private var errorOverlay: LinearLayout? = null
    private var errorTitleView: TextView? = null
    private var errorMessageView: TextView? = null

    @Volatile
    private var splashDismissed: Boolean = false

    private var splashFailsafeRunnable: Runnable? = null

    fun isSplashVisible(): Boolean {
        val overlay = splashOverlay ?: return false
        return !splashDismissed && overlay.visibility == View.VISIBLE
    }

    fun installOverlays(root: FrameLayout) {
        rootContainer = root
        val splash = buildSplashOverlay()
        val error = buildErrorOverlay()
        splashOverlay = splash
        errorOverlay = error
        root.addView(splash)
        root.addView(error)
    }

    fun updateSplashTheme(isLight: Boolean, bgColor: Int) {
        val overlay = splashOverlay ?: return
        overlay.setBackgroundColor(bgColor)
        val fgColor = if (isLight) Color.parseColor("#1C1C1E") else Color.parseColor("#F5F5F7")
        val ampColor = if (isLight) Color.parseColor("#A85218") else MobileWebViewHost.COLOR_AMBER
        val mutedColor = if (isLight) Color.parseColor("#636366") else Color.parseColor("#A1A1A6")

        errorOverlay?.setBackgroundColor(bgColor)
        errorTitleView?.setTextColor(fgColor)
        errorMessageView?.setTextColor(mutedColor)

        if (isBubble) return

        val badgeBg = GradientDrawable().apply {
            cornerRadius = dp(24).toFloat()
            if (isLight) {
                setColor(Color.argb(180, 255, 255, 255))
                setStroke(dp(1), Color.argb(30, 28, 28, 30))
            } else {
                setColor(Color.argb(140, 28, 29, 36))
                setStroke(dp(1), Color.argb(46, 255, 255, 255))
            }
        }
        splashBadgeView?.background = badgeBg
        splashIconView?.setImageResource(
            if (isLight) R.drawable.ic_splash_brand_light else R.drawable.ic_splash_brand_dark,
        )

        val brandText = activity.getString(R.string.app_name)
        val spannable = SpannableString(brandText)
        val ampIdx = MobileWebViewHost.findBrandAmpersandIndex(brandText)
        if (ampIdx >= 0) {
            spannable.setSpan(
                ForegroundColorSpan(ampColor),
                ampIdx,
                ampIdx + 1,
                Spanned.SPAN_EXCLUSIVE_EXCLUSIVE,
            )
        }
        splashWordmarkView?.setTextColor(fgColor)
        splashWordmarkView?.text = spannable
        splashTaglineView?.setTextColor(mutedColor)
    }

    fun cancelSplashFailsafe() {
        val pending = splashFailsafeRunnable
        splashFailsafeRunnable = null
        val root = rootContainer
        if (pending != null && root != null) {
            root.removeCallbacks(pending)
        }
    }

    fun showSplashOverlay() {
        val overlay = splashOverlay ?: return
        val root = rootContainer ?: return
        cancelSplashFailsafe()
        splashDismissed = false
        overlay.animate().cancel()
        overlay.alpha = 1f
        overlay.visibility = View.VISIBLE
        val failsafe = Runnable {
            if (!activity.isFinishing && !activity.isDestroyed) {
                dismissSplashOverlay(immediate = false)
            }
        }
        splashFailsafeRunnable = failsafe
        root.postDelayed(failsafe, MobileWebViewHost.SPLASH_FAILSAFE_TIMEOUT_MS)
    }

    fun dismissSplashOverlay(immediate: Boolean = false) {
        val runDismiss = {
            val overlay = splashOverlay
            if (!activity.isDestroyed && overlay != null && !splashDismissed) {
                splashDismissed = true
                cancelSplashFailsafe()
                overlay.animate().cancel()
                val shouldAnimate =
                    !immediate &&
                        !isBubble &&
                        overlay.visibility == View.VISIBLE &&
                        ValueAnimator.areAnimatorsEnabled()
                if (!shouldAnimate) {
                    overlay.alpha = 0f
                    overlay.visibility = View.GONE
                } else {
                    overlay.animate()
                        .alpha(0f)
                        .setDuration(MobileWebViewHost.SPLASH_FADE_DURATION_MS)
                        .setListener(
                            object : AnimatorListenerAdapter() {
                                override fun onAnimationEnd(animation: Animator) {
                                    overlay.visibility = View.GONE
                                    overlay.animate().setListener(null)
                                }

                                override fun onAnimationCancel(animation: Animator) {
                                    overlay.visibility = View.GONE
                                    overlay.animate().setListener(null)
                                }
                            },
                        )
                        .start()
                }
            }
        }
        if (Looper.myLooper() == Looper.getMainLooper()) {
            runDismiss()
        } else {
            activity.runOnUiThread(runDismiss)
        }
    }

    fun showErrorOverlay(message: String) {
        dismissSplashOverlay(immediate = true)
        errorMessageView?.text = message
        errorOverlay?.visibility = View.VISIBLE
    }

    fun hideErrorOverlay() {
        errorOverlay?.visibility = View.GONE
    }

    private fun buildSplashOverlay(): FrameLayout {
        val overlay = FrameLayout(activity).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            )
            visibility = View.VISIBLE
            alpha = 1f
            isClickable = true
            isFocusable = false
        }

        if (isBubble) {
            splashBadgeView = null
            splashIconView = null
            splashWordmarkView = null
            splashTaglineView = null
            return overlay
        }

        val content = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER,
            )
            setPadding(dp(24), dp(28), dp(24), dp(28))
            clipChildren = false
            clipToPadding = false
        }

        val badge = FrameLayout(activity).apply {
            layoutParams = LinearLayout.LayoutParams(dp(78), dp(78)).apply {
                gravity = Gravity.CENTER_HORIZONTAL
            }
        }

        val icon = ImageView(activity).apply {
            layoutParams = FrameLayout.LayoutParams(dp(46), dp(46), Gravity.CENTER)
            scaleType = ImageView.ScaleType.FIT_CENTER
            contentDescription = null
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }
        badge.addView(icon)

        val horizontalPadPx = dp(MobileWebViewHost.SPLASH_TEXT_HORIZONTAL_PADDING_DP)

        val wordmark = TextView(activity).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 24f)
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            gravity = Gravity.CENTER_HORIZONTAL
            textAlignment = View.TEXT_ALIGNMENT_CENTER
            letterSpacing = MobileWebViewHost.SPLASH_WORDMARK_LETTER_SPACING
            includeFontPadding = true
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                breakStrategy = LineBreaker.BREAK_STRATEGY_SIMPLE
            }
            hyphenationFrequency = Layout.HYPHENATION_FREQUENCY_NONE
            ellipsize = null
            setPadding(horizontalPadPx, dp(18), horizontalPadPx, 0)
        }

        val tagline = TextView(activity).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            text = activity.getString(R.string.splash_tagline)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            gravity = Gravity.CENTER_HORIZONTAL
            textAlignment = View.TEXT_ALIGNMENT_CENTER
            letterSpacing = 0f
            includeFontPadding = true
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                breakStrategy = LineBreaker.BREAK_STRATEGY_SIMPLE
            }
            hyphenationFrequency = Layout.HYPHENATION_FREQUENCY_NONE
            ellipsize = null
            setPadding(horizontalPadPx, dp(6), horizontalPadPx, 0)
        }

        content.addView(badge)
        content.addView(wordmark)
        content.addView(tagline)
        overlay.addView(content)

        splashBadgeView = badge
        splashIconView = icon
        splashWordmarkView = wordmark
        splashTaglineView = tagline
        return overlay
    }

    private fun buildErrorOverlay(): LinearLayout {
        val layout = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(MobileWebViewHost.COLOR_BG_DARK)
            setPadding(dp(28), dp(28), dp(28), dp(28))
            visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            )
        }

        val brandView = TextView(activity).apply {
            text = activity.getString(R.string.app_name)
            setTextColor(MobileWebViewHost.COLOR_AMBER)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
        }

        val titleView = TextView(activity).apply {
            text = activity.getString(R.string.error_title)
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
            setPadding(0, dp(12), 0, dp(8))
        }
        errorTitleView = titleView

        val messageView = TextView(activity).apply {
            text = activity.getString(R.string.error_page_failed)
            setTextColor(Color.parseColor("#CBD5E1"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, dp(20))
        }
        errorMessageView = messageView

        val retryBg = GradientDrawable().apply {
            setColor(MobileWebViewHost.COLOR_AMBER)
            cornerRadius = dp(12).toFloat()
        }

        val retryButton = Button(activity).apply {
            text = activity.getString(R.string.error_retry)
            isAllCaps = false
            setTextColor(MobileWebViewHost.COLOR_BG_DARK)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setTypeface(typeface, Typeface.BOLD)
            background = retryBg
            setPadding(dp(28), dp(12), dp(28), dp(12))
            setOnClickListener { onRetryMount() }
        }

        layout.addView(brandView)
        layout.addView(titleView)
        layout.addView(messageView)
        layout.addView(retryButton)
        return layout
    }

    private fun dp(value: Int): Int {
        return WebViewThemeAndIntentsHelper.dp(activity, value)
    }
}
