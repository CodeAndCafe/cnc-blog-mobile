package com.codeandcafe.blog

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.ext.SdkExtensions
import android.provider.MediaStore
import java.util.Locale

/**
 * Android Photo Picker (`ACTION_PICK_IMAGES`, up to 5 photos/videos) and `ACTION_OPEN_DOCUMENT`
 * fallback intent planning and URI extraction helpers for [NativeFileBridgeHelper].
 */
internal object FileBridgeMediaPickerHelper {

    // Returns true when accept strictly targets Photos and Videos (for example image/*,video/*)
    // without general wildcard or non-media document types.
    fun isPhotoAndVideoAccept(accept: String?): Boolean {
        val mimes = FileBridgeParsersAndValidators.parseAcceptToMimeTypes(accept)
        if (mimes.isEmpty()) return false
        var hasImage = false
        var hasVideo = false
        for (mime in mimes) {
            val lower = mime.lowercase(Locale.ROOT)
            if (lower == NativeFileBridgeHelper.DEFAULT_ACCEPT) return false
            when {
                lower.startsWith("image/") -> hasImage = true
                lower.startsWith("video/") -> hasVideo = true
                else -> return false
            }
        }
        return hasImage && hasVideo
    }

    fun isPhotoPickerSupported(sdkInt: Int, rExtensionVersion: Int = 0): Boolean {
        return sdkInt >= Build.VERSION_CODES.TIRAMISU ||
            (sdkInt >= Build.VERSION_CODES.R && rExtensionVersion >= 2)
    }

    fun resolvePickerLaunchPlan(
        accept: String?,
        sdkInt: Int,
        rExtensionVersion: Int = 0,
        photoPickerActivityAvailable: Boolean = true,
    ): NativeFileBridgeHelper.PickerLaunchPlan {
        if (isPhotoAndVideoAccept(accept)) {
            val mediaMimes = listOf("image/*", "video/*")
            return if (isPhotoPickerSupported(sdkInt, rExtensionVersion) && photoPickerActivityAvailable) {
                NativeFileBridgeHelper.PickerLaunchPlan(
                    mode = NativeFileBridgeHelper.PickerMode.PHOTO_AND_VIDEO_PICKER,
                    mimeTypes = mediaMimes,
                    maxItems = NativeFileBridgeHelper.MAX_MULTI_UPLOAD_FILES,
                    allowMultiple = true,
                )
            } else {
                NativeFileBridgeHelper.PickerLaunchPlan(
                    mode = NativeFileBridgeHelper.PickerMode.OPEN_DOCUMENT_MEDIA_MULTI,
                    mimeTypes = mediaMimes,
                    maxItems = NativeFileBridgeHelper.MAX_MULTI_UPLOAD_FILES,
                    allowMultiple = true,
                )
            }
        }
        return NativeFileBridgeHelper.PickerLaunchPlan(
            mode = NativeFileBridgeHelper.PickerMode.OPEN_DOCUMENT_SINGLE,
            mimeTypes = FileBridgeParsersAndValidators.parseAcceptToMimeTypes(accept).toList(),
            maxItems = 1,
            allowMultiple = false,
        )
    }

    fun <T> capAndDeduplicatePicked(
        items: List<T>,
        maxItems: Int = NativeFileBridgeHelper.MAX_MULTI_UPLOAD_FILES,
    ): List<T> {
        if (items.isEmpty() || maxItems <= 0) return emptyList()
        val seen = LinkedHashSet<T>()
        for (item in items) {
            if (seen.size >= maxItems) break
            seen.add(item)
        }
        return seen.toList()
    }

    fun buildOpenDocumentFallbackIntent(
        request: NativeFileBridgeHelper.FilePickAndUploadRequest,
    ): Intent {
        return buildOpenDocumentFallbackIntentForAccept(request.accept)
    }

