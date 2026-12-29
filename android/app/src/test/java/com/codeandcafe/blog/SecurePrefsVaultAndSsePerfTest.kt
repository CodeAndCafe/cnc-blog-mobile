package com.codeandcafe.blog

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

class SecurePrefsVaultAndSsePerfTest {

    @Before
    fun setUp() {
        SecurePrefsVault.clearInMemoryCacheForTests()
    }

    @Test
    fun secretValueCache_cachesDecryptOnceAcrossRepeatedReadsAndInvalidatesOnWriteClearAndLogout() {
        val cache = SecurePrefsVault.SecretValueCache()
        val decryptCount = AtomicInteger(0)

        // 1. Six repeated reads hit the underlying keystore decryptor strictly ONCE
        repeat(6) {
            val value = cache.getOrLoad(SecurePrefsVault.KEY_TOKEN) {
                decryptCount.incrementAndGet()
                "jwt-token-v1"
            }
            assertEquals("jwt-token-v1", value)
        }
        assertEquals(1, decryptCount.get())

        // 2. Negative caching for signed-out sessions avoids repeated disk/keystore lookups
        val guestLoadCount = AtomicInteger(0)
        repeat(4) {
            val missing = cache.getOrLoad(SecurePrefsVault.KEY_USER_ID) {
                guestLoadCount.incrementAndGet()
                null
            }
            assertNull(missing)
        }
        assertEquals(1, guestLoadCount.get())

        // 3. Write-through updates cache immediately without extra decrypt
        cache.put(SecurePrefsVault.KEY_TOKEN, "jwt-token-v2")
        assertEquals(
            "jwt-token-v2",
            cache.getOrLoad(SecurePrefsVault.KEY_TOKEN) {
                decryptCount.incrementAndGet()
                "stale"
            },
        )
        assertEquals(1, decryptCount.get())

        // 4. Logout / remove immediately clears cached token
        cache.put(SecurePrefsVault.KEY_TOKEN, null)
        assertTrue(cache.contains(SecurePrefsVault.KEY_TOKEN))
        assertNull(cache.get(SecurePrefsVault.KEY_TOKEN))

        // 5. Keystore reset / invalidate forces fresh load on next read
        cache.invalidate(SecurePrefsVault.KEY_TOKEN)
        assertFalse(cache.contains(SecurePrefsVault.KEY_TOKEN))
        val reloaded = cache.getOrLoad(SecurePrefsVault.KEY_TOKEN) {
            decryptCount.incrementAndGet()
            "jwt-token-v3"
        }
        assertEquals("jwt-token-v3", reloaded)
        assertEquals(2, decryptCount.get())

        // 6. Full clear evicts all entries
        cache.clear()
        assertFalse(cache.contains(SecurePrefsVault.KEY_TOKEN))
        assertFalse(cache.contains(SecurePrefsVault.KEY_USER_ID))
    }

    @Test
    fun secretValueCache_isThreadSafeUnderConcurrentReads() {
        val cache = SecurePrefsVault.SecretValueCache()
        val loads = AtomicInteger(0)
        val threads = 8
        val startGate = CountDownLatch(1)
        val doneGate = CountDownLatch(threads)
        val failures = AtomicInteger(0)

        for (i in 0 until threads) {
            Thread {
                try {
                    startGate.await(5, TimeUnit.SECONDS)
                    val value = cache.getOrLoad(SecurePrefsVault.KEY_TOKEN) {
                        loads.incrementAndGet()
                        "concurrent-token"
                    }
                    if (value != "concurrent-token") {
                        failures.incrementAndGet()
                    }
                } finally {
                    doneGate.countDown()
                }
            }.start()
        }
        startGate.countDown()
        assertTrue(doneGate.await(5, TimeUnit.SECONDS))
        assertEquals(0, failures.get())
        assertEquals(1, loads.get())
    }

    @Test
    fun chatBubbleSseService_pausesDuplicateNativeSseSocketInForegroundAndReconnectsInBackground() {
        // Main app foregrounded -> native /api/chat/stream socket MUST stay paused (WebView owns SSE)
        assertFalse(
            ChatBubbleSseService.shouldMaintainNativeSseSocket(
                hasAuthSession = true,
                isMainAppForeground = true,
            ),
        )
        // Main app backgrounded with auth session -> native SSE socket MUST run for Chat Bubbles & calls
        assertTrue(
            ChatBubbleSseService.shouldMaintainNativeSseSocket(
                hasAuthSession = true,
                isMainAppForeground = false,
            ),
        )
        // Signed-out guest -> never maintain native SSE socket
        assertFalse(
            ChatBubbleSseService.shouldMaintainNativeSseSocket(
                hasAuthSession = false,
                isMainAppForeground = false,
            ),
        )
        assertFalse(
            ChatBubbleSseService.shouldMaintainNativeSseSocket(
                hasAuthSession = false,
                isMainAppForeground = true,
            ),
        )
    }
}
