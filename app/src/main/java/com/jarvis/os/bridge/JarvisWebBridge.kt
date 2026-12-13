package com.jarvis.os.bridge

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.jarvis.os.network.AndroidGeminiClient
import com.jarvis.os.permissions.StartupPermissionManager
import com.jarvis.os.service.JarvisWakeWordService
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.Executors

/**
 * Exposes window.JarvisAndroidBridge to the J.A.R.V.I.S. WebView:
 * - Android 15 Foreground Microphone Wake-Word Service ("Hey Jarvis")
 * - Built-in Android SpeechRecognizer for Live Voice (zero API keys)
 * - Built-in Android TextToSpeech with English/Hindi/Urdu/Hinglish locale matching
 * - Real BatteryManager & hardware telemetry + Flashlight control + Settings shortcuts
 * - Runtime permission status inspection and re-request bridge
 */
class JarvisWebBridge(
    private val activity: Activity,
    private val webView: WebView,
    private val onRequestAllPermissions: (() -> Unit)? = null
) : TextToSpeech.OnInitListener {

    private val mainHandler = Handler(Looper.getMainLooper())
    private val ioExecutor = Executors.newCachedThreadPool()
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var liveRecognizer: SpeechRecognizer? = null
    private var liveVoiceActive = false
    private var liveVoiceLang = "en-US"
    private var isSpeakingNative = false

    init {
        try {
            tts = TextToSpeech(activity.applicationContext, this)
        } catch (_: Exception) {
            ttsReady = false
        }
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            ttsReady = true
            tts?.language = Locale.getDefault()
            tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {}

                override fun onDone(utteranceId: String?) {
                    mainHandler.post {
                        isSpeakingNative = false
                        webView.evaluateJavascript(
                            "window.__jarvisOnNativeTtsDone && window.__jarvisOnNativeTtsDone();",
                            null
                        )
                        if (liveVoiceActive) {
                            scheduleLiveRecognizer(180L)
                        }
                    }
                }

                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                    mainHandler.post {
                        isSpeakingNative = false
                        webView.evaluateJavascript(
                            "window.__jarvisOnNativeTtsDone && window.__jarvisOnNativeTtsDone();",
                            null
                        )
                        if (liveVoiceActive) {
                            scheduleLiveRecognizer(300L)
                        }
                    }
                }
            })
        }
    }

    @JavascriptInterface
    fun getVersion(): String = "1.1.0-android15"

    @JavascriptInterface
    fun getDeviceTelemetry(): String {
        return try {
            val bm = activity.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
            val level = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
            val charging = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                bm?.isCharging ?: false
            } else {
                false
            }
            val hasFlash = activity.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_FLASH)
            val hasSpeech = SpeechRecognizer.isRecognitionAvailable(activity)

            JSONObject().apply {
                put("manufacturer", Build.MANUFACTURER)
                put("model", Build.MODEL)
                put("androidRelease", Build.VERSION.RELEASE)
                put("sdkInt", Build.VERSION.SDK_INT)
                put("batterySupported", level in 0..100)
                put("batteryLevel", if (level in 0..100) level else JSONObject.NULL)
                put("batteryCharging", charging)
                put("flashlightSupported", hasFlash)
                put("speechRecognitionAvailable", hasSpeech)
                put("ttsReady", ttsReady)
            }.toString()
        } catch (_: Exception) {
            JSONObject().apply {
                put("manufacturer", Build.MANUFACTURER)
                put("model", Build.MODEL)
                put("androidRelease", Build.VERSION.RELEASE)
                put("sdkInt", Build.VERSION.SDK_INT)
                put("batterySupported", false)
                put("batteryLevel", JSONObject.NULL)
                put("batteryCharging", false)
                put("flashlightSupported", false)
                put("speechRecognitionAvailable", false)
                put("ttsReady", ttsReady)
            }.toString()
        }
    }

    @JavascriptInterface
    fun toggleFlashlight(on: Boolean): Boolean {
        return try {
            val cm = activity.getSystemService(Context.CAMERA_SERVICE) as CameraManager
            val cameraId = cm.cameraIdList.firstOrNull { id ->
                cm.getCameraCharacteristics(id)
                    .get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
            } ?: return false
            cm.setTorchMode(cameraId, on)
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun openAndroidSettings(section: String): Boolean {
        return try {
            val intent = when (section.lowercase(Locale.ROOT)) {
                "wifi" -> Intent(Settings.ACTION_WIFI_SETTINGS)
                "bluetooth" -> Intent(Settings.ACTION_BLUETOOTH_SETTINGS)
                "battery" -> Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                    data = Uri.parse("package:${activity.packageName}")
                }
                else -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.parse("package:${activity.packageName}")
                }
            }
            activity.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun speakNative(text: String, bcp47: String, speed: Float, pitch: Float): Boolean {
        val engine = tts
        if (!ttsReady || engine == null || text.isBlank()) return false
        return try {
            mainHandler.post {
                isSpeakingNative = true
                if (liveVoiceActive) {
                    liveRecognizer?.destroy()
                    liveRecognizer = null
                }
                val locale = Locale.forLanguageTag(bcp47.ifBlank { "en-US" })
                var res = engine.setLanguage(locale)
                if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                    val fallbacks = if (bcp47.lowercase(Locale.ROOT).startsWith("ks")) {
                        listOf("ur-PK", "ur-IN", "hi-IN", "en-IN", "en-US")
                    } else {
                        listOf("en-IN", "en-US")
                    }
                    for (tag in fallbacks) {
                        res = engine.setLanguage(Locale.forLanguageTag(tag))
                        if (res != TextToSpeech.LANG_MISSING_DATA && res != TextToSpeech.LANG_NOT_SUPPORTED) {
                            break
                        }
                    }
                }
                engine.setSpeechRate(speed.coerceIn(0.6f, 1.6f))
                engine.setPitch(pitch.coerceIn(0.6f, 1.5f))
                engine.speak(text.take(900), TextToSpeech.QUEUE_FLUSH, null, "jarvis_native_tts")
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun stopNativeSpeech(): Boolean {
        mainHandler.post {
            isSpeakingNative = false
            tts?.stop()
        }
        return true
    }

    @JavascriptInterface
    fun startNativeLiveVoice(bcp47: String): Boolean {
        val micGranted = ContextCompat.checkSelfPermission(
            activity,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED

        if (!micGranted) {
            requestAndroid15Permissions()
            emitNativeLiveState("error", "Grant Microphone permission to start Live Voice.")
            return false
        }

        if (!SpeechRecognizer.isRecognitionAvailable(activity)) {
            emitNativeLiveState("error", "Android Speech Recognition service is unavailable on this device.")
            return false
        }

        liveVoiceLang = bcp47.ifBlank { "en-US" }
        liveVoiceActive = true
        emitNativeLiveState("connected", "Android built-in Live Voice active (zero API keys).")
        mainHandler.post { startLiveRecognizerOnce() }
        return true
    }

    @JavascriptInterface
    fun stopNativeLiveVoice(): Boolean {
        liveVoiceActive = false
        mainHandler.post {
            mainHandler.removeCallbacksAndMessages(null)
            liveRecognizer?.destroy()
            liveRecognizer = null
        }
        emitNativeLiveState("disconnected", "Live Voice stopped.")
        return true
    }

    private fun scheduleLiveRecognizer(delayMs: Long) {
        if (!liveVoiceActive || isSpeakingNative) return
        mainHandler.removeCallbacksAndMessages(null)
        mainHandler.postDelayed({ startLiveRecognizerOnce() }, delayMs)
    }

    private fun startLiveRecognizerOnce() {
        if (!liveVoiceActive || isSpeakingNative) return
        try {
            liveRecognizer?.destroy()
            val recognizer = SpeechRecognizer.createSpeechRecognizer(activity)
            liveRecognizer = recognizer
            recognizer.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {
                    val norm = ((rmsdB + 2f) / 12f).coerceIn(0f, 1f)
                    webView.evaluateJavascript(
                        "window.__jarvisOnNativeInputLevel && window.__jarvisOnNativeInputLevel($norm);",
                        null
                    )
                }

                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}

                override fun onError(error: Int) {
                    if (!liveVoiceActive) return
                    if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                        liveVoiceActive = false
                        emitNativeLiveState("error", "Microphone permission denied.")
                        return
                    }
                    scheduleLiveRecognizer(450L)
                }

                override fun onResults(results: Bundle?) {
                    val heard = results
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                        ?.trim()
                        .orEmpty()
                    if (heard.isNotEmpty()) {
                        emitVoiceCommandToWeb(heard, isWakeOnly = false)
                    }
                    if (liveVoiceActive && !isSpeakingNative) {
                        scheduleLiveRecognizer(350L)
                    }
                }

                override fun onPartialResults(partialResults: Bundle?) {}
                override fun onEvent(eventType: Int, params: Bundle?) {}
            })

            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(
                    RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                    RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                )
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, liveVoiceLang)
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            }
            recognizer.startListening(intent)
        } catch (ex: Exception) {
            emitNativeLiveState("error", ex.message ?: "Unable to start Android SpeechRecognizer.")
            liveVoiceActive = false
        }
    }

    private fun emitNativeLiveState(state: String, detail: String) {
        val s = JSONObject.quote(state)
        val d = JSONObject.quote(detail)
        activity.runOnUiThread {
            webView.evaluateJavascript(
                "window.__jarvisOnNativeLiveState && window.__jarvisOnNativeLiveState($s, $d);",
                null
            )
        }
    }

    @JavascriptInterface
    fun startWakeWordService(): Boolean {
        return try {
            val micGranted = ContextCompat.checkSelfPermission(
                activity,
                Manifest.permission.RECORD_AUDIO
            ) == PackageManager.PERMISSION_GRANTED

            if (!micGranted) {
                requestAndroid15Permissions()
                return false
            }

            val intent = Intent(activity, JarvisWakeWordService::class.java).apply {
                action = JarvisWakeWordService.ACTION_START
            }
            ContextCompat.startForegroundService(activity, intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun stopWakeWordService(): Boolean {
        return try {
            val intent = Intent(activity, JarvisWakeWordService::class.java).apply {
                action = JarvisWakeWordService.ACTION_STOP
            }
            activity.startService(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun pauseWakeWordForLiveVoice(): Boolean {
        if (!JarvisWakeWordService.isRunning) return false
        return try {
            val intent = Intent(activity, JarvisWakeWordService::class.java).apply {
                action = JarvisWakeWordService.ACTION_PAUSE_FOR_LIVE_VOICE
            }
            activity.startService(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun resumeWakeWordStandby(): Boolean {
        if (!JarvisWakeWordService.isRunning) return false
        return try {
            val intent = Intent(activity, JarvisWakeWordService::class.java).apply {
                action = JarvisWakeWordService.ACTION_RESUME_STANDBY
            }
            activity.startService(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun getWakeWordServiceStatus(): String {
        val micGranted = ContextCompat.checkSelfPermission(
            activity,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED

        val notifGranted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                activity,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }

        val pm = activity.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val batteryExempt = try {
            pm?.isIgnoringBatteryOptimizations(activity.packageName) ?: false
        } catch (_: Exception) {
            false
        }

        return JSONObject().apply {
            put("supported", true)
            put("running", JarvisWakeWordService.isRunning)
            put("phase", JarvisWakeWordService.currentPhase)
            put("detectionCount", JarvisWakeWordService.detectionCount)
            put("lastError", JarvisWakeWordService.lastError)
            put("foregroundNotificationActive", JarvisWakeWordService.isRunning && notifGranted)
            put("micPermissionGranted", micGranted)
            put("notificationPermissionGranted", notifGranted)
            put("batteryOptimizationIgnored", batteryExempt)
            put("androidSdkInt", Build.VERSION.SDK_INT)
            put("mode", "native-android-foreground-service")
            put(
                "detail",
                when {
                    JarvisWakeWordService.lastError != null -> JarvisWakeWordService.lastError
                    JarvisWakeWordService.isRunning ->
                        "Native Android 15 foreground microphone service (${JarvisWakeWordService.currentPhase}) with persistent notification."
                    !micGranted ->
                        "Grant RECORD_AUDIO permission to enable background Hey Jarvis listening."
                    else ->
                        "Native Android foreground microphone service ready (OFF)."
                }
            )
        }.toString()
    }

    @JavascriptInterface
    fun requestAndroid15Permissions(): Boolean {
        val perms = mutableListOf(Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        ActivityCompat.requestPermissions(activity, perms.toTypedArray(), 9001)
        return true
    }

    @JavascriptInterface
    fun requestAllStartupPermissions(): Boolean {
        val handler = onRequestAllPermissions
        if (handler != null) {
            activity.runOnUiThread { handler.invoke() }
            return true
        }
        val missing = StartupPermissionManager.getMissingPermissions(activity)
        if (missing.isEmpty()) return true
        StartupPermissionManager.recordPermissionsRequested(activity, missing)
        ActivityCompat.requestPermissions(activity, missing.toTypedArray(), 9003)
        return true
    }

    @JavascriptInterface
    fun getRuntimePermissionsStatus(): String {
        return StartupPermissionManager.buildStatusJson(activity)
    }

    @JavascriptInterface
    fun hasNativeGeminiClient(): Boolean = true

    @JavascriptInterface
    fun verifyGeminiKeyAsync(requestId: String, apiKey: String): Boolean {
        if (requestId.isBlank()) return false
        ioExecutor.execute {
            val resultJson = AndroidGeminiClient.verifyApiKey(apiKey)
            emitNativeGeminiResult(requestId, resultJson)
        }
        return true
    }

    @JavascriptInterface
    fun generateGeminiAsync(requestId: String, apiKey: String, payloadJson: String): Boolean {
        if (requestId.isBlank()) return false
        ioExecutor.execute {
            val resultJson = AndroidGeminiClient.generateContent(apiKey, payloadJson)
            emitNativeGeminiResult(requestId, resultJson)
        }
        return true
    }

    private fun emitNativeGeminiResult(requestId: String, resultJson: String) {
        val idArg = JSONObject.quote(requestId)
        val payloadArg = JSONObject.quote(resultJson)
        activity.runOnUiThread {
            webView.evaluateJavascript(
                "window.__jarvisOnNativeGeminiResult && window.__jarvisOnNativeGeminiResult($idArg, $payloadArg);",
                null
            )
        }
    }

    @JavascriptInterface
    fun requestBatteryOptimizationExemption(): Boolean {
        return openAndroidSettings("battery")
    }

    fun emitPermissionsUpdatedToWeb(statusJson: String) {
        val escaped = JSONObject.quote(statusJson)
        activity.runOnUiThread {
            webView.evaluateJavascript(
                "window.__jarvisOnPermissionsChanged && window.__jarvisOnPermissionsChanged($escaped);",
                null
            )
        }
    }

    fun emitVoiceCommandToWeb(transcript: String, isWakeOnly: Boolean) {
        val escaped = JSONObject.quote(transcript)
        activity.runOnUiThread {
            if (isWakeOnly) {
                webView.evaluateJavascript(
                    "window.__jarvisOnWakeWordDetected && window.__jarvisOnWakeWordDetected({ phrase: $escaped });",
                    null
                )
            } else {
                webView.evaluateJavascript(
                    "window.__jarvisOnVoiceCommand && window.__jarvisOnVoiceCommand($escaped);",
                    null
                )
            }
        }
    }

    fun destroy() {
        liveVoiceActive = false
        mainHandler.removeCallbacksAndMessages(null)
        try {
            liveRecognizer?.destroy()
            liveRecognizer = null
        } catch (_: Exception) {
        }
        try {
            tts?.stop()
            tts?.shutdown()
            tts = null
        } catch (_: Exception) {
        }
        try {
            ioExecutor.shutdownNow()
        } catch (_: Exception) {
        }
    }
}
