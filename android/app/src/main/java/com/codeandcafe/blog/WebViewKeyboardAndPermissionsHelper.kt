package com.codeandcafe.blog

import android.net.Uri
import android.os.Build
import android.webkit.PermissionRequest
import androidx.appcompat.app.AppCompatActivity
import kotlin.math.ceil
import kotlin.math.roundToInt

/**
 * Pure keyboard metrics, safe-area inset math, and WebRTC WebView permission request
 * helpers extracted from [MobileWebViewHost].
 */
internal object WebViewKeyboardMetricsHelper {

    fun resolveSafeAreaInsetsDp(
        topPx: Int,
        bottomPx: Int,
        density: Float,
        imeVisible: Boolean,
    ): Pair<Int, Int> {
        val safeDensity = if (density.isFinite() && density > 0f) density else 1f
        val topDp = ceil(topPx.coerceAtLeast(0) / safeDensity).toInt().coerceAtLeast(0)
        val bottomDp = if (imeVisible) {
            0
        } else {
            ceil(bottomPx.coerceAtLeast(0) / safeDensity).toInt().coerceAtLeast(0)
        }
        return topDp to bottomDp
    }

    fun shouldDeferInitialWebViewMount(
        sdkInt: Int,
        initialTopDp: Int,
        initialBottomDp: Int,
    ): Boolean {
        return sdkInt >= Build.VERSION_CODES.R && initialTopDp <= 0 && initialBottomDp <= 0
    }

    fun computeImeBottomDp(density: Float, imeBottomPx: Int, imeVisible: Boolean): Int {
        if (!imeVisible || imeBottomPx <= 0) {
            return 0
        }
        val safeDensity = density.takeIf { it > 0f } ?: 1f
        return ceil(imeBottomPx / safeDensity).toInt().coerceAtLeast(0)
    }

    internal data class KeyboardSlotMetrics(
        val liveImeHeightDp: Int,
        val effectiveTrayHeightDp: Int,
        val slotHeightDp: Int,
        val extraTrayHeightDp: Int,
        val doubleCrushDp: Int,
    )

    /**
     * Resolves how many bottom pixels must be subtracted from `imeBottomPx` to obtain the
     * keyboard height available for the inline tray slot:
     * - Edge-to-edge (API 30+ MainActivity): WebView sits behind the navigation bar and CSS
     *   adds `--safe-bottom` (`navBottomPx / density`) when the tray is open, so subtract
     *   `navBottomPx` to keep `trayHeight + safeBottom == imeBottom` within <= 2px.
     * - System-fitted (API < 30 MainActivity & BubbleChatActivity): `--safe-bottom` is 0 and
     *   DecorView often already consumes the navigation bar before `rootContainer` sees insets
     *   (while AndroidX `WindowInsetsCompat.Impl20` still reports `stableInsetBottom` in
     *   `navigationBars()`). Subtract ONLY `closedBottomInsetPx` (the actual bottom padding
     *   applied to `rootContainer` while the IME was hidden) so API < 30 never loses ~48dp.
     */
    fun resolveSubtractedBottomPx(
        isEdgeToEdge: Boolean,
        navBottomPx: Int,
        closedBottomInsetPx: Int,
    ): Int {
        return if (isEdgeToEdge) {
            navBottomPx.coerceAtLeast(0)
        } else {
            closedBottomInsetPx.coerceAtLeast(0)
        }
    }

    fun computeRootPaddingBottomPx(
        isEdgeToEdge: Boolean,
        imeBottomPx: Int,
        imeVisible: Boolean,
        closedBottomInsetPx: Int,
        isImeAnimating: Boolean,
    ): Int {
        val safeIme = if (isImeAnimating || imeVisible) imeBottomPx.coerceAtLeast(0) else 0
        return if (isEdgeToEdge) {
            safeIme
        } else {
            maxOf(closedBottomInsetPx.coerceAtLeast(0), safeIme)
        }
    }

    fun computeAnimatedKeyboardHeightDp(
        imeBottomPx: Int,
        subtractedBottomPx: Int,
        density: Float,
    ): Int {
        val safeDensity = if (density.isFinite() && density > 0f) density else 1f
        val keyboardPx = maxOf(0, imeBottomPx.coerceAtLeast(0) - subtractedBottomPx.coerceAtLeast(0))
        return (keyboardPx / safeDensity).roundToInt().coerceAtLeast(0)
    }

    /**
     * Slot reservation invariant: `slot = max(liveImeHeight, trayOpen ? trayHeight : 0)`.
     * Holds total bottom reservation constant with 0px double-crush across both per-frame
     * `WindowInsetsAnimationCompat.onProgress` frames (API 30+) and single-step OEM / API < 30
     * keyboard transitions that skip intermediate progress frames.
     */
    fun computeKeyboardSlotState(
        liveImeHeightDp: Int,
        trayHeightDp: Int,
        trayOpen: Boolean,
    ): KeyboardSlotMetrics {
        val safeLive = liveImeHeightDp.coerceAtLeast(0)
        val safeTray = if (trayOpen) trayHeightDp.coerceAtLeast(0) else 0
        val slot = maxOf(safeLive, safeTray)
        val extraTray = maxOf(0, slot - safeLive)
        val doubleCrush = maxOf(0, (safeLive + extraTray) - slot)
        return KeyboardSlotMetrics(
            liveImeHeightDp = safeLive,
            effectiveTrayHeightDp = safeTray,
            slotHeightDp = slot,
            extraTrayHeightDp = extraTray,
            doubleCrushDp = doubleCrush,
        )
    }

