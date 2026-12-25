package com.codeandcafe.blog

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import java.nio.charset.StandardCharsets
import java.security.GeneralSecurityException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Hardware-backed Android Keystore (AES/GCM/NoPadding) encrypted vault for sensitive
 * session credentials (`token`, `userId`) plus plain SharedPreferences for non-sensitive UI
 * preferences (`theme`, `themePreset`, `locale`, `chatBubblePrefs`).
 *
 * Uses a process-wide companion lock and shared in-memory fallback map so [MainActivity] and
 * [BubbleChatActivity] safely share session tokens and preferences without races.
 */
class SecurePrefsVault(context: Context) {

    private val appContext = context.applicationContext
    private val securePrefs: SharedPreferences =
        appContext.getSharedPreferences(SECURE_PREFS_NAME, Context.MODE_PRIVATE)
    private val uiPrefs: SharedPreferences =
        appContext.getSharedPreferences(UI_PREFS_NAME, Context.MODE_PRIVATE)

    fun getToken(): String? = synchronized(vaultLock) { readEncrypted(KEY_TOKEN) }

    fun setToken(value: String) = synchronized(vaultLock) {
        if (value.isBlank()) {
            removeTokenLocked()
        } else {
            writeEncrypted(KEY_TOKEN, value)
        }
    }

    fun removeToken() = synchronized(vaultLock) {
        removeTokenLocked()
    }

    fun getUserId(): String? = synchronized(vaultLock) { readEncrypted(KEY_USER_ID) }

    fun setUserId(value: String) = synchronized(vaultLock) {
        if (value.isBlank()) {
            removeUserIdLocked()
        } else {
            writeEncrypted(KEY_USER_ID, value)
        }
    }

    fun removeUserId() = synchronized(vaultLock) {
        removeUserIdLocked()
    }

    fun getTheme(): String = synchronized(vaultLock) {
        val raw = uiPrefs.getString(KEY_THEME, DEFAULT_THEME)
        normalizeThemePreference(raw)
    }

    fun getThemePreference(): String = getTheme()

    fun setTheme(value: String) = synchronized(vaultLock) {
        uiPrefs.edit().putString(KEY_THEME, normalizeThemePreference(value)).apply()
    }

    fun setThemePreference(value: String) {
        setTheme(value)
    }

    fun getThemePreset(): String = synchronized(vaultLock) {
        val raw = uiPrefs.getString(KEY_THEME_PRESET, DEFAULT_THEME_PRESET)
        normalizeThemePreset(raw)
    }

    fun setThemePreset(value: String) = synchronized(vaultLock) {
        uiPrefs.edit().putString(KEY_THEME_PRESET, normalizeThemePreset(value)).apply()
    }

    fun getLocale(): String = synchronized(vaultLock) {
        val raw = uiPrefs.getString(KEY_LOCALE, DEFAULT_LOCALE)
        normalizeLocale(raw)
    }

    fun setLocale(value: String) = synchronized(vaultLock) {
        uiPrefs.edit().putString(KEY_LOCALE, normalizeLocale(value)).apply()
    }

    fun getChatBubblePrefs(): String? = synchronized(vaultLock) {
        uiPrefs.getString(KEY_CHAT_BUBBLE_PREFS, null)?.takeIf { it.isNotBlank() }
    }

    fun setChatBubblePrefs(value: String) = synchronized(vaultLock) {
        saveChatBubblePrefsLocked(value)
    }

    fun removeChatBubblePrefs() = synchronized(vaultLock) {
        uiPrefs.edit().remove(KEY_CHAT_BUBBLE_PREFS).apply()
    }

    fun isSystemBubbleEnabled(): Boolean = synchronized(vaultLock) {
        if (uiPrefs.contains(KEY_SYSTEM_BUBBLE_ENABLED)) {
            return@synchronized uiPrefs.getBoolean(
                KEY_SYSTEM_BUBBLE_ENABLED,
                DEFAULT_SYSTEM_BUBBLE_ENABLED,
            )
        }
        val fromJson = extractSystemBubbleEnabled(uiPrefs.getString(KEY_CHAT_BUBBLE_PREFS, null))
        fromJson ?: DEFAULT_SYSTEM_BUBBLE_ENABLED
    }