    fun buildOpenDocumentFallbackIntentForAccept(accept: String?): Intent {
        val isMediaMulti = isPhotoAndVideoAccept(accept)
        val mimeTypes = if (isMediaMulti) {
            arrayOf("image/*", "video/*")
        } else {
            FileBridgeParsersAndValidators.parseAcceptToMimeTypes(accept)
        }
        return Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = NativeFileBridgeHelper.DEFAULT_ACCEPT
            putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes)
            if (isMediaMulti) {
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            }
        }
    }

    @SuppressLint("InlinedApi")
    fun buildPickerIntent(
        context: Context,
        request: NativeFileBridgeHelper.FilePickAndUploadRequest,
    ): Intent {
        return buildPickerIntentForAccept(
            context = context,
            accept = request.accept,
            maxFiles = NativeFileBridgeHelper.MAX_MULTI_UPLOAD_FILES,
        )
    }

    @SuppressLint("InlinedApi")
    fun buildPickerIntentForAccept(
        context: Context,
        accept: String?,
        maxFiles: Int = NativeFileBridgeHelper.MAX_MULTI_UPLOAD_FILES,
    ): Intent {
        val sdkInt = Build.VERSION.SDK_INT
        val rExt = readRExtensionVersion()
        val photoPickerIntent = Intent(MediaStore.ACTION_PICK_IMAGES)
        val canResolvePhotoPicker = isPhotoPickerSupported(sdkInt, rExt) && try {
            photoPickerIntent.resolveActivity(context.packageManager) != null
        } catch (_: Throwable) {
            false
        }
        val plan = resolvePickerLaunchPlan(
            accept = accept,
            sdkInt = sdkInt,
            rExtensionVersion = rExt,
            photoPickerActivityAvailable = canResolvePhotoPicker,
        )
        val cappedMaxItems = minOf(
            plan.maxItems,
            maxFiles.coerceIn(1, NativeFileBridgeHelper.MAX_MULTI_UPLOAD_FILES),
        )
        return when (plan.mode) {
            NativeFileBridgeHelper.PickerMode.PHOTO_AND_VIDEO_PICKER -> {
                val maxLimit = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    try {
                        minOf(cappedMaxItems, MediaStore.getPickImagesMaxLimit()).coerceAtLeast(1)
                    } catch (_: Throwable) {
                        cappedMaxItems
                    }
                } else {
                    cappedMaxItems
                }
                // Leaving intent.type unset on ACTION_PICK_IMAGES displays both Photos and Videos.
                photoPickerIntent.apply {
                    if (maxLimit > 1) {
                        putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, maxLimit)
                    }
                }
            }
            NativeFileBridgeHelper.PickerMode.OPEN_DOCUMENT_MEDIA_MULTI -> {
                Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = NativeFileBridgeHelper.DEFAULT_ACCEPT
                    putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/*", "video/*"))
                    if (cappedMaxItems > 1) {
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                }
            }
            NativeFileBridgeHelper.PickerMode.OPEN_DOCUMENT_SINGLE -> {
                Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = NativeFileBridgeHelper.DEFAULT_ACCEPT
                    putExtra(Intent.EXTRA_MIME_TYPES, plan.mimeTypes.toTypedArray())
                }
            }
        }
    }

    fun extractPickedUris(
        data: Intent?,
        maxItems: Int = NativeFileBridgeHelper.MAX_MULTI_UPLOAD_FILES,
    ): List<Uri> {
        if (data == null) return emptyList()
        val collected = ArrayList<Uri>()
        val clip = data.clipData
        if (clip != null && clip.itemCount > 0) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { collected.add(it) }
            }
        } else {
            data.data?.let { collected.add(it) }
        }
        return capAndDeduplicatePicked(collected, maxItems)
    }

    private fun readRExtensionVersion(): Int {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                SdkExtensions.getExtensionVersion(Build.VERSION_CODES.R)
            } catch (_: Throwable) {
                0
            }
        } else {
            0
        }
    }
}
