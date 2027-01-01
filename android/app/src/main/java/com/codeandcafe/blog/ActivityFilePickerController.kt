package com.codeandcafe.blog

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.webkit.ValueCallback
import androidx.activity.result.ActivityResultLauncher
import androidx.appcompat.app.AppCompatActivity

/**
 * Shared ActivityResult controller for both [MainActivity] and [BubbleChatActivity].
 * Coordinates legacy direct pick-and-upload, staged pre-send media picking, cancellable
 * multipart uploads with live progress, and standard WebView `<input type="file">` choosers.
 */
internal class ActivityFilePickerController(
    private val activity: AppCompatActivity,
    private val vaultProvider: () -> SecurePrefsVault,
    private val webViewHostProvider: () -> MobileWebViewHost,
    private val bridgeFilePickerLauncher: ActivityResultLauncher<Intent>,
    private val webViewFileChooserLauncher: ActivityResultLauncher<Array<String>>,
    private val onBeforeLaunch: () -> Unit = {},
) {
    private sealed class PendingPickerRequest {
        data class DirectUpload(
            val request: NativeFileBridgeHelper.FilePickAndUploadRequest,
        ) : PendingPickerRequest()

        data class StagedPick(
            val request: StagedMediaRegistry.StageMediaPickRequest,
        ) : PendingPickerRequest()
    }

    private var pendingPickerRequest: PendingPickerRequest? = null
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
        launchPickerOnUiThread(
            pending = PendingPickerRequest.DirectUpload(request),
            accept = request.accept,
            maxFiles = NativeFileBridgeHelper.MAX_MULTI_UPLOAD_FILES,
        )
        return true
    }

    fun startStageMediaPick(requestJson: String): Boolean {
        if (activity.isFinishing || activity.isDestroyed) return false
        val request = NativeFileBridgeHelper.parseStageMediaPickRequest(requestJson) ?: return false
        launchPickerOnUiThread(
            pending = PendingPickerRequest.StagedPick(request),
            accept = request.accept,
            maxFiles = request.maxFiles,
        )
        return true
    }

    fun startUploadStagedMedia(requestJson: String): Boolean {
        if (activity.isFinishing || activity.isDestroyed) return false
        val request = NativeFileBridgeHelper.parseUploadStagedMediaRequest(requestJson) ?: return false
        if (!NativeFileBridgeHelper.isTrustedUploadUrl(request.uploadUrl)) {
            webViewHostProvider().dispatchFileUploadResult(
                NativeFileBridgeHelper.FilePickAndUploadResult
                    .failure(request.requestId, "invalid_url")
                    .toJsonString(),
            )
            return true
        }
        NativeFileBridgeHelper.uploadStagedDocumentsAsync(
            context = activity.applicationContext,
            request = request,
            fallbackApiToken = vaultProvider().getToken(),
            onProgress = { progress ->
                if (!activity.isDestroyed) {
                    webViewHostProvider().dispatchUploadProgress(progress.toJsonString())
                }
            },
        ) { result ->
            if (!activity.isDestroyed) {
                webViewHostProvider().dispatchFileUploadResult(result.toJsonString())
            }
        }
        return true
    }

    fun cancelUpload(requestJson: String): Boolean {
        val requestId = NativeFileBridgeHelper.parseCancelUploadRequestId(requestJson) ?: return false
        return NativeFileBridgeHelper.cancelUpload(requestId)
    }

    fun discardStagedMedia(requestJson: String): Boolean {
        val stageIds = NativeFileBridgeHelper.parseDiscardStagedMediaIds(requestJson)
        if (stageIds.isEmpty()) return false
        NativeFileBridgeHelper.discardStagedMedia(stageIds)
        return true
    }

    fun handleBridgeFilesPicked(resultCode: Int, data: Intent?) {
        val pending = pendingPickerRequest ?: return
        pendingPickerRequest = null

        when (pending) {
            is PendingPickerRequest.DirectUpload -> {
                val request = pending.request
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
                    onProgress = { progress ->
                        if (!activity.isDestroyed) {
                            webViewHostProvider().dispatchUploadProgress(progress.toJsonString())
                        }
                    },
                ) { result ->
                    if (!activity.isDestroyed) {
                        webViewHostProvider().dispatchFileUploadResult(result.toJsonString())
                    }
                }
            }

            is PendingPickerRequest.StagedPick -> {
                val request = pending.request
                if (resultCode != Activity.RESULT_OK) {
                    webViewHostProvider().dispatchStagedMediaResult(
                        StagedMediaRegistry.StageMediaPickResult
                            .cancelled(request.requestId)
                            .toJsonString(),
                    )
                    return
                }
                val uris = NativeFileBridgeHelper.extractPickedUris(data, request.maxFiles)
                if (uris.isEmpty()) {
                    webViewHostProvider().dispatchStagedMediaResult(
                        StagedMediaRegistry.StageMediaPickResult
                            .cancelled(request.requestId)
                            .toJsonString(),
                    )
                    return
                }
                NativeFileBridgeHelper.stageDocumentsAsync(
                    context = activity.applicationContext,
                    uris = uris,
                    request = request,
                ) { result ->
                    if (!activity.isDestroyed) {
                        webViewHostProvider().dispatchStagedMediaResult(result.toJsonString())
                    }
                }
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
            onBeforeLaunch()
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
        pendingPickerRequest = null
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

    private fun launchPickerOnUiThread(
        pending: PendingPickerRequest,
        accept: String,
        maxFiles: Int,
    ) {
        activity.runOnUiThread {
            if (activity.isFinishing || activity.isDestroyed) return@runOnUiThread
            cancelPendingPickerIfAny()
            pendingPickerRequest = pending
            val pickerIntent = NativeFileBridgeHelper.buildPickerIntentForAccept(
                context = activity,
                accept = accept,
                maxFiles = maxFiles,
            )
            try {
                onBeforeLaunch()
                bridgeFilePickerLauncher.launch(pickerIntent)
            } catch (_: Throwable) {
                try {
                    val fallbackIntent =
                        NativeFileBridgeHelper.buildOpenDocumentFallbackIntentForAccept(accept)
                    bridgeFilePickerLauncher.launch(fallbackIntent)
                } catch (_: Throwable) {
                    pendingPickerRequest = null
                    dispatchPickerUnavailable(pending)
                }
            }
        }
    }

    private fun cancelPendingPickerIfAny() {
        val previous = pendingPickerRequest ?: return
        pendingPickerRequest = null
        when (previous) {
            is PendingPickerRequest.DirectUpload -> {
                webViewHostProvider().dispatchFileUploadResult(
                    NativeFileBridgeHelper.FilePickAndUploadResult
                        .cancelled(previous.request.requestId)
                        .toJsonString(),
                )
            }
            is PendingPickerRequest.StagedPick -> {
                webViewHostProvider().dispatchStagedMediaResult(
                    StagedMediaRegistry.StageMediaPickResult
                        .cancelled(previous.request.requestId)
                        .toJsonString(),
                )
            }
        }
    }

    private fun dispatchPickerUnavailable(pending: PendingPickerRequest) {
        when (pending) {
            is PendingPickerRequest.DirectUpload -> {
                webViewHostProvider().dispatchFileUploadResult(
                    NativeFileBridgeHelper.FilePickAndUploadResult
                        .failure(pending.request.requestId, "picker_unavailable")
                        .toJsonString(),
                )
            }
            is PendingPickerRequest.StagedPick -> {
                webViewHostProvider().dispatchStagedMediaResult(
                    StagedMediaRegistry.StageMediaPickResult
                        .failure(pending.request.requestId, "picker_unavailable")
                        .toJsonString(),
                )
            }
        }
    }
}
