package com.jarvis.os.permissions

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject

/**
 * Centralizes Android runtime permission checks, API-level permission selection,
 * permanent-denial detection, human-readable rationales, and Settings deep-linking
 * for J.A.R.V.I.S. startup and on-demand flows (Android 8 / API 26 through Android 15 / API 35).
 */
object StartupPermissionManager {

    private const val PREFS_NAME = "jarvis_runtime_permissions_prefs"
    private const val KEY_REQUESTED_SET = "requested_permissions_set"

    data class DeniedPartition(
        val rationaleEligible: List<String>,
        val permanentlyDenied: List<String>
    ) {
        val isEmpty: Boolean
            get() = rationaleEligible.isEmpty() && permanentlyDenied.isEmpty()
    }

    /**
     * Returns the exact list of runtime permissions required on the current Android API level.
     */
    fun getRequiredPermissions(sdkInt: Int = Build.VERSION.SDK_INT): List<String> {
        val perms = mutableListOf(
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.CAMERA,
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
            Manifest.permission.READ_CONTACTS
        )

        if (sdkInt >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.READ_MEDIA_IMAGES)
            perms.add(Manifest.permission.READ_MEDIA_VIDEO)
            perms.add(Manifest.permission.READ_MEDIA_AUDIO)
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            perms.add(Manifest.permission.READ_EXTERNAL_STORAGE)
            if (sdkInt <= Build.VERSION_CODES.P) {
                perms.add(Manifest.permission.WRITE_EXTERNAL_STORAGE)
            }
        }

