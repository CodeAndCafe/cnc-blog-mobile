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
 * preferences (`theme`, `locale`).
 */
class SecurePrefsVault(context: Context) {

    private val appContext = context.applicationContext
    private val securePrefs: SharedPreferences =
        appContext.getSharedPreferences(SECURE_PREFS_NAME, Context.MODE_PRIVATE)
    private val uiPrefs: SharedPreferences =
        appContext.getSharedPreferences(UI_PREFS_NAME, Context.MODE_PRIVATE)

    // In-memory fallback used only if device Keystore is temporarily unavailable; never writes plaintext to disk.
    private val volatileFallback = mutableMapOf<String, String>()

    @Synchronized
    fun getToken(): String? = readEncrypted(KEY_TOKEN)

    @Synchronized
    fun setToken(value: String) {
        if (value.isBlank()) {
            removeToken()
        } else {
            writeEncrypted(KEY_TOKEN, value)
        }
    }

    @Synchronized
    fun removeToken() {
        volatileFallback.remove(KEY_TOKEN)
        securePrefs.edit().remove(KEY_TOKEN).apply()
    }

    @Synchronized
    fun getUserId(): String? = readEncrypted(KEY_USER_ID)

    @Synchronized
    fun setUserId(value: String) {
        if (value.isBlank()) {
            removeUserId()
        } else {
            writeEncrypted(KEY_USER_ID, value)
        }
    }

    @Synchronized
    fun removeUserId() {
        volatileFallback.remove(KEY_USER_ID)
        securePrefs.edit().remove(KEY_USER_ID).apply()
    }

    @Synchronized
    fun getTheme(): String {
        val raw = uiPrefs.getString(KEY_THEME, DEFAULT_THEME)
        return normalizeThemePreference(raw)
    }

    @Synchronized
    fun getThemePreference(): String = getTheme()

    @Synchronized
    fun setTheme(value: String) {
        uiPrefs.edit().putString(KEY_THEME, normalizeThemePreference(value)).apply()
    }

    @Synchronized
    fun setThemePreference(value: String) {
        setTheme(value)
    }

    @Synchronized
    fun getThemePreset(): String {
        val raw = uiPrefs.getString(KEY_THEME_PRESET, DEFAULT_THEME_PRESET)
        return normalizeThemePreset(raw)
    }

    @Synchronized
    fun setThemePreset(value: String) {
        uiPrefs.edit().putString(KEY_THEME_PRESET, normalizeThemePreset(value)).apply()
    }

    @Synchronized
    fun getLocale(): String {
        val raw = uiPrefs.getString(KEY_LOCALE, DEFAULT_LOCALE)
        return normalizeLocale(raw)
    }

    @Synchronized
    fun setLocale(value: String) {
        uiPrefs.edit().putString(KEY_LOCALE, normalizeLocale(value)).apply()
    }

    @Synchronized
    fun setValue(key: String, value: String) {
        when (key) {
            KEY_TOKEN -> setToken(value)
            KEY_USER_ID -> setUserId(value)
            KEY_THEME -> setTheme(value)
            KEY_THEME_PRESET -> setThemePreset(value)
            KEY_LOCALE -> setLocale(value)
        }
    }

    @Synchronized
    fun removeValue(key: String) {
        when (key) {
            KEY_TOKEN -> removeToken()
            KEY_USER_ID -> removeUserId()
            KEY_THEME -> uiPrefs.edit().remove(KEY_THEME).apply()
            KEY_THEME_PRESET -> uiPrefs.edit().remove(KEY_THEME_PRESET).apply()
            KEY_LOCALE -> uiPrefs.edit().remove(KEY_LOCALE).apply()
        }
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

        private const val SECURE_PREFS_NAME = "codeandcafe_secure_prefs"
        private const val UI_PREFS_NAME = "codeandcafe_ui_prefs"

        const val KEY_TOKEN = "token"
        const val KEY_USER_ID = "userId"
        const val KEY_THEME = "theme"
        const val KEY_THEME_PRESET = "themePreset"
        const val KEY_LOCALE = "locale"

        const val DEFAULT_THEME = "system"
        const val DEFAULT_THEME_PRESET = "apple-glass"
        const val DEFAULT_LOCALE = "vi"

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
