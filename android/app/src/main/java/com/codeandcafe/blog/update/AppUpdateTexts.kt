package com.codeandcafe.blog.update

/** System notification texts in the language chosen inside the app. */
internal data class AppUpdateTexts(
    val channelName: String,
    val title: (appName: String, versionName: String) -> String,
    val body: String,
    val update: String,
) {
    companion object {
        private val VI = AppUpdateTexts(
            channelName = "Cập nhật ứng dụng",
            title = { app, version -> "$app có phiên bản mới $version" },
            body = "Nhấn để xem có gì mới và cập nhật.",
            update = "Cập nhật",
        )
        private val EN = AppUpdateTexts(
            channelName = "App updates",
            title = { app, version -> "$app $version is available" },
            body = "Tap to see what is new and update.",
            update = "Update",
        )
        private val JA = AppUpdateTexts(
            channelName = "アプリの更新",
            title = { app, version -> "$app $version が公開されました" },
            body = "タップして更新内容を確認できます。",
            update = "更新する",
        )

        fun forLocale(locale: String?): AppUpdateTexts = when (locale) {
            "en" -> EN
            "ja" -> JA
            else -> VI
        }
    }
}