    fun getSelectedBubbleConversationIds(): Set<String> = synchronized(vaultLock) {
        extractSelectedBubbleConversationIds(uiPrefs.getString(KEY_CHAT_BUBBLE_PREFS, null))
    }

    fun getLastKeyboardHeightDp(): Int = synchronized(vaultLock) {
        val stored = uiPrefs.getInt(KEY_LAST_KEYBOARD_HEIGHT_DP, 0)
        if (stored in MIN_PERSISTED_KEYBOARD_HEIGHT_DP..MAX_PERSISTED_KEYBOARD_HEIGHT_DP) {
            stored
        } else {
            0
        }
    }

    fun setLastKeyboardHeightDp(heightDp: Int) = synchronized(vaultLock) {
        val clamped = heightDp.coerceIn(
            MIN_PERSISTED_KEYBOARD_HEIGHT_DP,
            MAX_PERSISTED_KEYBOARD_HEIGHT_DP,
        )
        uiPrefs.edit().putInt(KEY_LAST_KEYBOARD_HEIGHT_DP, clamped).apply()
    }

    fun setSystemBubbleEnabled(enabled: Boolean) = synchronized(vaultLock) {
        val updatedPrefsJson = mergeSystemBubbleEnabledIntoPrefsJson(
            uiPrefs.getString(KEY_CHAT_BUBBLE_PREFS, null),
            enabled,
        )
        uiPrefs.edit()
            .putBoolean(KEY_SYSTEM_BUBBLE_ENABLED, enabled)
            .putString(KEY_CHAT_BUBBLE_PREFS, updatedPrefsJson)
            .apply()
    }

    fun hasAuthSession(): Boolean = synchronized(vaultLock) {
        val token = readEncrypted(KEY_TOKEN)
        val userId = readEncrypted(KEY_USER_ID)
        !token.isNullOrBlank() && !userId.isNullOrBlank()
    }

    fun setValue(key: String, value: String) = synchronized(vaultLock) {
        when (key) {
            KEY_TOKEN -> {
                if (value.isBlank()) {
                    removeTokenLocked()
                } else {
                    writeEncrypted(KEY_TOKEN, value)
                }
            }
            KEY_USER_ID -> {
                if (value.isBlank()) {
                    removeUserIdLocked()
                } else {
                    writeEncrypted(KEY_USER_ID, value)
                }
            }
            KEY_THEME -> uiPrefs.edit().putString(KEY_THEME, normalizeThemePreference(value)).apply()
            KEY_THEME_PRESET -> uiPrefs.edit().putString(KEY_THEME_PRESET, normalizeThemePreset(value)).apply()
            KEY_LOCALE -> uiPrefs.edit().putString(KEY_LOCALE, normalizeLocale(value)).apply()
            KEY_CHAT_BUBBLE_PREFS -> saveChatBubblePrefsLocked(value)
        }
    }

    private fun saveChatBubblePrefsLocked(value: String) {
        val trimmed = value.trim()
        if (trimmed.isEmpty()) {
            uiPrefs.edit().remove(KEY_CHAT_BUBBLE_PREFS).apply()
        } else {
            val truncated = trimmed.take(MAX_CHAT_BUBBLE_PREFS_LENGTH)
            val editor = uiPrefs.edit().putString(KEY_CHAT_BUBBLE_PREFS, truncated)
            extractSystemBubbleEnabled(truncated)?.let { enabled ->
                editor.putBoolean(KEY_SYSTEM_BUBBLE_ENABLED, enabled)
            }
            editor.apply()
        }
    }

    fun removeValue(key: String) = synchronized(vaultLock) {
        when (key) {
            KEY_TOKEN -> removeTokenLocked()
            KEY_USER_ID -> removeUserIdLocked()
            KEY_THEME -> uiPrefs.edit().remove(KEY_THEME).apply()
            KEY_THEME_PRESET -> uiPrefs.edit().remove(KEY_THEME_PRESET).apply()
            KEY_LOCALE -> uiPrefs.edit().remove(KEY_LOCALE).apply()
            KEY_CHAT_BUBBLE_PREFS -> uiPrefs.edit().remove(KEY_CHAT_BUBBLE_PREFS).apply()
        }
    }

    private fun removeTokenLocked() {
        volatileFallback.remove(KEY_TOKEN)
        securePrefs.edit().remove(KEY_TOKEN).apply()
    }

