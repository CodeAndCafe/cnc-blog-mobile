package com.codeandcafe.blog.update

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.codeandcafe.blog.MainActivity
import com.codeandcafe.blog.R
import com.codeandcafe.blog.SecurePrefsVault

/** One quiet system notification per new version, for people who have not opened the app. */
internal class AppUpdateNotifier(context: Context) {
    private val appContext = context.applicationContext

    fun show(info: AppUpdateInfo): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(
                appContext,
                Manifest.permission.POST_NOTIFICATIONS,
            ) != PackageManager.PERMISSION_GRANTED
        ) {
            return false
        }
        val locale = SecurePrefsVault(appContext).getLocale()
        val texts = AppUpdateTexts.forLocale(locale)
        ensureChannel(texts)

        val openApp = PendingIntent.getActivity(
            appContext,
            REQUEST_CODE_OPEN,
            Intent(appContext, MainActivity::class.java).apply {
                action = ACTION_OPEN_UPDATE
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val download = PendingIntent.getActivity(
            appContext,
            REQUEST_CODE_DOWNLOAD,
            Intent(Intent.ACTION_VIEW, Uri.parse(info.downloadUrl))
                .addCategory(Intent.CATEGORY_BROWSABLE)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val title = texts.title(appContext.getString(R.string.app_name), info.versionName)
        val lines = info.changelog[locale].orEmpty()
        val notification = NotificationCompat.Builder(appContext, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification_update)
            .setContentTitle(title)
            .setContentText(lines.firstOrNull() ?: texts.body)
            .setStyle(
                NotificationCompat.BigTextStyle().bigText(
                    if (lines.isEmpty()) texts.body else lines.take(3).joinToString("\n") { "• $it" },
                ),
            )
            .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setOnlyAlertOnce(true)
            .setAutoCancel(true)
            .setContentIntent(openApp)
            .addAction(R.drawable.ic_notification_update, texts.update, download)
            .build()
        return try {
            val manager = NotificationManagerCompat.from(appContext)
            if (!manager.areNotificationsEnabled()) return false
            manager.notify(NOTIFICATION_ID, notification)
            true
        } catch (_: Throwable) {
            false
        }
    }

    fun cancel() {
        try {
            NotificationManagerCompat.from(appContext).cancel(NOTIFICATION_ID)
        } catch (_: Throwable) {
            // Nothing to clear.
        }
    }

    private fun ensureChannel(texts: AppUpdateTexts) {
        val manager = appContext.getSystemService(NotificationManager::class.java) ?: return
        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_ID,
                texts.channelName,
                NotificationManager.IMPORTANCE_DEFAULT,
            ),
        )
    }

    companion object {
        const val ACTION_OPEN_UPDATE = "com.codeandcafe.blog.action.OPEN_UPDATE"
        const val CHANNEL_ID = "app_updates"
        private const val NOTIFICATION_ID = 79_800
        private const val REQUEST_CODE_OPEN = 79_801
        private const val REQUEST_CODE_DOWNLOAD = 79_802
    }
}
