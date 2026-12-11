package com.jarvis.os

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.jarvis.os.bridge.JarvisWebBridge
import com.jarvis.os.service.JarvisWakeWordService

/**
 * Main full-screen Android shell for J.A.R.V.I.S.
 * Hosts the J.A.R.V.I.S. interface inside WebView, exposes window.JarvisAndroidBridge,
 * handles WebView microphone/camera permissions, and routes background "Hey Jarvis"
 * wake-word broadcasts from JarvisWakeWordService straight into the UI.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var bridge: JarvisWebBridge
    private var pendingWebPermissionRequest: PermissionRequest? = null

    private val wakeEventReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != JarvisWakeWordService.BROADCAST_WAKE_EVENT) return
            val transcript = intent.getStringExtra(JarvisWakeWordService.EXTRA_TRANSCRIPT).orEmpty()
            val isWakeOnly = intent.getBooleanExtra(JarvisWakeWordService.EXTRA_IS_WAKE_ONLY, false)
            if (transcript.isNotBlank()) {
                bridge.emitVoiceCommandToWeb(transcript, isWakeOnly)
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this).apply {
            setBackgroundColor(0xFF050811.toInt())
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.javaScriptCanOpenWindowsAutomatically = true
            settings.setSupportMultipleWindows(false)
        }

        bridge = JarvisWebBridge(this, webView)
        webView.addJavascriptInterface(bridge, "JarvisAndroidBridge")

        webView.webViewClient = object : WebViewClient() {}
        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                val needed = mutableListOf<String>()
                if (request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                    if (ContextCompat.checkSelfPermission(
                            this@MainActivity,
                            Manifest.permission.RECORD_AUDIO
                        ) != PackageManager.PERMISSION_GRANTED
                    ) {
                        needed.add(Manifest.permission.RECORD_AUDIO)
                    }
                }
                if (request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) {
                    if (ContextCompat.checkSelfPermission(
                            this@MainActivity,
                            Manifest.permission.CAMERA
                        ) != PackageManager.PERMISSION_GRANTED
                    ) {
                        needed.add(Manifest.permission.CAMERA)
                    }
                }

                if (needed.isEmpty()) {
                    runOnUiThread { request.grant(request.resources) }
                } else {
                    pendingWebPermissionRequest?.deny()
                    pendingWebPermissionRequest = request
                    ActivityCompat.requestPermissions(
                        this@MainActivity,
                        needed.toTypedArray(),
                        REQUEST_WEB_MEDIA_PERMS
                    )
                }
            }
        }

        setContentView(webView)
        registerWakeReceiver()
        webView.loadUrl(BuildConfig.JARVIS_WEB_URL)
    }

    private fun registerWakeReceiver() {
        val filter = IntentFilter(JarvisWakeWordService.BROADCAST_WAKE_EVENT)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(wakeEventReceiver, filter, RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(wakeEventReceiver, filter)
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQUEST_WEB_MEDIA_PERMS) {
            val req = pendingWebPermissionRequest
            pendingWebPermissionRequest = null
            if (req != null) {
                val allGranted = grantResults.isNotEmpty() &&
                    grantResults.all { it == PackageManager.PERMISSION_GRANTED }
                if (allGranted) {
                    req.grant(req.resources)
                } else {
                    req.deny()
                }
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (this::webView.isInitialized && webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }

    override fun onDestroy() {
        try {
            unregisterReceiver(wakeEventReceiver)
        } catch (_: Exception) {
        }
        pendingWebPermissionRequest?.deny()
        pendingWebPermissionRequest = null
        if (this::webView.isInitialized) {
            webView.destroy()
        }
        super.onDestroy()
    }

    companion object {
        private const val REQUEST_WEB_MEDIA_PERMS = 9002
    }
}