    private fun removeUserIdLocked() {
        volatileFallback.remove(KEY_USER_ID)
        securePrefs.edit().remove(KEY_USER_ID).apply()
    }

    private fun readEncrypted(key: String): String? {
        volatileFallback[key]?.let { return it }

        val encoded = securePrefs.getString(key, null) ?: return null
        return try {
            val combined = Base64.decode(encoded, Base64.NO_WRAP)
            if (combined.size <= GCM_IV_LENGTH_BYTES) {
                securePrefs.edit().remove(key).apply()
                return null
            }
            val iv = combined.copyOfRange(0, GCM_IV_LENGTH_BYTES)
            val ciphertext = combined.copyOfRange(GCM_IV_LENGTH_BYTES, combined.size)
            val secretKey = getOrCreateSecretKey(allowRegenerate = false) ?: return null
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, secretKey, GCMParameterSpec(GCM_TAG_LENGTH_BITS, iv))
            val plaintext = cipher.doFinal(ciphertext)
            String(plaintext, StandardCharsets.UTF_8)
        } catch (ex: Exception) {
            Log.w(TAG, "Encrypted entry invalidated or unreadable; clearing entry for $key")
            securePrefs.edit().remove(key).apply()
            if (ex is GeneralSecurityException) {
                resetKeystoreEntry()
            }
            null
        }
    }

    private fun writeEncrypted(key: String, plaintext: String) {
        try {
            val secretKey = getOrCreateSecretKey(allowRegenerate = true)
            if (secretKey == null) {
                volatileFallback[key] = plaintext
                return
            }
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, secretKey)
            val iv = cipher.iv
            val ciphertext = cipher.doFinal(plaintext.toByteArray(StandardCharsets.UTF_8))
            val combined = ByteArray(iv.size + ciphertext.size)
            System.arraycopy(iv, 0, combined, 0, iv.size)
            System.arraycopy(ciphertext, 0, combined, iv.size, ciphertext.size)
            val encoded = Base64.encodeToString(combined, Base64.NO_WRAP)
            volatileFallback.remove(key)
            securePrefs.edit().putString(key, encoded).apply()
        } catch (_: Exception) {
            Log.w(TAG, "Keystore encryption failed for $key; holding session in volatile memory only")
            volatileFallback[key] = plaintext
        }
    }

    private fun getOrCreateSecretKey(allowRegenerate: Boolean): SecretKey? {
        return try {
            val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
            val existing = keyStore.getEntry(KEYSTORE_ALIAS, null)
            if (existing is KeyStore.SecretKeyEntry) {
                existing.secretKey
            } else if (allowRegenerate) {
                generateSecretKey()
            } else {
                null
            }
        } catch (_: Exception) {
            if (!allowRegenerate) return null
            resetKeystoreEntry()
            try {
                generateSecretKey()
            } catch (_: Exception) {
                null
            }
        }
    }

    private fun generateSecretKey(): SecretKey {
        val keyGenerator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            KEYSTORE_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build()
        keyGenerator.init(spec)
        return keyGenerator.generateKey()
    }

    private fun resetKeystoreEntry() {
        try {
            val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
            if (keyStore.containsAlias(KEYSTORE_ALIAS)) {
                keyStore.deleteEntry(KEYSTORE_ALIAS)
            }
        } catch (_: Exception) {
            // Ignore cleanup failure.
        }
    }

    companion object {
        private const val TAG = "SecurePrefsVault"
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val KEYSTORE_ALIAS = "codeandcafe_token_key"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val GCM_IV_LENGTH_BYTES = 12
        private const val GCM_TAG_LENGTH_BITS = 128
        private const val MAX_CHAT_BUBBLE_PREFS_LENGTH = 8192

        private const val SECURE_PREFS_NAME = "codeandcafe_secure_prefs"
        private const val UI_PREFS_NAME = "codeandcafe_ui_prefs"

        // Process-wide lock & volatile fallback shared across MainActivity and BubbleChatActivity.
        private val vaultLock = Any()
        private val volatileFallback = mutableMapOf<String, String>()

        const val KEY_TOKEN = "token"
        const val KEY_USER_ID = "userId"
        const val KEY_THEME = "theme"
        const val KEY_THEME_PRESET = "themePreset"
        const val KEY_LOCALE = "locale"
        const val KEY_CHAT_BUBBLE_PREFS = "chatBubblePrefs"
        const val KEY_SYSTEM_BUBBLE_ENABLED = "systemBubbleEnabled"
        const val KEY_LAST_KEYBOARD_HEIGHT_DP = "last_keyboard_height_dp"

        const val MIN_PERSISTED_KEYBOARD_HEIGHT_DP = 180
        const val MAX_PERSISTED_KEYBOARD_HEIGHT_DP = 520

        const val DEFAULT_THEME = "system"
        const val DEFAULT_THEME_PRESET = "apple-glass"
        const val DEFAULT_LOCALE = "vi"
        const val DEFAULT_SYSTEM_BUBBLE_ENABLED = true

        internal fun extractSystemBubbleEnabled(rawJson: String?): Boolean? {
            if (rawJson.isNullOrBlank()) return null
            val parsed = MiniJson.parseObject(rawJson)
            val direct = parsed?.get("systemBubbleEnabled") as? Boolean
            if (direct != null) return direct
            val nested = (parsed?.get("preferences") as? Map<*, *>)?.get("systemBubbleEnabled") as? Boolean
            if (nested != null) return nested
            val match = SYSTEM_BUBBLE_BOOL_REGEX.find(rawJson)
            return match?.groupValues?.getOrNull(1)?.toBooleanStrictOrNull()
        }

        internal fun extractSelectedBubbleConversationIds(rawJson: String?): Set<String> {
            if (rawJson.isNullOrBlank()) return emptySet()
            val parsed = MiniJson.parseObject(rawJson) ?: return emptySet()
            val rawList = (parsed["selectedConversationIds"] as? List<*>)
                ?: ((parsed["preferences"] as? Map<*, *>)?.get("selectedConversationIds") as? List<*>)
                ?: return emptySet()
            val result = LinkedHashSet<String>()
            for (item in rawList) {
                val value = (item as? String)?.trim().orEmpty()
                if (value.isNotEmpty()) {
                    result.add(value)
                }
            }
            return result
        }

        internal fun mergeSystemBubbleEnabledIntoPrefsJson(rawJson: String?, enabled: Boolean): String {
            val selectedIds = extractSelectedBubbleConversationIds(rawJson)
            if (selectedIds.isEmpty()) {
                return "{\"systemBubbleEnabled\":$enabled}"
            }
            val serializedIds = selectedIds.joinToString(",") { quoteJson(it) }
            return "{\"systemBubbleEnabled\":$enabled,\"selectedConversationIds\":[$serializedIds]}"
        }

        private fun quoteJson(value: String): String {
            val sb = StringBuilder(value.length + 2)
            sb.append('"')
            for (ch in value) {
                when (ch) {
                    '"' -> sb.append("\\\"")
                    '\\' -> sb.append("\\\\")
                    '\n' -> sb.append("\\n")
                    '\r' -> sb.append("\\r")
                    '\t' -> sb.append("\\t")
                    else -> sb.append(ch)
                }
            }
            sb.append('"')
            return sb.toString()
        }

        private val SYSTEM_BUBBLE_BOOL_REGEX =
            Regex("\"systemBubbleEnabled\"\\s*:\\s*(true|false)")

        fun isAllowedStorageKey(key: String): Boolean = when (key) {
            KEY_TOKEN,
            KEY_USER_ID,
            KEY_THEME,
            KEY_THEME_PRESET,
            KEY_LOCALE,
            KEY_CHAT_BUBBLE_PREFS,
            -> true
            else -> false
        }

        fun normalizeThemePreference(raw: String?): String = when (raw) {
            "light", "dark", "system" -> raw
            else -> DEFAULT_THEME
        }

        fun normalizeThemePreset(raw: String?): String = when (raw) {
            "apple-glass",
            "espresso-roast",
            "cyber-indigo",
            "matcha-zen",
            "nordic-aurora",
            "rose-noir",
            "catppuccin",
            "tokyo-night",
            "dracula",
            "gruvbox",
            "solarized",
            "kanagawa",
            "monokai-pro",
            "geist-mono",
            -> raw
            else -> DEFAULT_THEME_PRESET
        }

        fun normalizeTheme(raw: String?): String = normalizeThemePreference(raw)

        fun normalizeLocale(raw: String?): String = when (raw) {
            "en", "vi", "ja" -> raw
            else -> DEFAULT_LOCALE
        }
    }
}
