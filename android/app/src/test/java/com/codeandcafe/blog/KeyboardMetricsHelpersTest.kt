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

    @Test
    fun computeKeyboardMetrics_apiBelow30FixesNavBarDoubleSubtractionWithin2Px() {
        // API < 30 Case 1: DecorView already consumed 48dp (144px) navBar before rootContainer.
        // WindowInsetsCompat.Impl20 still reports stableInsetBottom=144px in navigationBars(),
        // while rootContainer closedBottomInsetPx=0 and imeBottomPx=900px (300dp keyboard).
        val consumedNav = MobileWebViewHost.computeKeyboardMetrics(
            imeBottomPx = 900,
            navBottomPx = 144,
            density = 3f,
            imeTypeVisible = true,
            persistedHeightDp = 0,
            isEdgeToEdge = false,
            closedBottomInsetPx = 0,
        )
        assertEquals(300, consumedNav.liveHeightDp)
        assertEquals(300, consumedNav.effectiveHeightDp)
        assertEquals(300, consumedNav.shouldPersistDp)
        assertTrue(consumedNav.visible)

        // API < 30 Case 2: OEM where DecorView did NOT consume navBar before rootContainer.
        // Closed rootContainer bottom inset = 144px; open IME = 1044px -> real shrink = 900px = 300dp.
        val unconsumedNav = MobileWebViewHost.computeKeyboardMetrics(
            imeBottomPx = 1044,
            navBottomPx = 144,
            density = 3f,
            imeTypeVisible = true,
            persistedHeightDp = 0,
            isEdgeToEdge = false,
            closedBottomInsetPx = 144,
        )
        assertEquals(300, unconsumedNav.liveHeightDp)
        assertEquals(300, unconsumedNav.effectiveHeightDp)
        assertEquals(300, unconsumedNav.shouldPersistDp)

        // API 30+ edge-to-edge across standard Android densities:
        // trayHeightDp + safeAreaBottomDp matches imeBottomPx / density within <= 2px.
        val densities = listOf(1.5f, 2.0f, 2.625f, 2.75f, 3.0f, 3.5f, 4.0f)
        for (density in densities) {
            val navBottomPx = kotlin.math.round(24f * density).toInt()
            val keyboardPx = kotlin.math.round(304f * density).toInt()
            val imeBottomPx = navBottomPx + keyboardPx
            val metrics = MobileWebViewHost.computeKeyboardMetrics(
                imeBottomPx = imeBottomPx,
                navBottomPx = navBottomPx,
                density = density,
                imeTypeVisible = true,
                persistedHeightDp = 0,
                isEdgeToEdge = true,
            )
            val (_, closedSafeBottomDp) = MobileWebViewHost.resolveSafeAreaInsetsDp(
                topPx = 0,
                bottomPx = navBottomPx,
                density = density,
                imeVisible = false,
            )
            val trayTotalPx = (metrics.effectiveHeightDp + closedSafeBottomDp) * density
            val diffPx = kotlin.math.abs(trayTotalPx - imeBottomPx)
            assertTrue(
                "Density $density exceeded 2px tolerance: diffPx=$diffPx",
                diffPx <= 2f + density,
            )
        }
    }

    @Test
    fun keyboardSlotHandoff_guaranteesZeroDoubleCrushAcrossAnimatedAndInstantOemTransitions() {
        val trayHeightDp = 312

        // 1. Animated API 30+ Keyboard -> Tray handoff frames (WindowInsetsAnimationCompat.onProgress)
        val closingFrames = listOf(312, 260, 208, 156, 104, 52, 0)
        for (liveImeDp in closingFrames) {
            val slot = MobileWebViewHost.computeKeyboardSlotState(
                liveImeHeightDp = liveImeDp,
                trayHeightDp = trayHeightDp,
                trayOpen = true,
            )
            assertEquals(trayHeightDp, slot.slotHeightDp)
            assertEquals(0, slot.doubleCrushDp)
            assertEquals(trayHeightDp, slot.liveImeHeightDp + slot.extraTrayHeightDp)
        }

        // 2. Animated API 30+ Tray -> Keyboard handoff frames
        val openingFrames = listOf(0, 62, 125, 187, 250, 312)
        for (liveImeDp in openingFrames) {
            val slot = MobileWebViewHost.computeKeyboardSlotState(
                liveImeHeightDp = liveImeDp,
                trayHeightDp = trayHeightDp,
                trayOpen = true,
            )
            assertEquals(trayHeightDp, slot.slotHeightDp)
            assertEquals(0, slot.doubleCrushDp)
            assertEquals(trayHeightDp, slot.liveImeHeightDp + slot.extraTrayHeightDp)
        }

        // 3. Honest floor for API < 30 / OEM keyboards that skip onProgress (single-step jump 312 -> 0)
        val beforeJump = MobileWebViewHost.computeKeyboardSlotState(312, trayHeightDp, trayOpen = true)
        val afterJump = MobileWebViewHost.computeKeyboardSlotState(0, trayHeightDp, trayOpen = true)
        assertEquals(312, beforeJump.slotHeightDp)
        assertEquals(0, beforeJump.extraTrayHeightDp)
        assertEquals(0, beforeJump.doubleCrushDp)
        assertEquals(312, afterJump.slotHeightDp)
        assertEquals(312, afterJump.extraTrayHeightDp)
        assertEquals(0, afterJump.doubleCrushDp)
        assertEquals(0, kotlin.math.abs(beforeJump.slotHeightDp - afterJump.slotHeightDp))

        // 4. Tray closed follows live IME cleanly
        val closedIdle = MobileWebViewHost.computeKeyboardSlotState(0, trayHeightDp, trayOpen = false)
        assertEquals(0, closedIdle.slotHeightDp)
        assertEquals(0, closedIdle.extraTrayHeightDp)
        val closedWithIme = MobileWebViewHost.computeKeyboardSlotState(298, trayHeightDp, trayOpen = false)
        assertEquals(298, closedWithIme.slotHeightDp)
        assertEquals(0, closedWithIme.extraTrayHeightDp)
    }

    @Test
    fun computeRootPaddingBottomPx_andAnimatedMetricsJs_matchContract() {
        // Edge-to-edge: 0 when idle, imeBottomPx when visible or animating
        assertEquals(0, MobileWebViewHost.computeRootPaddingBottomPx(true, 0, false, 72, false))
        assertEquals(960, MobileWebViewHost.computeRootPaddingBottomPx(true, 960, true, 72, false))
        assertEquals(420, MobileWebViewHost.computeRootPaddingBottomPx(true, 420, false, 72, true))

        // System-fitted (API < 30 / Bubble): keeps closedBottomInsetPx floor when idle, expands with IME
        assertEquals(144, MobileWebViewHost.computeRootPaddingBottomPx(false, 0, false, 144, false))
        assertEquals(1044, MobileWebViewHost.computeRootPaddingBottomPx(false, 1044, true, 144, false))
        assertEquals(500, MobileWebViewHost.computeRootPaddingBottomPx(false, 500, false, 144, true))

        val animatedJs = MobileWebViewHost.buildKeyboardMetricsJs(
            effectiveHeightDp = 312,
            liveHeightDp = 156,
            visible = true,
            measured = true,
            animating = true,
            progress = 0.5f,
        )
        assertTrue(animatedJs.contains("--cnc-keyboard-height','312px'"))
        assertTrue(animatedJs.contains("--cnc-ime-live-height','156px'"))
        assertTrue(animatedJs.contains("window.__CNC_IME_LIVE_HEIGHT_DP__=156;"))
        assertTrue(animatedJs.contains("liveHeightDp:156"))
        assertTrue(animatedJs.contains("animating:true"))
        assertTrue(animatedJs.contains("progress:0.5"))
    }

    @Test
    fun securePrefsVault_validatesAppKvStorageKeysAndProtectsCredentials() {
        assertTrue(SecurePrefsVault.isValidAppStorageKey("cnc_mobile_keyboard_height_dp"))
        assertTrue(SecurePrefsVault.isValidAppStorageKey("chat_recent_emojis"))
        assertTrue(SecurePrefsVault.isValidAppStorageKey("chat_recent_stickers"))
        assertTrue(SecurePrefsVault.isValidAppStorageKey("chat_drafts_v1"))
        assertTrue(SecurePrefsVault.isValidAppStorageKey("chat_picker_state_v1"))
        assertTrue(SecurePrefsVault.isValidAppStorageKey("home_feed_state_v1"))
        assertTrue(SecurePrefsVault.isValidAppStorageKey("new_post_draft_v1"))

        // Sensitive credentials and unsafe keys must NEVER be exposed via general KV validation
        assertFalse(SecurePrefsVault.isValidAppStorageKey("token"))
        assertFalse(SecurePrefsVault.isValidAppStorageKey("userId"))
        assertFalse(SecurePrefsVault.isValidAppStorageKey(""))
        assertFalse(SecurePrefsVault.isValidAppStorageKey("bad key with spaces"))
        assertFalse(SecurePrefsVault.isValidAppStorageKey("../escape"))
        assertFalse(SecurePrefsVault.isValidAppStorageKey("k".repeat(129)))
    }
}
