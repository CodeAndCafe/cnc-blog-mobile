package com.codeandcafe.blog.update

import com.codeandcafe.blog.MiniJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AppUpdateRulesTest {

    private fun manifest(
        packageId: String = AppUpdateRules.PACKAGE_ID,
        versionCode: String = "42",
        versionName: String = "9.9.9",
        downloadUrl: String = "https://s3.codeandcafe.com/cnc-blog/releases/android/app-v9.9.9-release.apk",
    ) = """
        {"packageId":"$packageId","versionCode":$versionCode,"versionName":"$versionName",
         "downloadUrl":"$downloadUrl","sizeBytes":6400000,
         "changelog":{"vi":["Dòng 1"," "],"en":["Line \"1\""],"ja":["行1"]}}
    """.trimIndent()

    @Test
    fun parseManifest_readsThePublishedRelease() {
        val info = AppUpdateRules.parseManifest(manifest())
        assertEquals(42, info?.versionCode)
        assertEquals("9.9.9", info?.versionName)
        assertEquals(6_400_000L, info?.sizeBytes)
        assertEquals(listOf("Dòng 1"), info?.changelog?.get("vi"))
        assertEquals(listOf("行1"), info?.changelog?.get("ja"))
    }

    @Test
    fun parseManifest_refusesAnythingUnexpected() {
        assertNull(AppUpdateRules.parseManifest(null))
        assertNull(AppUpdateRules.parseManifest("<html>404</html>"))
        assertNull(AppUpdateRules.parseManifest(manifest(packageId = "com.other.app")))
        assertNull(AppUpdateRules.parseManifest(manifest(versionCode = "0")))
        assertNull(AppUpdateRules.parseManifest(manifest(versionCode = "99999999999")))
        assertNull(AppUpdateRules.parseManifest(manifest(versionName = "1.0 <b>")))
        for (url in listOf(
            "http://s3.codeandcafe.com/app.apk",
            "https://evil.example.com/app.apk",
            "https://codeandcafe.com.evil.example/app.apk",
            "https://evilcodeandcafe.com/app.apk",
            "https://user@s3.codeandcafe.com/app.apk",
            "https://s3.codeandcafe.com:8443/app.apk",
            "https://s3.codeandcafe.com/page.html",
            "not a url",
        )) {
            assertNull(url, AppUpdateRules.parseManifest(manifest(downloadUrl = url)))
        }
    }

    @Test
    fun isNewer_offersOnlyHigherVersionCodes() {
        val info = AppUpdateRules.parseManifest(manifest())
        assertTrue(AppUpdateRules.isNewer(info, 41))
        assertFalse(AppUpdateRules.isNewer(info, 42))
        assertFalse(AppUpdateRules.isNewer(info, 43))
        assertFalse(AppUpdateRules.isNewer(null, 1))
    }

    @Test
    fun isCheckDue_limitsRequestsAndSurvivesClockChanges() {
        val now = 1_000_000_000_000L
        val minute = 60_000L
        assertTrue(AppUpdateRules.isCheckDue(now, 0L, 0L))
        assertFalse(AppUpdateRules.isCheckDue(now, now - 5 * 60 * minute, now - 5 * 60 * minute))
        assertTrue(AppUpdateRules.isCheckDue(now, now - 7 * 60 * minute, now - 7 * 60 * minute))
        // The last try failed: wait a little, then try again
        assertFalse(AppUpdateRules.isCheckDue(now, 0L, now - 5 * minute))
        assertTrue(AppUpdateRules.isCheckDue(now, 0L, now - 20 * minute))
        // Saved times in the future mean the phone clock was moved back
        assertTrue(AppUpdateRules.isCheckDue(now, now + 99 * minute, now + 99 * minute))
    }

    @Test
    fun isSnoozed_hidesOneVersionForThreeDays() {
        val now = 1_000_000_000_000L
        val day = 24L * 60L * 60L * 1000L
        assertTrue(AppUpdateRules.isSnoozed(42, 42, now - 2 * day, now))
        assertFalse(AppUpdateRules.isSnoozed(42, 42, now - 4 * day, now))
        assertFalse(AppUpdateRules.isSnoozed(43, 42, now - day, now))
        assertFalse(AppUpdateRules.isSnoozed(42, 42, now + day, now))
    }

    @Test
    fun buildEventJson_isValidJsonWithoutTheDownloadAddress() {
        val json = AppUpdateRules.buildEventJson(
            status = "available",
            manual = false,
            installedVersionName = "1.0.0",
            installedVersionCode = 1,
            info = AppUpdateRules.parseManifest(manifest()),
        )
        val parsed = MiniJson.parseObject(json)
        assertNotNull(parsed)
        assertEquals("9.9.9", parsed?.get("versionName"))
        assertEquals(listOf("Line \"1\""), (parsed?.get("changelog") as Map<*, *>)["en"])
        assertFalse(json.contains("https://"))
    }

    @Test
    fun texts_followTheLanguageChosenInTheApp() {
        assertEquals("App 2.0 is available", AppUpdateTexts.forLocale("en").title("App", "2.0"))
        assertEquals("App có phiên bản mới 2.0", AppUpdateTexts.forLocale("vi").title("App", "2.0"))
        assertEquals("更新する", AppUpdateTexts.forLocale("ja").update)
    }
}