        return perms
    }

    fun isPermissionGranted(context: Context, permission: String): Boolean {
        return ContextCompat.checkSelfPermission(context, permission) ==
            PackageManager.PERMISSION_GRANTED
    }

    /**
     * Checks whether a specific permission is effectively satisfied on the current device
     * (e.g. approximate location satisfies Location if user chose approximate; Android 14+
     * selected photos access satisfies visual media read).
     */
    private fun isEffectivelySatisfied(context: Context, permission: String): Boolean {
        if (isPermissionGranted(context, permission)) return true

        if (permission == Manifest.permission.ACCESS_FINE_LOCATION &&
            isPermissionGranted(context, Manifest.permission.ACCESS_COARSE_LOCATION)
        ) {
            return true
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE &&
            (permission == Manifest.permission.READ_MEDIA_IMAGES ||
                permission == Manifest.permission.READ_MEDIA_VIDEO) &&
            isPermissionGranted(context, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
        ) {
            return true
        }

        return false
    }

    /**
     * Returns all required startup permissions that have not yet been granted.
     */
    fun getMissingPermissions(context: Context): List<String> {
        return getRequiredPermissions().filterNot { isEffectivelySatisfied(context, it) }
    }

    /**
     * Persists which permissions have been requested so we can accurately distinguish
     * first-time prompts from permanently denied ("Don't ask again") states.
     */
    fun recordPermissionsRequested(context: Context, permissions: Collection<String>) {
        if (permissions.isEmpty()) return
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val existing = prefs.getStringSet(KEY_REQUESTED_SET, emptySet())?.toMutableSet()
            ?: mutableSetOf()
        existing.addAll(permissions)
        prefs.edit().putStringSet(KEY_REQUESTED_SET, existing).apply()
    }

    private fun wasPreviouslyRequested(context: Context, permission: String): Boolean {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getStringSet(KEY_REQUESTED_SET, emptySet())?.contains(permission) == true
    }

    /**
     * Splits currently denied permissions into:
     * - [DeniedPartition.rationaleEligible]: user denied once; system will show the dialog again.
     * - [DeniedPartition.permanentlyDenied]: user selected "Don't ask again" or exceeded Android's
     *   prompt limit; must redirect to App Settings to enable.
     */
    fun partitionDeniedPermissions(
        activity: Activity,
        deniedPermissions: List<String>
    ): DeniedPartition {
        val rationaleEligible = mutableListOf<String>()
        val permanentlyDenied = mutableListOf<String>()

        for (perm in deniedPermissions) {
            if (isEffectivelySatisfied(activity, perm)) continue
            val showRationale = ActivityCompat.shouldShowRequestPermissionRationale(activity, perm)
            if (showRationale) {
                rationaleEligible.add(perm)
            } else if (wasPreviouslyRequested(activity, perm)) {
                permanentlyDenied.add(perm)
            } else {
                rationaleEligible.add(perm)
            }
        }

        return DeniedPartition(
            rationaleEligible = rationaleEligible,
            permanentlyDenied = permanentlyDenied
        )
    }

    /**
     * Builds deduplicated, user-friendly rationale bullet lines for the given permission list.
     */
    fun buildCapabilityRationaleLines(permissions: List<String>): List<String> {
        val lines = linkedSetOf<String>()
        for (perm in permissions) {
            when (perm) {
                Manifest.permission.RECORD_AUDIO ->
                    lines.add("• Microphone — Live voice conversations and hands-free \"Hey Jarvis\" detection")
                Manifest.permission.CAMERA ->
                    lines.add("• Camera — Vision OCR, document scanning, and surroundings inspection")
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VIDEO,
                Manifest.permission.READ_MEDIA_AUDIO,
                Manifest.permission.READ_EXTERNAL_STORAGE,
                Manifest.permission.WRITE_EXTERNAL_STORAGE ->
                    lines.add("• Storage & Media — Opening and analyzing your local files, photos, and audio")
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION ->
                    lines.add("• Location — Context-aware briefings, weather, and location-based routines")
                Manifest.permission.READ_CONTACTS ->
                    lines.add("• Contacts — Voice-assisted contact lookup and communication")
                Manifest.permission.POST_NOTIFICATIONS ->
                    lines.add("• Notifications — Persistent status indicator for background \"Hey Jarvis\" listening")
            }
        }
        return lines.toList()
    }

    /**
     * Standard Android intent that opens J.A.R.V.I.S.'s App Info / Permissions screen in Settings.
     */
    fun createAppSettingsIntent(packageName: String): Intent {
        return Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.fromParts("package", packageName, null)
            addCategory(Intent.CATEGORY_DEFAULT)
        }
    }

    /**
     * Returns a structured JSON snapshot of all runtime permission groups for JarvisWebBridge.
     */
    fun buildStatusJson(context: Context): String {
        val mic = isPermissionGranted(context, Manifest.permission.RECORD_AUDIO)
        val camera = isPermissionGranted(context, Manifest.permission.CAMERA)
        val location = isPermissionGranted(context, Manifest.permission.ACCESS_FINE_LOCATION) ||
            isPermissionGranted(context, Manifest.permission.ACCESS_COARSE_LOCATION)
        val contacts = isPermissionGranted(context, Manifest.permission.READ_CONTACTS)
        val storage = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val visualOk = isPermissionGranted(context, Manifest.permission.READ_MEDIA_IMAGES) ||
                isPermissionGranted(context, Manifest.permission.READ_MEDIA_VIDEO) ||
                (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE &&
                    isPermissionGranted(context, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED))
            visualOk || isPermissionGranted(context, Manifest.permission.READ_MEDIA_AUDIO)
        } else {
            isPermissionGranted(context, Manifest.permission.READ_EXTERNAL_STORAGE)
        }
        val notifications = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            isPermissionGranted(context, Manifest.permission.POST_NOTIFICATIONS)
        } else {
            true
        }

        val missing = getMissingPermissions(context)
        return JSONObject().apply {
            put("allGranted", missing.isEmpty())
            put("missingCount", missing.size)
            put("microphone", mic)
            put("camera", camera)
            put("storage", storage)
            put("location", location)
            put("contacts", contacts)
            put("notifications", notifications)
            put("androidSdkInt", Build.VERSION.SDK_INT)
        }.toString()
    }
}
