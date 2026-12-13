package com.jarvis.os

import android.Manifest
import android.os.Build
import com.jarvis.os.network.AndroidGeminiClient
import com.jarvis.os.permissions.StartupPermissionManager
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * JVM unit tests executed during CI automated build verification (`:app:testDebugUnitTest`).
 * Validates Android runtime permission selection across API levels and native Gemini key format guards.
 */
class AndroidReleaseVerificationTest {

    @Test
    fun startupPermissionsIncludeModernMediaAndNotificationsOnAndroid13Plus() {
        val perms = StartupPermissionManager.getRequiredPermissions(Build.VERSION_CODES.TIRAMISU)
        assertTrue(perms.contains(Manifest.permission.RECORD_AUDIO))
        assertTrue(perms.contains(Manifest.permission.CAMERA))
        assertTrue(perms.contains(Manifest.permission.ACCESS_FINE_LOCATION))
        assertTrue(perms.contains(Manifest.permission.READ_CONTACTS))
        assertTrue(perms.contains(Manifest.permission.READ_MEDIA_IMAGES))
        assertTrue(perms.contains(Manifest.permission.READ_MEDIA_VIDEO))
        assertTrue(perms.contains(Manifest.permission.READ_MEDIA_AUDIO))
        assertTrue(perms.contains(Manifest.permission.POST_NOTIFICATIONS))
        assertFalse(perms.contains(Manifest.permission.READ_EXTERNAL_STORAGE))
    }

    @Test
    fun startupPermissionsUseLegacyExternalStorageBeforeAndroid13() {
        val perms = StartupPermissionManager.getRequiredPermissions(Build.VERSION_CODES.Q)
        assertTrue(perms.contains(Manifest.permission.RECORD_AUDIO))
        assertTrue(perms.contains(Manifest.permission.CAMERA))
        assertTrue(perms.contains(Manifest.permission.READ_EXTERNAL_STORAGE))
        assertFalse(perms.contains(Manifest.permission.POST_NOTIFICATIONS))
    }

    @Test
    fun geminiClientRejectsEmptyOrMalformedKeysWithoutNetworkCall() {
        val emptyResult = JSONObject(AndroidGeminiClient.verifyApiKey("   "))
        assertFalse(emptyResult.getBoolean("ok"))
        assertFalse(emptyResult.getBoolean("verified"))
        assertEquals("custom", emptyResult.getString("mode"))
        assertFalse(emptyResult.getJSONObject("checks").getJSONObject("format").getBoolean("ok"))

        val urlResult = JSONObject(AndroidGeminiClient.verifyApiKey("https://aistudio.google.com/apikey"))
        assertFalse(urlResult.getBoolean("ok"))
        assertFalse(urlResult.getBoolean("verified"))
        assertTrue(urlResult.getString("error").contains("Invalid API key format"))
    }
}
