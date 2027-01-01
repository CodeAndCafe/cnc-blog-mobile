package com.codeandcafe.blog.update

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import com.codeandcafe.blog.BuildConfig
import com.codeandcafe.blog.MainActivity
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Looks for a new version about twice a day, even when the app is not opened. Android batches the
 * job with other work and only runs it with a network, so it costs almost no battery.
 */
class AppUpdateJobService : JobService() {
    private val stopped = AtomicBoolean(false)

    override fun onStartJob(params: JobParameters): Boolean {
        stopped.set(false)
        AppUpdateChecker.executor.execute {
            val info = AppUpdateChecker(this).fetchLatest()
            if (!stopped.get()) {
                notifyIfNeeded(info)
                jobFinished(params, false)
            }
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        stopped.set(true)
        return false
    }

    private fun notifyIfNeeded(info: AppUpdateInfo?) {
        if (info == null || !AppUpdateRules.isNewer(info, BuildConfig.VERSION_CODE)) return
        // The in-app notice covers people who are using the app right now.
        if (MainActivity.isVisibleToUser()) return
        val store = AppUpdateStore(this)
        if (store.notifiedVersionCode >= info.versionCode) return
        if (store.isSnoozed(info.versionCode, System.currentTimeMillis())) return
        if (AppUpdateNotifier(this).show(info)) {
            store.markNotified(info.versionCode)
        }
    }

    companion object {
        private const val JOB_ID = 79_810
        private const val PERIOD_MS = 12L * 60L * 60L * 1000L

        fun schedule(context: Context) {
            val appCtx = context.applicationContext
            try {
                val scheduler = appCtx.getSystemService(JobScheduler::class.java) ?: return
                if (scheduler.getPendingJob(JOB_ID) != null) return
                scheduler.schedule(
                    JobInfo.Builder(JOB_ID, ComponentName(appCtx, AppUpdateJobService::class.java))
                        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                        .setPeriodic(PERIOD_MS)
                        .setPersisted(true)
                        .build(),
                )
            } catch (_: Throwable) {
                // The in-app check still works when a device refuses background jobs.
            }
        }
    }
}
