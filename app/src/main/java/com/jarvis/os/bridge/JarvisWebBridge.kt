package com.jarvis.os.bridge

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.jarvis.os.service.JarvisWakeWordService
import org.json.JSONObject

/**
 * Exposes window.JarvisAndroidBridge to the J.A.R.V.I.S. WebView so the "Hey Jarvis"
 * button controls the real Android 15 Foreground Microphone Service and reports real status.
 */
class JarvisWebBridge(
    private val activity: Activity,
    private val webView: WebView
) {
    @JavascriptInterface
    fun getVersion(): String = "1.0.0-android15"

    @JavascriptInterface
    fun startWakeWordService(): Boolean {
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
        return true
    }

    @JavascriptInterface
    fun stopWakeWordService(): Boolean {
        val intent = Intent(activity, JarvisWakeWordService::class.java).apply {
            action = JarvisWakeWordService.ACTION_STOP
        }
        activity.startService(intent)
        return true
    }

    @JavascriptInterface
    fun pauseWakeWordForLiveVoice(): Boolean {
        if (!JarvisWakeWordService.isRunning) return false
        val intent = Intent(activity, JarvisWakeWordService::class.java).apply {
            action = JarvisWakeWordService.ACTION_PAUSE_FOR_LIVE_VOICE
        }
        activity.startService(intent)
        return true
    }

    @JavascriptInterface
    fun resumeWakeWordStandby(): Boolean {
        if (!JarvisWakeWordService.isRunning) return false
        val intent = Intent(activity, JarvisWakeWordService::class.java).apply {
            action = JarvisWakeWordService.ACTION_RESUME_STANDBY
        }
        activity.startService(intent)
        return true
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

        val pm = activity.getSystemService(Context.POWER_SERVICE) as PowerManager
        val batteryExempt = pm.isIgnoringBatteryOptimizations(activity.packageName)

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
    fun requestBatteryOptimizationExemption(): Boolean {
        val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
            data = Uri.parse("package:${activity.packageName}")
        }
        activity.startActivity(intent)
        return true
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
}