    fun computeKeyboardMetrics(
        imeBottomPx: Int,
        navBottomPx: Int,
        density: Float,
        imeTypeVisible: Boolean,
        persistedHeightDp: Int,
        isEdgeToEdge: Boolean = true,
        closedBottomInsetPx: Int = 0,
    ): MobileWebViewHost.Companion.KeyboardMetricsSnapshot {
        val safeDensity = if (density.isFinite() && density > 0f) density else 1f
        val subtractedBottomPx = resolveSubtractedBottomPx(
            isEdgeToEdge = isEdgeToEdge,
            navBottomPx = navBottomPx,
            closedBottomInsetPx = closedBottomInsetPx,
        )
        val keyboardPx = maxOf(0, imeBottomPx - subtractedBottomPx)
        val liveHeightDp = (keyboardPx / safeDensity).roundToInt().coerceAtLeast(0)
        val visible = imeTypeVisible && liveHeightDp >= MobileWebViewHost.MIN_VISIBLE_KEYBOARD_HEIGHT_DP

        val normalizedPersisted =
            if (persistedHeightDp in
                MobileWebViewHost.MIN_CLAMPED_KEYBOARD_HEIGHT_DP..MobileWebViewHost.MAX_CLAMPED_KEYBOARD_HEIGHT_DP
            ) {
                persistedHeightDp
            } else {
                0
            }

        val shouldPersistDp = if (visible && liveHeightDp >= MobileWebViewHost.MIN_PERSIST_KEYBOARD_HEIGHT_DP) {
            liveHeightDp.coerceIn(
                MobileWebViewHost.MIN_CLAMPED_KEYBOARD_HEIGHT_DP,
                MobileWebViewHost.MAX_CLAMPED_KEYBOARD_HEIGHT_DP,
            )
        } else {
            null
        }

        val effectiveHeightDp = shouldPersistDp ?: normalizedPersisted
        val measured = effectiveHeightDp > 0

        return MobileWebViewHost.Companion.KeyboardMetricsSnapshot(
            liveHeightDp = liveHeightDp,
            effectiveHeightDp = effectiveHeightDp,
            visible = visible,
            measured = measured,
            shouldPersistDp = shouldPersistDp,
        )
    }

    fun buildKeyboardMetricsJs(
        effectiveHeightDp: Int,
        visible: Boolean,
        measured: Boolean,
    ): String {
        val safeDp = effectiveHeightDp.coerceAtLeast(0)
        val jsVisible = if (visible) "true" else "false"
        val jsMeasured = if (measured) "true" else "false"
        val cssPropStatement = if (safeDp > 0) {
            "document.documentElement.style.setProperty('--cnc-keyboard-height','${safeDp}px');"
        } else {
            "document.documentElement.style.removeProperty('--cnc-keyboard-height');"
        }
        return "(function(){" +
            "try{" +
            "if(document&&document.documentElement&&document.documentElement.style){" +
            cssPropStatement +
            "}" +
            "window.__CNC_KEYBOARD_HEIGHT_DP__=$safeDp;" +
            "window.dispatchEvent(new CustomEvent('cnc-keyboard-metrics',{detail:{heightDp:$safeDp,visible:$jsVisible,measured:$jsMeasured}}));" +
            "}catch(_e){}" +
            "})()"
    }

    fun buildKeyboardMetricsJs(
        effectiveHeightDp: Int,
        liveHeightDp: Int,
        visible: Boolean,
        measured: Boolean,
        animating: Boolean,
        progress: Float,
    ): String {
        val safeDp = effectiveHeightDp.coerceAtLeast(0)
        val safeLiveDp = liveHeightDp.coerceAtLeast(0)
        val jsVisible = if (visible) "true" else "false"
        val jsMeasured = if (measured) "true" else "false"
        val jsAnimating = if (animating) "true" else "false"
        val clampedProgress = if (progress.isFinite()) {
            (progress.coerceIn(0f, 1f) * 1000f).roundToInt() / 1000f
        } else {
            if (visible) 1f else 0f
        }
        val cssPropStatement = if (safeDp > 0) {
            "document.documentElement.style.setProperty('--cnc-keyboard-height','${safeDp}px');"
        } else {
            "document.documentElement.style.removeProperty('--cnc-keyboard-height');"
        }
        val liveCssStatement =
            "document.documentElement.style.setProperty('--cnc-ime-live-height','${safeLiveDp}px');"
        return "(function(){" +
            "try{" +
            "if(document&&document.documentElement&&document.documentElement.style){" +
            cssPropStatement +
            liveCssStatement +
            "}" +
            "window.__CNC_KEYBOARD_HEIGHT_DP__=$safeDp;" +
            "window.__CNC_IME_LIVE_HEIGHT_DP__=$safeLiveDp;" +
            "window.dispatchEvent(new CustomEvent('cnc-keyboard-metrics',{detail:{heightDp:$safeDp,liveHeightDp:$safeLiveDp,visible:$jsVisible,measured:$jsMeasured,animating:$jsAnimating,progress:$clampedProgress}}));" +
            "}catch(_e){}" +
            "})()"
    }
}

