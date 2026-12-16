package com.codeandcafe.blog

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.annotation.RequiresApi

/**
 * Snapshot of Android runtime permissions relevant to LiveKit audio/video calls.
 * Serializes to the exact JSON contract expected by `android-web-shell`.
 */
data class CallPermissionsStatus(
    val camera: Boolean = false,
    val microphone: Boolean = false,
    val bluetoothConnect: Boolean = false,
) {
    fun toJsonString(): String {
        return "{\"camera\":$camera,\"microphone\":$microphone,\"bluetoothConnect\":$bluetoothConnect}"
    }
}

/**
 * Manages voice communication audio routing and audio focus for active LiveKit calls.
 *
 * - Enters [AudioManager.MODE_IN_COMMUNICATION] and acquires transient voice communication
 *   audio focus ([AudioAttributes.USAGE_VOICE_COMMUNICATION]).
 * - Routes output between speakerphone and earpiece/headset using [AudioManager.setCommunicationDevice]
 *   on API 31+ with [AudioManager.setSpeakerphoneOn] fallback on API 26-30.
 * - Restores [AudioManager.MODE_NORMAL], clears communication device routing, and abandons
 *   audio focus on [release].
 */
class CallAudioManager(context: Context) {

    private val appContext = context.applicationContext
    private val audioManager: AudioManager? =
        appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    private val vibrator: Vibrator? = resolveVibrator(appContext)

    private val lock = Any()
    private var isCallActive: Boolean = false
    private var isSpeakerRequested: Boolean = false
    private var audioFocusRequest: AudioFocusRequest? = null
    private var incomingRingtone: Ringtone? = null
    private var isIncomingAlertActive: Boolean = false

    internal data class IncomingAlertBehavior(
        val playRingtone: Boolean,
        val vibrate: Boolean,
    )

    private val focusChangeListener = AudioManager.OnAudioFocusChangeListener {
        // LiveKit WebRTC handles transient audio interruptions; focus is explicitly
        // abandoned when the call session ends or the activity is destroyed.
    }

    fun setIncomingCallAlert(active: Boolean): Boolean {
        synchronized(lock) {
            if (!active) {
                stopIncomingAlertLocked()
                return true
            }
            if (isCallActive) {
                stopIncomingAlertLocked()
                return false
            }
            if (isIncomingAlertActive) {
                return true
            }

            val ringerMode = try {
                audioManager?.ringerMode ?: AudioManager.RINGER_MODE_NORMAL
            } catch (_: Throwable) {
                AudioManager.RINGER_MODE_NORMAL
            }
            val behavior = resolveIncomingAlertBehavior(ringerMode)
            if (!behavior.playRingtone && !behavior.vibrate) {
                return true
            }

            var startedAny = false
            if (behavior.playRingtone) {
                startedAny = startIncomingRingtoneLocked() || startedAny
            }
            if (behavior.vibrate) {
                startedAny = startIncomingVibrationLocked() || startedAny
            }
            isIncomingAlertActive = startedAny
            return true
        }
    }

    fun setCallAudioMode(active: Boolean, speakerOn: Boolean): Boolean {
        synchronized(lock) {
            stopIncomingAlertLocked()
            val am = audioManager ?: return false
            if (!active) {
                releaseLocked(am)
                return true
            }

            return try {
                requestVoiceFocusLocked(am)
                am.mode = AudioManager.MODE_IN_COMMUNICATION
                isCallActive = true
                isSpeakerRequested = speakerOn
                applyOutputRouteLocked(am, speakerOn)
                true
            } catch (_: Throwable) {
                false
            }
        }
    }

    fun setSpeakerphone(enabled: Boolean): Boolean {
        synchronized(lock) {
            val am = audioManager ?: return false
            return try {
                isSpeakerRequested = enabled
                applyOutputRouteLocked(am, enabled)
                true
            } catch (_: Throwable) {
                false
            }
        }
    }

    fun release() {
        synchronized(lock) {
            stopIncomingAlertLocked()
            val am = audioManager ?: return
            releaseLocked(am)
        }
    }

