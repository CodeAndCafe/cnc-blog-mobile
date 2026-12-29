package com.codeandcafe.blog

import android.os.Build
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BootInsetsAndSplashHelpersTest {

    @Test
    fun resolveSafeAreaInsetsDp_convertsPixelsToRoundedUpDpAndZerosBottomOnIme() {
        // 3x density: 108px status bar = 36dp, 72px nav bar = 24dp
        val normal = MobileWebViewHost.resolveSafeAreaInsetsDp(
            topPx = 108,
            bottomPx = 72,
            density = 3f,
            imeVisible = false,
        )
        assertEquals(36 to 24, normal)

        // Fractional density (2.625f): ceil(95 / 2.625) = 37dp, ceil(63 / 2.625) = 24dp
        val fractional = MobileWebViewHost.resolveSafeAreaInsetsDp(
            topPx = 95,
            bottomPx = 63,
            density = 2.625f,
            imeVisible = false,
        )
        assertEquals(37 to 24, fractional)

        // When IME is visible, bottom safe-area collapses to 0dp while top remains intact
        val withIme = MobileWebViewHost.resolveSafeAreaInsetsDp(
            topPx = 108,
            bottomPx = 72,
            density = 3f,
            imeVisible = true,
        )
        assertEquals(36 to 0, withIme)

        // Invalid/zero density and negative pixels safely clamp
        val badDensity = MobileWebViewHost.resolveSafeAreaInsetsDp(
            topPx = -12,
            bottomPx = 48,
            density = 0f,
            imeVisible = false,
        )
        assertEquals(0 to 48, badDensity)
    }

    @Test
    fun shouldDeferInitialWebViewMount_defersOnlyOnApi30PlusWhenInsetsNotYetPopulated() {
        assertTrue(
            MobileWebViewHost.shouldDeferInitialWebViewMount(
                sdkInt = Build.VERSION_CODES.R,
                initialTopDp = 0,
                initialBottomDp = 0,
            ),
        )
        assertFalse(
            MobileWebViewHost.shouldDeferInitialWebViewMount(
                sdkInt = Build.VERSION_CODES.R,
                initialTopDp = 36,
                initialBottomDp = 0,
            ),
        )
        assertFalse(
            MobileWebViewHost.shouldDeferInitialWebViewMount(
                sdkInt = Build.VERSION_CODES.R,
                initialTopDp = 0,
                initialBottomDp = 24,
            ),
        )
        assertFalse(
            MobileWebViewHost.shouldDeferInitialWebViewMount(
                sdkInt = Build.VERSION_CODES.Q,
                initialTopDp = 0,
                initialBottomDp = 0,
            ),
        )
    }

    @Test
    fun splashAndInsetsTimeoutsAreBoundedAgainstDeadlocks() {
        assertTrue(MobileWebViewHost.SPLASH_FAILSAFE_TIMEOUT_MS in 1500L..5000L)
        assertTrue(MobileWebViewHost.SPLASH_FADE_DURATION_MS in 80L..300L)
        assertTrue(MobileWebViewHost.INITIAL_INSETS_WAIT_FAILSAFE_MS in 50L..300L)
    }

    @Test
    fun splashTypographyConstantsPreventOemBoldClippingAndKeepExactSpelling() {
        assertEquals("Code & Cafe", MobileWebViewHost.CANONICAL_APP_NAME)
        assertEquals("Brewing Ideas. Building Futures.", MobileWebViewHost.CANONICAL_SPLASH_TAGLINE)
        assertEquals(5, MobileWebViewHost.findBrandAmpersandIndex(MobileWebViewHost.CANONICAL_APP_NAME))
        assertTrue(MobileWebViewHost.SPLASH_WORDMARK_LETTER_SPACING >= 0f)
        assertTrue(MobileWebViewHost.SPLASH_TEXT_HORIZONTAL_PADDING_DP >= 8)
    }

    @Test
    fun hideKeyboardFocusPolicyPreservesWebViewFocusWhenKeepingCaret() {
        assertFalse(MobileWebViewHost.shouldClearWebViewFocusOnKeyboardHide(keepCaretFocus = true))
        assertTrue(MobileWebViewHost.shouldClearWebViewFocusOnKeyboardHide(keepCaretFocus = false))
    }

    @Test
    fun shouldShowSplashOnPageStarted_matchesMobileAppOriginsOnly() {
        assertTrue(WebViewThemeAndIntentsHelper.shouldShowSplashOnPageStarted(MobileWebViewHost.ENTRY_URL))
        assertTrue(
            WebViewThemeAndIntentsHelper.shouldShowSplashOnPageStarted(
                "https://codeandcafe.com/_mobile/index.html?bubble=1",
            ),
        )
        assertTrue(
            WebViewThemeAndIntentsHelper.shouldShowSplashOnPageStarted(
                "HTTPS://CODEANDCAFE.COM/_MOBILE/index.html",
            ),
        )
        assertFalse(WebViewThemeAndIntentsHelper.shouldShowSplashOnPageStarted(null))
        assertFalse(WebViewThemeAndIntentsHelper.shouldShowSplashOnPageStarted(""))
        assertFalse(WebViewThemeAndIntentsHelper.shouldShowSplashOnPageStarted("about:blank"))
        assertFalse(
            WebViewThemeAndIntentsHelper.shouldShowSplashOnPageStarted("https://example.com/_mobile/index.html"),
        )
    }

    @Test
    fun resolvePresetCanvasColor_returnsExactCanvasColorForAll14PresetsInLightAndDarkModes() {
        val expected = mapOf(
            "apple-glass" to (0xFFF2F2F7.toInt() to 0xFF07080C.toInt()),
            "espresso-roast" to (0xFFF6F1EA.toInt() to 0xFF110D0B.toInt()),
            "cyber-indigo" to (0xFFF4F5FB.toInt() to 0xFF090D1F.toInt()),
            "matcha-zen" to (0xFFF2F5F0.toInt() to 0xFF0B120E.toInt()),
            "nordic-aurora" to (0xFFEEF3F8.toInt() to 0xFF0C131D.toInt()),
            "rose-noir" to (0xFFFAF2F4.toInt() to 0xFF141019.toInt()),
            "catppuccin" to (0xFFEFF1F5.toInt() to 0xFF181825.toInt()),
            "tokyo-night" to (0xFFECEEF5.toInt() to 0xFF1A1B26.toInt()),
            "dracula" to (0xFFF5F0DC.toInt() to 0xFF21222C.toInt()),
            "gruvbox" to (0xFFF5EDCC.toInt() to 0xFF1D2021.toInt()),
            "solarized" to (0xFFFDF6E3.toInt() to 0xFF002B36.toInt()),
            "kanagawa" to (0xFFF2ECBC.toInt() to 0xFF1F1F28.toInt()),
            "monokai-pro" to (0xFFF5EFEC.toInt() to 0xFF2D2A2E.toInt()),
            "geist-mono" to (0xFFFAFAFA.toInt() to 0xFF000000.toInt()),
        )

        assertEquals(14, expected.size)
        for ((preset, pair) in expected) {
            assertEquals(
                "Light canvas mismatch for $preset",
                pair.first,
                WebViewThemeAndIntentsHelper.resolvePresetCanvasColor(isLight = true, preset = preset),
            )
            assertEquals(
                "Dark canvas mismatch for $preset",
                pair.second,
                WebViewThemeAndIntentsHelper.resolvePresetCanvasColor(isLight = false, preset = preset),
            )
        }
        // Unknown preset falls back cleanly to apple-glass canvas colors (never pure white #FFFFFFFF)
        assertEquals(
            MobileWebViewHost.COLOR_BG_LIGHT,
            WebViewThemeAndIntentsHelper.resolvePresetCanvasColor(isLight = true, preset = "unknown"),
        )
        assertEquals(
            MobileWebViewHost.COLOR_BG_DARK,
            WebViewThemeAndIntentsHelper.resolvePresetCanvasColor(isLight = false, preset = "unknown"),
        )
    }
}
