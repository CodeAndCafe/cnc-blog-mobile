package com.codeandcafe.blog

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class KeyboardMetricsHelpersTest {

    @Test
    fun computeKeyboardMetrics_subtractsNavBarAndRoundsToDp() {
        // 3x density phone: 960px IME bottom - 72px nav bar = 888px = 296dp
        val standard = MobileWebViewHost.computeKeyboardMetrics(
            imeBottomPx = 960,
            navBottomPx = 72,
            density = 3f,
            imeTypeVisible = true,
            persistedHeightDp = 0,
        )
        assertEquals(296, standard.liveHeightDp)
        assertEquals(296, standard.effectiveHeightDp)
        assertTrue(standard.visible)
        assertTrue(standard.measured)
        assertEquals(296, standard.shouldPersistDp)

        // Fractional density (420dpi = 2.625f): 779 / 2.625 = 296.76 -> rounds to 297
        val fractional = MobileWebViewHost.computeKeyboardMetrics(
            imeBottomPx = 842,
            navBottomPx = 63,
            density = 2.625f,
            imeTypeVisible = true,
            persistedHeightDp = 0,
        )
        assertEquals(297, fractional.liveHeightDp)
        assertEquals(297, fractional.effectiveHeightDp)
        assertEquals(297, fractional.shouldPersistDp)

        // Negative delta clamps to 0
        val negativeDelta = MobileWebViewHost.computeKeyboardMetrics(
            imeBottomPx = 40,
            navBottomPx = 72,
            density = 3f,
            imeTypeVisible = true,
            persistedHeightDp = 0,
        )
        assertEquals(0, negativeDelta.liveHeightDp)
        assertEquals(0, negativeDelta.effectiveHeightDp)
        assertFalse(negativeDelta.visible)
        assertFalse(negativeDelta.measured)
        assertNull(negativeDelta.shouldPersistDp)

        // Invalid densities safely fall back to 1f without NaN/crash
        val zeroDensity = MobileWebViewHost.computeKeyboardMetrics(
            imeBottomPx = 300,
            navBottomPx = 20,
            density = 0f,
            imeTypeVisible = true,
            persistedHeightDp = 0,
        )
        assertEquals(280, zeroDensity.liveHeightDp)
        assertEquals(280, zeroDensity.effectiveHeightDp)

        val nanDensity = MobileWebViewHost.computeKeyboardMetrics(
            imeBottomPx = 300,
            navBottomPx = 20,
            density = Float.NaN,
            imeTypeVisible = true,
            persistedHeightDp = 0,
        )
        assertEquals(280, nanDensity.liveHeightDp)
    }

    @Test
    fun computeKeyboardMetrics_enforcesVisiblePersistThresholdsAndClamping() {
        // Below 120dp visibility threshold (accessory bar): not visible, does not overwrite persisted
        val tinyBar = MobileWebViewHost.computeKeyboardMetrics(
            imeBottomPx = 429, // (429 - 72) / 3 = 119dp
            navBottomPx = 72,
            density = 3f,
            imeTypeVisible = true,
            persistedHeightDp = 312,
        )
        assertEquals(119, tinyBar.liveHeightDp)
        assertFalse(tinyBar.visible)
        assertNull(tinyBar.shouldPersistDp)
        assertEquals(312, tinyBar.effectiveHeightDp)
        assertTrue(tinyBar.measured)

        // 120..159dp: visible, but ignored for persistence so tiny bars never shrink persisted height
        val shortBar = MobileWebViewHost.computeKeyboardMetrics(
            imeBottomPx = 432, // (432 - 72) / 3 = 120dp
            navBottomPx = 72,
            density = 3f,
            imeTypeVisible = true,
            persistedHeightDp = 312,
        )
        assertEquals(120, shortBar.liveHeightDp)
        assertTrue(shortBar.visible)
        assertNull(shortBar.shouldPersistDp)
        assertEquals(312, shortBar.effectiveHeightDp)
        assertTrue(shortBar.measured)

        val belowPersist = MobileWebViewHost.computeKeyboardMetrics(
            imeBottomPx = 549, // (549 - 72) / 3 = 159dp
            navBottomPx = 72,
            density = 3f,
            imeTypeVisible = true,
            persistedHeightDp = 312,
        )
        assertEquals(159, belowPersist.liveHeightDp)
        assertTrue(belowPersist.visible)
        assertNull(belowPersist.shouldPersistDp)
        assertEquals(312, belowPersist.effectiveHeightDp)

        // 160..179dp: triggers persistence and clamps up to 180dp
        val compactKeyboard = MobileWebViewHost.computeKeyboardMetrics(
            imeBottomPx = 552, // (552 - 72) / 3 = 160dp
            navBottomPx = 72,
            density = 3f,
            imeTypeVisible = true,
            persistedHeightDp = 0,
        )
        assertEquals(160, compactKeyboard.liveHeightDp)
        assertTrue(compactKeyboard.visible)
        assertEquals(180, compactKeyboard.shouldPersistDp)
        assertEquals(180, compactKeyboard.effectiveHeightDp)
        assertTrue(compactKeyboard.measured)

        // Oversized keyboard (> 520dp): clamps down to 520dp
        val oversizedKeyboard = MobileWebViewHost.computeKeyboardMetrics(
            imeBottomPx = 1992, // (1992 - 72) / 3 = 640dp
            navBottomPx = 72,
            density = 3f,
            imeTypeVisible = true,
            persistedHeightDp = 312,
        )
        assertEquals(640, oversizedKeyboard.liveHeightDp)
        assertTrue(oversizedKeyboard.visible)
        assertEquals(520, oversizedKeyboard.shouldPersistDp)
        assertEquals(520, oversizedKeyboard.effectiveHeightDp)
        assertTrue(oversizedKeyboard.measured)

        // imeTypeVisible = false always reports visible = false and skips persistence
        val staleHidden = MobileWebViewHost.computeKeyboardMetrics(
            imeBottomPx = 960,
            navBottomPx = 72,
            density = 3f,
            imeTypeVisible = false,
            persistedHeightDp = 305,
        )
        assertFalse(staleHidden.visible)
        assertNull(staleHidden.shouldPersistDp)
        assertEquals(305, staleHidden.effectiveHeightDp)
        assertTrue(staleHidden.measured)
    }

    @Test
    fun computeKeyboardMetrics_handlesFreshUnmeasuredAndClosedStates() {
        val fresh = MobileWebViewHost.computeKeyboardMetrics(
            imeBottomPx = 0,
            navBottomPx = 72,
            density = 3f,
            imeTypeVisible = false,
            persistedHeightDp = 0,
        )
        assertEquals(0, fresh.liveHeightDp)
        assertEquals(0, fresh.effectiveHeightDp)
        assertFalse(fresh.visible)
        assertFalse(fresh.measured)
        assertNull(fresh.shouldPersistDp)

        val closedAfterMeasured = MobileWebViewHost.computeKeyboardMetrics(
            imeBottomPx = 0,
            navBottomPx = 72,
            density = 3f,
            imeTypeVisible = false,
            persistedHeightDp = 318,
        )
        assertEquals(0, closedAfterMeasured.liveHeightDp)
        assertEquals(318, closedAfterMeasured.effectiveHeightDp)
        assertFalse(closedAfterMeasured.visible)
        assertTrue(closedAfterMeasured.measured)
        assertNull(closedAfterMeasured.shouldPersistDp)

        // Corrupt out-of-range persisted value is ignored safely
        val corruptPersisted = MobileWebViewHost.computeKeyboardMetrics(
            imeBottomPx = 0,
            navBottomPx = 72,
            density = 3f,
            imeTypeVisible = false,
            persistedHeightDp = 42,
        )
        assertEquals(0, corruptPersisted.effectiveHeightDp)
        assertFalse(corruptPersisted.measured)
    }

    @Test
    fun buildKeyboardMetricsJs_matchesExactBridgeContract() {
        val visibleJs = MobileWebViewHost.buildKeyboardMetricsJs(
            effectiveHeightDp = 318,
            visible = true,
            measured = true,
        )
        assertTrue(
            visibleJs.contains(
                "document.documentElement.style.setProperty('--cnc-keyboard-height','318px');",
            ),
        )
        assertTrue(visibleJs.contains("window.__CNC_KEYBOARD_HEIGHT_DP__=318;"))
        assertTrue(
            visibleJs.contains(
                "window.dispatchEvent(new CustomEvent('cnc-keyboard-metrics',{detail:{heightDp:318,visible:true,measured:true}}));",
            ),
        )

        val hiddenMeasuredJs = MobileWebViewHost.buildKeyboardMetricsJs(
            effectiveHeightDp = 318,
            visible = false,
            measured = true,
        )
        assertTrue(
            hiddenMeasuredJs.contains(
                "document.documentElement.style.setProperty('--cnc-keyboard-height','318px');",
            ),
        )
        assertTrue(hiddenMeasuredJs.contains("window.__CNC_KEYBOARD_HEIGHT_DP__=318;"))
        assertTrue(
            hiddenMeasuredJs.contains(
                "window.dispatchEvent(new CustomEvent('cnc-keyboard-metrics',{detail:{heightDp:318,visible:false,measured:true}}));",
            ),
        )

        val unmeasuredJs = MobileWebViewHost.buildKeyboardMetricsJs(
            effectiveHeightDp = 0,
            visible = false,
            measured = false,
        )
        assertTrue(
            unmeasuredJs.contains(
                "document.documentElement.style.removeProperty('--cnc-keyboard-height');",
            ),
        )
        assertFalse(unmeasuredJs.contains("'0px'"))
        assertTrue(unmeasuredJs.contains("window.__CNC_KEYBOARD_HEIGHT_DP__=0;"))
        assertTrue(
            unmeasuredJs.contains(
                "window.dispatchEvent(new CustomEvent('cnc-keyboard-metrics',{detail:{heightDp:0,visible:false,measured:false}}));",
            ),
        )
    }

    @Test
    fun securePrefsVault_keyboardHeightConstantsMatchSpec() {
        assertEquals("last_keyboard_height_dp", SecurePrefsVault.KEY_LAST_KEYBOARD_HEIGHT_DP)
        assertEquals(180, SecurePrefsVault.MIN_PERSISTED_KEYBOARD_HEIGHT_DP)
        assertEquals(520, SecurePrefsVault.MAX_PERSISTED_KEYBOARD_HEIGHT_DP)
    }
}
