package com.jarvis.os.service

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import java.util.Locale

/**
 * Native Android 15 (API 35) compliant Foreground Microphone Service for J.A.R.V.I.S.
 * - Keeps lightweight standby wake-word detection active when minimized or screen-locked
 *   (subject to Android 15 FGS rules and OEM battery optimization exemption).
 * - Uses partial results for immediate "Hey Jarvis" detection with debounce cooldown.
 * - Speaks "Yes, sir." and waits for exact UtteranceProgressListener.onDone() before
 *   switching to command capture, then returns to standby automatically.
 * - Handles AudioFocus interruptions (phone calls, media apps) and screen state changes cleanly.
 */
class JarvisWakeWordService : Service(), TextToSpeech.OnInitListener {

    companion object {
        const val CHANNEL_ID = "jarvis_hands_free_voice_channel"
        const val NOTIFICATION_ID = 7001
        const val ACTION_START = "com.jarvis.os.action.START_WAKE_SERVICE"
        const val ACTION_STOP = "com.jarvis.os.action.STOP_WAKE_SERVICE"
        const val ACTION_PAUSE_FOR_LIVE_VOICE = "com.jarvis.os.action.PAUSE_FOR_LIVE_VOICE"
        const val ACTION_RESUME_STANDBY = "com.jarvis.os.action.RESUME_STANDBY"
        const val BROADCAST_WAKE_EVENT = "com.jarvis.os.WAKE_WORD_EVENT"
        const val EXTRA_TRANSCRIPT = "transcript"
        const val EXTRA_IS_WAKE_ONLY = "is_wake_only"

        @Volatile
        var isRunning: Boolean = false
            private set

        @Volatile
        var currentPhase: String = "OFF"
            private set

        @Volatile
        var detectionCount: Int = 0
            private set

        @Volatile
        var lastError: String? = null
            private set
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private var speechRecognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var audioManager: AudioManager? = null
    private var audioFocusRequest: AudioFocusRequest? = null

    private var handsFreeUntilMs: Long = 0L
    private var lastWakeDetectedMs: Long = 0L
    private var isSpeaking: Boolean = false
    private var pausedByAudioFocus: Boolean = false
    private var pausedForLiveVoice: Boolean = false
    private var restartDelayMs: Long = 300L

    private val wakeRegex = Regex(
        """\b(?:hey|he|hay|a|ok|okay|hi|hello)\s+(?:jarvis|jarviz|jarvish|jarvus|jarvas|charvis)\b[,\s.!?-]*""",
        RegexOption.IGNORE_CASE
    )

    private val audioFocusListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
        when (focusChange) {
            AudioManager.AUDIOFOCUS_LOSS,
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                // Pause mic cleanly during incoming phone calls or competing voice apps
                pausedByAudioFocus = true
                currentPhase = "PAUSED_AUDIO_FOCUS"
                speechRecognizer?.destroy()
                speechRecognizer = null
                updateNotification("Paused during audio/call interruption — will auto-resume")
            }
            AudioManager.AUDIOFOCUS_GAIN -> {
                if (pausedByAudioFocus && isRunning && !pausedForLiveVoice) {
                    pausedByAudioFocus = false
                    currentPhase = "STANDBY"
                    updateNotification("Standby: Listening for \"Hey Jarvis\"")
                    scheduleRestart(350L)
                }
            }
        }
    }

    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (!isRunning || pausedForLiveVoice || pausedByAudioFocus) return
            when (intent?.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    renewWakeLock()
                    updateNotification("Screen locked: Listening for \"Hey Jarvis\"")
                }
                Intent.ACTION_SCREEN_ON -> {
                    scheduleRestart(250L)
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        tts = TextToSpeech(this, this)
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_SCREEN_ON)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(screenReceiver, filter, RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(screenReceiver, filter)
        }
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            tts?.language = Locale.getDefault()
            tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}

                override fun onDone(utteranceId: String?) {
                    mainHandler.post {
                        isSpeaking = false
                        if (utteranceId == "jarvis_wake_ack" && isRunning && !pausedForLiveVoice) {
                            currentPhase = "LISTENING_COMMAND"
                            updateNotification("Awake (\"Yes, sir.\") — listening for command")
                            scheduleRestart(120L)
                            // Auto-return to standby after 12s of silence
                            mainHandler.postDelayed({
                                if (isRunning && currentPhase == "LISTENING_COMMAND" &&
                                    System.currentTimeMillis() >= handsFreeUntilMs
                                ) {
                                    currentPhase = "STANDBY"
                                    updateNotification("Standby: Listening for \"Hey Jarvis\"")
                                }
                            }, 12_200L)
                        } else if (isRunning && !pausedForLiveVoice) {
                            currentPhase = "STANDBY"
                            updateNotification("Standby: Listening for \"Hey Jarvis\"")
                            scheduleRestart(200L)
                        }
                    }
                }

                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                    mainHandler.post {
                        isSpeaking = false
                        if (isRunning) scheduleRestart(300L)
                    }
                }
            })
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopSelfCleanly()
                return START_NOT_STICKY
            }
            ACTION_PAUSE_FOR_LIVE_VOICE -> {
                pausedForLiveVoice = true
                currentPhase = "PAUSED_CONFLICT"
                mainHandler.removeCallbacksAndMessages(null)
                speechRecognizer?.destroy()
                speechRecognizer = null
                updateNotification("Paused while Live Voice owns the microphone")
                return START_STICKY
            }
            ACTION_RESUME_STANDBY -> {
                if (isRunning) {
                    pausedForLiveVoice = false
                    currentPhase = "STANDBY"
                    updateNotification("Standby: Listening for \"Hey Jarvis\"")
                    scheduleRestart(250L)
                }
                return START_STICKY
            }
        }

        val micGranted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED

        if (!micGranted) {
            lastError = "RECORD_AUDIO permission missing."
            isRunning = false
            currentPhase = "ERROR"
            stopSelf()
            return START_NOT_STICKY
        }

        val notification = buildPersistentNotification("Standby: Listening for \"Hey Jarvis\"")
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (se: SecurityException) {
            lastError = "Android 15 FGS SecurityException: must start from foreground UI."
            isRunning = false
            currentPhase = "ERROR"
            stopSelf()
            return START_NOT_STICKY
        }

        requestAudioFocus()
        renewWakeLock()
        pausedForLiveVoice = false
        pausedByAudioFocus = false
        lastError = null
        isRunning = true
        currentPhase = "STANDBY"
        mainHandler.post { startRecognizerLoop() }

        return START_STICKY
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        lastError = "Android 15 foreground service timeout reached."
        stopSelfCleanly()
    }

    private fun startRecognizerLoop() {
        if (!isRunning || isSpeaking || pausedForLiveVoice || pausedByAudioFocus) return
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            lastError = "Device SpeechRecognizer service unavailable."
            currentPhase = "ERROR"
            return
        }

        try {
            speechRecognizer?.destroy()
            val recognizer = SpeechRecognizer.createSpeechRecognizer(this)
            speechRecognizer = recognizer

            recognizer.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    restartDelayMs = 300L
                    lastError = null
                }

                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}

                override fun onError(error: Int) {
                    if (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY ||
                        error == SpeechRecognizer.ERROR_AUDIO
                    ) {
                        restartDelayMs = (restartDelayMs * 2).coerceAtMost(4000L)
                        lastError = "Audio/recognizer busy (code $error) — backing off."
                    } else if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                        lastError = "RECORD_AUDIO permission revoked."
                        stopSelfCleanly()
                        return
                    }
                    scheduleRestart(restartDelayMs)
                }

                override fun onPartialResults(partialResults: Bundle?) {
                    if (currentPhase != "STANDBY") return
                    val matches = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    val heard = matches?.firstOrNull()?.trim().orEmpty()
                    if (heard.isNotEmpty()) {
                        val wake = wakeRegex.find(heard)
                        if (wake != null) {
                            val remainder = heard.substring(wake.range.last + 1).trim()
                            if (remainder.isEmpty()) {
                                handleWakeOnlyTrigger(heard)
                            }
                        }
                    }
                }

                override fun onResults(results: Bundle?) {
                    val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    val heard = matches?.firstOrNull()?.trim().orEmpty()
                    if (heard.isNotEmpty()) {
                        handleFinalTranscript(heard)
                    }
                    if (!isSpeaking) {
                        scheduleRestart(restartDelayMs)
                    }
                }

                override fun onEvent(eventType: Int, params: Bundle?) {}
            })

            val recIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(
                    RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                    RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                )
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
            }
            recognizer.startListening(recIntent)
        } catch (ex: Exception) {
            lastError = ex.message
            scheduleRestart(restartDelayMs)
        }
    }

    private fun handleWakeOnlyTrigger(transcript: String) {
        val now = System.currentTimeMillis()
        if (now - lastWakeDetectedMs < 2200L) return
        lastWakeDetectedMs = now
        detectionCount += 1
        handsFreeUntilMs = now + 12_000L
        currentPhase = "WAKE_DETECTED"
        isSpeaking = true
        speechRecognizer?.destroy()
        speechRecognizer = null
        updateNotification("Heard \"Hey Jarvis\" — responding...")
        dispatchToApp(transcript, isWakeOnly = true)
        tts?.speak("Yes, sir.", TextToSpeech.QUEUE_FLUSH, null, "jarvis_wake_ack")
    }

    private fun handleFinalTranscript(transcript: String) {
        val now = System.currentTimeMillis()
        val wake = wakeRegex.find(transcript)
        val inCommandWindow = now < handsFreeUntilMs || currentPhase == "LISTENING_COMMAND"

        if (wake != null) {
            val remainder = transcript.substring(wake.range.last + 1).trim()
            if (remainder.isEmpty()) {
                handleWakeOnlyTrigger(transcript)
            } else {
                lastWakeDetectedMs = now
                detectionCount += 1
                handsFreeUntilMs = 0L
                currentPhase = "STANDBY"
                updateNotification("Standby: Listening for \"Hey Jarvis\"")
                dispatchToApp(transcript, isWakeOnly = false)
            }
        } else if (inCommandWindow) {
            handsFreeUntilMs = 0L
            currentPhase = "STANDBY"
            updateNotification("Standby: Listening for \"Hey Jarvis\"")
            dispatchToApp(transcript, isWakeOnly = false)
        }
    }

    private fun dispatchToApp(transcript: String, isWakeOnly: Boolean) {
        val intent = Intent(BROADCAST_WAKE_EVENT).apply {
            setPackage(packageName)
            putExtra(EXTRA_TRANSCRIPT, transcript)
            putExtra(EXTRA_IS_WAKE_ONLY, isWakeOnly)
        }
        sendBroadcast(intent)
    }

    private fun scheduleRestart(delayMs: Long) {
        if (!isRunning || isSpeaking || pausedForLiveVoice || pausedByAudioFocus) return
        mainHandler.removeCallbacksAndMessages(null)
        mainHandler.postDelayed({ startRecognizerLoop() }, delayMs)
    }

    private fun requestAudioFocus() {
        val am = audioManager ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                .setOnAudioFocusChangeListener(audioFocusListener)
                .build()
            audioFocusRequest = req
            am.requestAudioFocus(req)
        }
    }

    private fun abandonAudioFocus() {
        val am = audioManager ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            audioFocusRequest?.let { am.abandonAudioFocusRequest(it) }
        }
    }

    private fun renewWakeLock() {
        if (wakeLock?.isHeld == true) return
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "JARVIS::WakeWordLock").apply {
            setReferenceCounted(false)
            acquire(60 * 60 * 1000L)
        }
    }

    private fun updateNotification(statusText: String) {
        val nm = getSystemService(NotificationManager::class.java)
        nm.notify(NOTIFICATION_ID, buildPersistentNotification(statusText))
    }

    private fun buildPersistentNotification(statusText: String): Notification {
        val stopIntent = Intent(this, JarvisWakeWordService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPending = PendingIntent.getService(
            this,
            0,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("J.A.R.V.I.S. Hands-Free Active")
            .setContentText(statusText)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Turn Off", stopPending)
            .build()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "J.A.R.V.I.S. Hands-Free Voice",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Persistent indicator while J.A.R.V.I.S. listens for Hey Jarvis"
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(channel)
        }
    }

    private fun stopSelfCleanly() {
        isRunning = false
        currentPhase = "OFF"
        handsFreeUntilMs = 0L
        mainHandler.removeCallbacksAndMessages(null)
        speechRecognizer?.destroy()
        speechRecognizer = null
        abandonAudioFocus()
        if (wakeLock?.isHeld == true) {
            wakeLock?.release()
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        isRunning = false
        currentPhase = "OFF"
        mainHandler.removeCallbacksAndMessages(null)
        try {
            unregisterReceiver(screenReceiver)
        } catch (_: Exception) {}
        speechRecognizer?.destroy()
        tts?.shutdown()
        abandonAudioFocus()
        if (wakeLock?.isHeld == true) {
            wakeLock?.release()
        }
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
