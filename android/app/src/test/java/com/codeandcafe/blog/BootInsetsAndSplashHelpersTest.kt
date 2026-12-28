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
}