/**
 * Mediates WebView [PermissionRequest] grants for LiveKit audio/video calls against
 * trusted origins and Android runtime permissions.
 */
internal class WebRtcPermissionController(
    private val activity: AppCompatActivity,
    private val isBubble: Boolean,
    private val getCallPermissions: () -> CallPermissionsStatus,
    private val onRequestCallPermissions: (Boolean) -> Boolean,
) {
    private var pendingRequest: PermissionRequest? = null

    fun handlePermissionRequest(request: PermissionRequest) {
        if (activity.isFinishing || activity.isDestroyed || !isTrustedCallOrigin(request.origin, isBubble)) {
            safeDeny(request)
            return
        }

        val requestedKnown = filterKnownWebRtcResources(request.resources)
        if (requestedKnown.isEmpty()) {
            safeDeny(request)
            return
        }

        val perms = getCallPermissions()
        val grantable = filterGrantableWebRtcResources(
            requestedResources = requestedKnown.toTypedArray(),
            hasMicrophonePermission = perms.microphone,
            hasCameraPermission = perms.camera,
        )
        if (grantable.size == requestedKnown.size) {
            safeGrant(request, grantable.toTypedArray())
            return
        }

        val previousPending = pendingRequest
        pendingRequest = request
        if (previousPending != null && previousPending !== request) {
            safeDeny(previousPending)
        }

        val requireCamera = requestedKnown.contains(MobileWebViewHost.WEBRTC_RESOURCE_VIDEO_CAPTURE)
        val launched = onRequestCallPermissions(requireCamera)
        if (!launched && pendingRequest === request) {
            pendingRequest = null
            if (grantable.isNotEmpty()) {
                safeGrant(request, grantable.toTypedArray())
            } else {
                safeDeny(request)
            }
        }
    }

    fun onPermissionRequestCanceled(request: PermissionRequest) {
        if (pendingRequest === request) {
            pendingRequest = null
        }
    }

    fun resolvePendingRequest() {
        val pending = pendingRequest ?: return
        pendingRequest = null
        if (activity.isFinishing || activity.isDestroyed || !isTrustedCallOrigin(pending.origin, isBubble)) {
            safeDeny(pending)
            return
        }
        val perms = getCallPermissions()
        val grantable = filterGrantableWebRtcResources(
            requestedResources = pending.resources,
            hasMicrophonePermission = perms.microphone,
            hasCameraPermission = perms.camera,
        )
        if (grantable.isNotEmpty()) {
            safeGrant(pending, grantable.toTypedArray())
        } else {
            safeDeny(pending)
        }
    }

    fun clearPendingRequest() {
        val pending = pendingRequest
        pendingRequest = null
        if (pending != null) {
            safeDeny(pending)
        }
    }

    private fun safeGrant(request: PermissionRequest, resources: Array<String>) {
        try {
            request.grant(resources)
        } catch (_: Throwable) {
            // Ignore stale or already-resolved WebView permission requests.
        }
    }

    private fun safeDeny(request: PermissionRequest) {
        try {
            request.deny()
        } catch (_: Throwable) {
            // Ignore stale or already-resolved WebView permission requests.
        }
    }

    companion object {
        fun isTrustedCallOrigin(scheme: String?, host: String?, isBubble: Boolean): Boolean {
            if (isBubble) return false
            return scheme.equals("https", ignoreCase = true) &&
                host.equals(MobileWebViewHost.APP_DOMAIN, ignoreCase = true)
        }

        fun isTrustedCallOrigin(origin: Uri?, isBubble: Boolean): Boolean {
            if (origin == null) return false
            return isTrustedCallOrigin(origin.scheme, origin.host, isBubble)
        }

        fun filterKnownWebRtcResources(requestedResources: Array<String>?): List<String> {
            if (requestedResources.isNullOrEmpty()) return emptyList()
            return requestedResources.distinct().filter { resource ->
                resource == MobileWebViewHost.WEBRTC_RESOURCE_AUDIO_CAPTURE ||
                    resource == MobileWebViewHost.WEBRTC_RESOURCE_VIDEO_CAPTURE
            }
        }

        fun filterGrantableWebRtcResources(
            requestedResources: Array<String>?,
            hasMicrophonePermission: Boolean,
            hasCameraPermission: Boolean,
        ): List<String> {
            if (requestedResources.isNullOrEmpty()) return emptyList()
            return requestedResources.distinct().filter { resource ->
                when (resource) {
                    MobileWebViewHost.WEBRTC_RESOURCE_AUDIO_CAPTURE -> hasMicrophonePermission
                    MobileWebViewHost.WEBRTC_RESOURCE_VIDEO_CAPTURE -> hasCameraPermission
                    else -> false
                }
            }
        }
    }
}
