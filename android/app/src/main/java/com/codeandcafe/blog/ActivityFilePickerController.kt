package com.codeandcafe.blog

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.webkit.ValueCallback
import androidx.activity.result.ActivityResultLauncher
import androidx.appcompat.app.AppCompatActivity

/**
 * Coordinates ActivityResult-based multi-select photo/video uploads and standard WebView
 * `<input type="file">` chooser callbacks for [MainActivity].
 */
internal class ActivityFilePickerController(
    private val activity: AppCompatActivity,
    private val vaultProvider: () -> SecurePrefsVault,
    private val webViewHostProvider: () -> MobileWebViewHost,
    private val bridgeFilePickerLauncher: ActivityResultLauncher<Intent>,
    private val webViewFileChooserLauncher: ActivityResultLauncher<Array<String>>,
) {
    private var pendingFileUploadRequest: NativeFileBridgeHelper.FilePickAndUploadRequest? = null
    private var pendingWebViewFileCallback: ValueCallback<Array<Uri>>? = null

    fun startPickAndUploadFile(requestJson: String): Boolean {
        if (activity.isFinishing || activity.isDestroyed) return false
        val request = NativeFileBridgeHelper.parsePickAndUploadRequest(requestJson) ?: return false
        if (!NativeFileBridgeHelper.isTrustedUploadUrl(request.uploadUrl)) {
            webViewHostProvider().dispatchFileUploadResult(
                NativeFileBridgeHelper.FilePickAndUploadResult
                    .failure(request.requestId, "invalid_url")
                    .toJsonString(),
            )
            return true
        }
        activity.runOnUiThread {
            if (activity.isFinishing || activity.isDestroyed) return@runOnUiThread
            pendingFileUploadRequest?.let { previous ->
                webViewHostProvider().dispatchFileUploadResult(
                    NativeFileBridgeHelper.FilePickAndUploadResult
                        .cancelled(previous.requestId)
                        .toJsonString(),
                )
            }
            pendingFileUploadRequest = request
            val pickerIntent = NativeFileBridgeHelper.buildPickerIntent(activity, request)
            try {
                bridgeFilePickerLauncher.launch(pickerIntent)
            } catch (_: Throwable) {
                try {
                    val fallbackIntent =
                        NativeFileBridgeHelper.buildOpenDocumentFallbackIntent(request)
                    bridgeFilePickerLauncher.launch(fallbackIntent)
                } catch (_: Throwable) {
                    pendingFileUploadRequest = null
                    webViewHostProvider().dispatchFileUploadResult(
                        NativeFileBridgeHelper.FilePickAndUploadResult
                            .failure(request.requestId, "picker_unavailable")
                            .toJsonString(),
                    )
                }
            }
        }
        return true
    }

    fun handleBridgeFilesPicked(resultCode: Int, data: Intent?) {
        val request = pendingFileUploadRequest ?: return
        pendingFileUploadRequest = null
        if (resultCode != Activity.RESULT_OK) {
            webViewHostProvider().dispatchFileUploadResult(
                NativeFileBridgeHelper.FilePickAndUploadResult
                    .cancelled(request.requestId)
                    .toJsonString(),
            )
            return
        }
        val uris = NativeFileBridgeHelper.extractPickedUris(
            data,
            NativeFileBridgeHelper.MAX_MULTI_UPLOAD_FILES,
        )
        if (uris.isEmpty()) {
            webViewHostProvider().dispatchFileUploadResult(
                NativeFileBridgeHelper.FilePickAndUploadResult
                    .cancelled(request.requestId)
                    .toJsonString(),
            )
            return
        }
        NativeFileBridgeHelper.uploadDocumentsAsync(
            context = activity.applicationContext,
            uris = uris,
            request = request,
            fallbackApiToken = vaultProvider().getToken(),
        ) { result ->
            if (!activity.isDestroyed) {
                webViewHostProvider().dispatchFileUploadResult(result.toJsonString())
            }
        }
    }

    fun launchWebViewFileChooser(
        callback: ValueCallback<Array<Uri>>,
        mimeTypes: Array<String>,
    ): Boolean {
        if (activity.isFinishing || activity.isDestroyed) return false
        val previous = pendingWebViewFileCallback
        pendingWebViewFileCallback = null
        if (previous != null) {
            try {
                previous.onReceiveValue(null)
            } catch (_: Throwable) {
                // Ignore stale WebView chooser callback errors.
            }
        }
        pendingWebViewFileCallback = callback
        return try {
            webViewFileChooserLauncher.launch(mimeTypes)
            true
        } catch (_: Throwable) {
            pendingWebViewFileCallback = null
            false
        }
    }

    fun handleWebViewFileChooserResult(uri: Uri?) {
        val callback = pendingWebViewFileCallback ?: return
        pendingWebViewFileCallback = null
        try {
            callback.onReceiveValue(if (uri != null) arrayOf(uri) else null)
        } catch (_: Throwable) {
            // Ignore stale WebView chooser callback errors.
        }
    }

    fun clearPending() {
        pendingFileUploadRequest = null
        val callback = pendingWebViewFileCallback
        pendingWebViewFileCallback = null
        if (callback != null) {
            try {
                callback.onReceiveValue(null)
            } catch (_: Throwable) {
                // Ignore teardown callback errors.
            }
        }
    }
}
