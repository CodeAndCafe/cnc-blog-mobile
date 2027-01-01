package com.codeandcafe.blog

/**
 * Texts drawn by Android itself (notifications, picture-in-picture controls). They follow the
 * language chosen inside the app, which can differ from the phone language.
 */
internal data class NativeTexts(
    val muteMic: String,
    val unmuteMic: String,
    val hangUp: String,
) {
    companion object {
        private val VI = NativeTexts(
            muteMic = "Tắt micro",
            unmuteMic = "Bật micro",
            hangUp = "Kết thúc cuộc gọi",
        )
        private val EN = NativeTexts(
            muteMic = "Mute",
            unmuteMic = "Unmute",
            hangUp = "Hang up",
        )
        private val JA = NativeTexts(
            muteMic = "ミュート",
            unmuteMic = "ミュート解除",
            hangUp = "通話を終了",
        )

        fun forLocale(locale: String?): NativeTexts = when (locale) {
            "en" -> EN
            "ja" -> JA
            else -> VI
        }
    }
}
