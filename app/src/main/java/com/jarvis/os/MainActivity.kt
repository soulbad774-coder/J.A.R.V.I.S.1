package com.jarvis.os

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.webkit.WebViewAssetLoader
import com.jarvis.os.bridge.JarvisWebBridge
import com.jarvis.os.permissions.StartupPermissionManager
import com.jarvis.os.service.JarvisWakeWordService
import java.io.ByteArrayInputStream

/**
 * Main full-screen Android shell for J.A.R.V.I.S.
 * - Loads bundled local web assets via AndroidX WebViewAssetLoader (zero remote preview URL 404s)
 * - Supports native Android File Picker (<input type="file"> via ActivityResultContracts)
 * - Grants WebView Microphone & Camera permissions cleanly
 * - Bridges Android 15 Foreground Microphone Wake Service, built-in Android TTS & SpeechRecognizer,
 *   flashlight control, and live battery/device telemetry to window.JarvisAndroidBridge.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var bridge: JarvisWebBridge
    private lateinit var assetLoader: WebViewAssetLoader
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var activePermissionDialog: AlertDialog? = null
    private var rationaleRetryAttempted = false
    private var startupPromptInFlight = false

    private val startupPermissionsLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { _ ->
        startupPromptInFlight = false
        handleStartupPermissionResults()
    }

    private val appSettingsLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) {
        syncPermissionsToWeb()
    }

    private val filePickerLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback
        filePathCallback = null
        if (callback == null) return@registerForActivityResult

        if (result.resultCode != Activity.RESULT_OK || result.data == null) {
            callback.onReceiveValue(null)
            return@registerForActivityResult
        }

        val data = result.data!!
        val uris = mutableListOf<Uri>()
        val clip = data.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i).uri?.let { uris.add(it) }
            }
        } else {
            data.data?.let { uris.add(it) }
        }
        callback.onReceiveValue(if (uris.isNotEmpty()) uris.toTypedArray() else null)
    }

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

        assetLoader = WebViewAssetLoader.Builder()
            .setDomain(APP_ASSETS_HOST)
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            setBackgroundColor(0xFF050811.toInt())
            overScrollMode = View.OVER_SCROLL_NEVER
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            settings.allowFileAccess = false
            settings.allowContentAccess = true
            settings.javaScriptCanOpenWindowsAutomatically = true
            settings.setSupportMultipleWindows(false)
            settings.cacheMode = WebSettings.LOAD_DEFAULT
        }

        bridge = JarvisWebBridge(this, webView) {
            requestStartupPermissionsIfNeeded(forcePrompt = true)
        }
        webView.addJavascriptInterface(bridge, "JarvisAndroidBridge")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                return try {
                    val uri = request.url
                    if (uri.host != APP_ASSETS_HOST) {
                        return super.shouldInterceptRequest(view, request)
                    }

                    val path = uri.path ?: "/"

                    // Handle standalone local /api/* calls cleanly with JSON instead of 404 or HTML fallback
                    if (path.startsWith("/api/")) {
                        return handleStandaloneApiRequest(path)
                    }

                    // Serve bundled APK assets (index.html, JS, CSS, SVG, images)
                    val normalizedUri = if (path == "/" || path.isEmpty()) {
                        Uri.parse(BuildConfig.JARVIS_LOCAL_START_URL)
                    } else {
                        uri
                    }

                    val assetResponse = assetLoader.shouldInterceptRequest(normalizedUri)
                    if (assetResponse != null) {
                        return assetResponse
                    }

                    // SPA fallback: route non-file internal paths back to bundled index.html
                    val lastSegment = path.substringAfterLast('/')
                    if (!lastSegment.contains('.')) {
                        val stream = assets.open("index.html")
                        return WebResourceResponse("text/html", "UTF-8", 200, "OK", emptyMap(), stream)
                    }

                    null
                } catch (_: Exception) {
                    null
                }
            }

            override fun onRenderProcessGone(
                view: WebView?,
                detail: RenderProcessGoneDetail?
            ): Boolean {
                // Recover gracefully if Android reclaims or crashes the WebView renderer process
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        recreate()
                    }
                }
                return true
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val host = request.url.host.orEmpty()
                if (host == APP_ASSETS_HOST) {
                    return false
                }
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, request.url))
                    true
                } catch (_: Exception) {
                    false
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback

                return try {
                    val acceptTypes = fileChooserParams?.acceptTypes
                        ?.filter { it.isNotBlank() }
                        ?.toTypedArray()
                        ?: emptyArray()

                    val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = if (acceptTypes.size == 1 && acceptTypes[0].contains('/')) {
                            acceptTypes[0]
                        } else {
                            "*/*"
                        }
                        if (acceptTypes.size > 1) {
                            putExtra(Intent.EXTRA_MIME_TYPES, acceptTypes)
                        }
                        if (fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                        }
                    }

                    filePickerLauncher.launch(Intent.createChooser(intent, "Select file for J.A.R.V.I.S."))
                    true
                } catch (_: Exception) {
                    this@MainActivity.filePathCallback?.onReceiveValue(null)
                    this@MainActivity.filePathCallback = null
                    false
                }
            }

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
        webView.loadUrl(BuildConfig.JARVIS_LOCAL_START_URL)

        // Automatically check and request all required runtime permissions immediately on launch
        if (savedInstanceState == null) {
            requestStartupPermissionsIfNeeded(forcePrompt = false)
        }
    }

    /**
     * Checks all required runtime permissions for the current Android version and
     * immediately launches the standard Android runtime permission prompt if any are missing.
     */
    fun requestStartupPermissionsIfNeeded(forcePrompt: Boolean = false) {
        if (isFinishing || isDestroyed) return
        val missing = StartupPermissionManager.getMissingPermissions(this)
        if (missing.isEmpty()) {
            syncPermissionsToWeb()
            return
        }

        if (startupPromptInFlight) return

        if (forcePrompt) {
            rationaleRetryAttempted = false
            val partition = StartupPermissionManager.partitionDeniedPermissions(this, missing)
            if (partition.rationaleEligible.isEmpty() && partition.permanentlyDenied.isNotEmpty()) {
                showPermanentlyDeniedDialog(
                    permanentlyDenied = partition.permanentlyDenied,
                    rationaleEligible = emptyList()
                )
                return
            }
        }

        startupPromptInFlight = true
        StartupPermissionManager.recordPermissionsRequested(this, missing)
        startupPermissionsLauncher.launch(missing.toTypedArray())
    }

    private fun handleStartupPermissionResults() {
        syncPermissionsToWeb()
        if (isFinishing || isDestroyed) return

        val stillMissing = StartupPermissionManager.getMissingPermissions(this)
        if (stillMissing.isEmpty()) {
            rationaleRetryAttempted = false
            return
        }

        val partition = StartupPermissionManager.partitionDeniedPermissions(this, stillMissing)
        if (partition.isEmpty) return

        when {
            partition.permanentlyDenied.isNotEmpty() -> {
                showPermanentlyDeniedDialog(
                    permanentlyDenied = partition.permanentlyDenied,
                    rationaleEligible = partition.rationaleEligible
                )
            }
            partition.rationaleEligible.isNotEmpty() && !rationaleRetryAttempted -> {
                showPermissionRationaleDialog(partition.rationaleEligible)
            }
        }
    }

    private fun showPermissionRationaleDialog(deniedPermissions: List<String>) {
        if (isFinishing || isDestroyed) return
        val bullets = StartupPermissionManager.buildCapabilityRationaleLines(deniedPermissions)
            .joinToString("\n")
        val message = buildString {
            append("J.A.R.V.I.S. uses these permissions so voice, vision, files, and smart routines work smoothly:\n\n")
            append(bullets)
            append("\n\nYou can grant them now or continue with limited features.")
        }

        activePermissionDialog?.dismiss()
        activePermissionDialog = AlertDialog.Builder(this)
            .setTitle("Permissions Needed for J.A.R.V.I.S.")
            .setMessage(message)
            .setCancelable(true)
            .setPositiveButton("Allow Permissions") { dialog, _ ->
                dialog.dismiss()
                rationaleRetryAttempted = true
                startupPromptInFlight = true
                StartupPermissionManager.recordPermissionsRequested(this, deniedPermissions)
                startupPermissionsLauncher.launch(deniedPermissions.toTypedArray())
            }
            .setNegativeButton("Not Now") { dialog, _ ->
                dialog.dismiss()
            }
            .show()
    }

    private fun showPermanentlyDeniedDialog(
        permanentlyDenied: List<String>,
        rationaleEligible: List<String>
    ) {
        if (isFinishing || isDestroyed) return
        val bullets = StartupPermissionManager.buildCapabilityRationaleLines(permanentlyDenied)
            .joinToString("\n")
        val message = buildString {
            append("Some permissions were permanently denied and can only be enabled in Android App Settings:\n\n")
            append(bullets)
            append("\n\nOpen Settings → Permissions to enable them anytime.")
        }

        activePermissionDialog?.dismiss()
        val builder = AlertDialog.Builder(this)
            .setTitle("Enable Permissions in Settings")
            .setMessage(message)
            .setCancelable(true)
            .setPositiveButton("Open App Settings") { dialog, _ ->
                dialog.dismiss()
                try {
                    appSettingsLauncher.launch(
                        StartupPermissionManager.createAppSettingsIntent(packageName)
                    )
                } catch (_: Exception) {
                    // Fallback gracefully if device lacks Settings handler
                }
            }
            .setNegativeButton("Continue Anyway") { dialog, _ ->
                dialog.dismiss()
            }

        if (rationaleEligible.isNotEmpty() && !rationaleRetryAttempted) {
            builder.setNeutralButton("Retry Others") { dialog, _ ->
                dialog.dismiss()
                rationaleRetryAttempted = true
                startupPromptInFlight = true
                StartupPermissionManager.recordPermissionsRequested(this, rationaleEligible)
                startupPermissionsLauncher.launch(rationaleEligible.toTypedArray())
            }
        }

        activePermissionDialog = builder.show()
    }

    private fun syncPermissionsToWeb() {
        if (this::bridge.isInitialized) {
            bridge.emitPermissionsUpdatedToWeb(StartupPermissionManager.buildStatusJson(this))
        }
    }

    private fun handleStandaloneApiRequest(path: String): WebResourceResponse {
        val (statusCode, reason, jsonBody) = when (path) {
            "/api/health" -> Triple(
                200,
                "OK",
                """{"ok":true,"geminiConfigured":false,"mode":"android-standalone","nativeGeminiBridge":true,"model":"gemini-4-hydrogen"}"""
            )
            "/api/oauth/providers" -> Triple(
                200,
                "OK",
                """{"callbackUrl":"https://appassets.androidplatform.net/auth/callback","providers":[],"accounts":[]}"""
            )
            "/api/voice/voices" -> Triple(
                200,
                "OK",
                """{"voices":[],"catalogCount":0,"dynamicLiveSwitchNote":"Using built-in Android speech synthesis in standalone APK mode."}"""
            )
            else -> Triple(
                503,
                "Service Unavailable",
                """{"error":"No hosted server is connected in standalone Android APK mode. Paste and verify your personal Gemini API key in Settings to use Gemini via the native Android bridge."}"""
            )
        }
        return WebResourceResponse(
            "application/json",
            "UTF-8",
            statusCode,
            reason,
            mapOf("Cache-Control" to "no-store"),
            ByteArrayInputStream(jsonBody.toByteArray(Charsets.UTF_8))
        )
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
        activePermissionDialog?.dismiss()
        activePermissionDialog = null
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        pendingWebPermissionRequest?.deny()
        pendingWebPermissionRequest = null
        if (this::bridge.isInitialized) {
            bridge.destroy()
        }
        if (this::webView.isInitialized) {
            webView.destroy()
        }
        super.onDestroy()
    }

    companion object {
        private const val APP_ASSETS_HOST = "appassets.androidplatform.net"
        private const val REQUEST_WEB_MEDIA_PERMS = 9002
    }
}