    private fun startIncomingRingtoneLocked(): Boolean {
        return try {
            val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE) ?: return false
            val ringtone = RingtoneManager.getRingtone(appContext, uri) ?: return false
            ringtone.audioAttributes = buildRingtoneAudioAttributes()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                ringtone.isLooping = true
            }
            ringtone.play()
            incomingRingtone = ringtone
            true
        } catch (_: Throwable) {
            incomingRingtone = null
            false
        }
    }

    private fun startIncomingVibrationLocked(): Boolean {
        val v = vibrator ?: return false
        return try {
            if (!v.hasVibrator()) {
                return false
            }
            val effect = VibrationEffect.createWaveform(INCOMING_VIBRATION_PATTERN, 0)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                vibrateApi33(v, effect)
            } else {
                @Suppress("DEPRECATION")
                v.vibrate(effect, buildRingtoneAudioAttributes())
            }
            true
        } catch (_: Throwable) {
            false
        }
    }

    @RequiresApi(Build.VERSION_CODES.TIRAMISU)
    private fun vibrateApi33(v: Vibrator, effect: VibrationEffect) {
        val attrs = VibrationAttributes.Builder()
            .setUsage(VibrationAttributes.USAGE_RINGTONE)
            .build()
        v.vibrate(effect, attrs)
    }

    private fun stopIncomingAlertLocked() {
        isIncomingAlertActive = false
        val ringtone = incomingRingtone
        incomingRingtone = null
        if (ringtone != null) {
            try {
                if (ringtone.isPlaying) {
                    ringtone.stop()
                }
            } catch (_: Throwable) {
                // Ignore ringtone stop errors.
            }
        }
        try {
            vibrator?.cancel()
        } catch (_: Throwable) {
            // Ignore vibrator cancel errors.
        }
    }

    private fun buildRingtoneAudioAttributes(): AudioAttributes {
        return AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
    }

    private fun releaseLocked(am: AudioManager) {
        val hadActiveState = isCallActive || isSpeakerRequested || audioFocusRequest != null
        if (!hadActiveState) {
            return
        }
        isCallActive = false
        isSpeakerRequested = false

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                clearCommunicationDeviceApi31(am)
            } else {
                @Suppress("DEPRECATION")
                am.isSpeakerphoneOn = false
            }
        } catch (_: Throwable) {
            // Ignore device routing errors during teardown.
        }

        try {
            am.mode = AudioManager.MODE_NORMAL
        } catch (_: Throwable) {
            // Ignore mode restoration errors during teardown.
        }

        val existingRequest = audioFocusRequest
        audioFocusRequest = null
        if (existingRequest != null) {
            try {
                am.abandonAudioFocusRequest(existingRequest)
            } catch (_: Throwable) {
                // Ignore focus release errors during teardown.
            }
        }
    }

    private fun requestVoiceFocusLocked(am: AudioManager) {
        if (audioFocusRequest != null) {
            return
        }
        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(attrs)
            .setAcceptsDelayedFocusGain(false)
            .setWillPauseWhenDucked(false)
            .setOnAudioFocusChangeListener(focusChangeListener)
            .build()
        am.requestAudioFocus(request)
        audioFocusRequest = request
    }

    private fun applyOutputRouteLocked(am: AudioManager, speakerOn: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            applyCommunicationDeviceApi31(am, speakerOn)
        } else {
            @Suppress("DEPRECATION")
            am.isSpeakerphoneOn = speakerOn
        }
    }

    @RequiresApi(Build.VERSION_CODES.S)
    private fun applyCommunicationDeviceApi31(am: AudioManager, speakerOn: Boolean) {
        val devices = am.availableCommunicationDevices
        val preferredType = selectPreferredCommunicationDeviceType(
            availableTypes = devices.map { it.type },
            speakerOn = speakerOn,
        )
        if (preferredType != null) {
            val match = devices.firstOrNull { it.type == preferredType }
            if (match != null) {
                am.setCommunicationDevice(match)
                return
            }
        }
        if (!speakerOn) {
            am.clearCommunicationDevice()
        }
    }

    @RequiresApi(Build.VERSION_CODES.S)
    private fun clearCommunicationDeviceApi31(am: AudioManager) {
        am.clearCommunicationDevice()
    }

    companion object {
        private val INCOMING_VIBRATION_PATTERN = longArrayOf(0L, 500L, 350L, 500L, 1200L)

        private val NON_SPEAKER_PRIORITY = intArrayOf(
            AudioDeviceInfo.TYPE_BLE_HEADSET,
            AudioDeviceInfo.TYPE_BLUETOOTH_SCO,
            AudioDeviceInfo.TYPE_USB_HEADSET,
            AudioDeviceInfo.TYPE_WIRED_HEADSET,
            AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
            AudioDeviceInfo.TYPE_BUILTIN_EARPIECE,
        )

        private fun resolveVibrator(context: Context): Vibrator? {
            return try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    val manager = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                    manager?.defaultVibrator
                } else {
                    @Suppress("DEPRECATION")
                    context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
                }
            } catch (_: Throwable) {
                null
            }
        }

        internal fun resolveIncomingAlertBehavior(ringerMode: Int): IncomingAlertBehavior {
            return when (ringerMode) {
                AudioManager.RINGER_MODE_NORMAL -> IncomingAlertBehavior(
                    playRingtone = true,
                    vibrate = true,
                )
                AudioManager.RINGER_MODE_VIBRATE -> IncomingAlertBehavior(
                    playRingtone = false,
                    vibrate = true,
                )
                AudioManager.RINGER_MODE_SILENT -> IncomingAlertBehavior(
                    playRingtone = false,
                    vibrate = false,
                )
                else -> IncomingAlertBehavior(
                    playRingtone = false,
                    vibrate = false,
                )
            }
        }

        internal fun selectPreferredCommunicationDeviceType(
            availableTypes: List<Int>,
            speakerOn: Boolean,
        ): Int? {
            if (availableTypes.isEmpty()) return null
            if (speakerOn) {
                return if (availableTypes.contains(AudioDeviceInfo.TYPE_BUILTIN_SPEAKER)) {
                    AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                } else {
                    null
                }
            }
            for (candidate in NON_SPEAKER_PRIORITY) {
                if (availableTypes.contains(candidate)) {
                    return candidate
                }
            }
            return null
        }
    }
}
