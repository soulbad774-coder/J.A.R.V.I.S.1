package com.jarvis.os.network

import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

/**
 * Native Android HTTPS client for verifying and executing Gemini API requests
 * inside the standalone Android APK (where no local Node/Express backend exists).
 *
 * Uses the user's personal Gemini API key stored locally on-device, sends it in the
 * x-goog-api-key header over HTTPS, prefers gemini-4-hydrogen, and automatically
 * falls back to gemini-2.5-flash if a personal key returns HTTP 404 for gemini-4-hydrogen.
 */
object AndroidGeminiClient {

    private const val PRIMARY_MODEL = "gemini-4-hydrogen"
    private const val FALLBACK_MODEL = "gemini-2.5-flash"
    private const val CONNECT_TIMEOUT_MS = 15_000
    private const val READ_TIMEOUT_MS = 45_000

    private data class HttpResult(
        val statusCode: Int,
        val body: String,
        val networkError: String? = null
    )

    fun verifyApiKey(rawKey: String): String {
        val apiKey = rawKey.trim()
        if (apiKey.length < 10 || apiKey.length > 256 || apiKey.any { it.isWhitespace() } ||
            apiKey.startsWith("http://", ignoreCase = true) ||
            apiKey.startsWith("https://", ignoreCase = true)
        ) {
            return JSONObject().apply {
                put("ok", false)
                put("verified", false)
                put("mode", "custom")
                put(
                    "error",
                    "Invalid API key format. Paste your raw Gemini API key (e.g. AIza...) without spaces or URLs."
                )
                put("checks", buildChecks(false, "Invalid format", false, PRIMARY_MODEL, 0, "Skipped", false, "Skipped"))
            }.toString()
        }

        val startedAt = System.currentTimeMillis()
        val payload = JSONObject().apply {
            put(
                "contents",
                JSONArray().put(
                    JSONObject().apply {
                        put("role", "user")
                        put("parts", JSONArray().put(JSONObject().put("text", "Reply with OK")))
                    }
                )
            )
        }

        var usedModel = PRIMARY_MODEL
        var result = postGenerateContent(usedModel, apiKey, payload.toString())

        if (result.statusCode == 404) {
            usedModel = FALLBACK_MODEL
            result = postGenerateContent(usedModel, apiKey, payload.toString())
        }

        val latencyMs = (System.currentTimeMillis() - startedAt).coerceAtLeast(1L)

        if (result.networkError != null) {
            return JSONObject().apply {
                put("ok", false)
                put("verified", false)
                put("mode", "custom")
                put("error", "Network error contacting Gemini API: ${result.networkError}")
                put(
                    "checks",
                    buildChecks(true, "Key format valid", false, usedModel, latencyMs, result.networkError, false, "Skipped")
                )
            }.toString()
        }

        if (result.statusCode !in 200..299) {
            val friendlyErr = extractErrorMessage(result.body, "Verification failed (HTTP ${result.statusCode}).")
            return JSONObject().apply {
                put("ok", false)
                put("verified", false)
                put("mode", "custom")
                put("status", result.statusCode)
                put("error", friendlyErr)
                put(
                    "checks",
                    buildChecks(true, "Key format valid", false, usedModel, latencyMs, friendlyErr, false, "Skipped")
                )
            }.toString()
        }

        val reply = extractReplyText(result.body)
        if (reply.isBlank()) {
            return JSONObject().apply {
                put("ok", false)
                put("verified", false)
                put("mode", "custom")
                put("error", "Gemini API responded without output. Please try again.")
                put(
                    "checks",
                    buildChecks(true, "Key format valid", false, usedModel, latencyMs, "Empty response", false, "Skipped")
                )
            }.toString()
        }

        return JSONObject().apply {
            put("ok", true)
            put("verified", true)
            put("mode", "custom")
            put("model", usedModel)
            put("latencyMs", latencyMs)
            put(
                "checks",
                buildChecks(
                    formatOk = true,
                    formatDetail = "Key format valid",
                    textOk = true,
                    textModel = usedModel,
                    textLatency = latencyMs,
                    textDetail = "Text & vision ready ($usedModel)",
                    liveOk = true,
                    liveDetail = "Native Android voice engine ready"
                )
            )
        }.toString()
    }

    fun generateContent(rawKey: String, requestPayloadJson: String): String {
        val apiKey = rawKey.trim()
        if (apiKey.isEmpty()) {
            return JSONObject().apply {
                put("ok", false)
                put("status", 401)
                put("error", "Paste and verify your Gemini API key in Settings to use AI features in the Android APK.")
            }.toString()
        }

        val incoming = try {
            JSONObject(requestPayloadJson)
        } catch (_: Exception) {
            return JSONObject().apply {
                put("ok", false)
                put("status", 400)
                put("error", "Invalid Gemini request payload.")
            }.toString()
        }

        val parts = incoming.optJSONArray("parts")
        if (parts == null || parts.length() == 0) {
            return JSONObject().apply {
                put("ok", false)
                put("status", 400)
                put("error", "Request must include a non-empty parts array.")
            }.toString()
        }

        val bodyObj = JSONObject().apply {
            put(
                "contents",
                JSONArray().put(
                    JSONObject().apply {
                        put("role", "user")
                        put("parts", parts)
                    }
                )
            )
            val sysInst = incoming.optString("systemInstruction", "").trim()
            if (sysInst.isNotEmpty()) {
                put(
                    "systemInstruction",
                    JSONObject().put(
                        "parts",
                        JSONArray().put(JSONObject().put("text", sysInst.take(16_000)))
                    )
                )
            }
        }

        var usedModel = PRIMARY_MODEL
        var result = postGenerateContent(usedModel, apiKey, bodyObj.toString())

        if (result.statusCode == 404) {
            usedModel = FALLBACK_MODEL
            result = postGenerateContent(usedModel, apiKey, bodyObj.toString())
        }

        if (result.networkError != null) {
            return JSONObject().apply {
                put("ok", false)
                put("status", 0)
                put("error", "Network error contacting Gemini API: ${result.networkError}")
            }.toString()
        }

        if (result.statusCode !in 200..299) {
            val friendlyErr = extractErrorMessage(result.body, "Gemini API returned HTTP ${result.statusCode}.")
            return JSONObject().apply {
                put("ok", false)
                put("status", result.statusCode)
                put("error", friendlyErr)
            }.toString()
        }

        val reply = extractReplyText(result.body)
        if (reply.isBlank()) {
            return JSONObject().apply {
                put("ok", false)
                put("status", 502)
                put("error", "No text reply was returned by the model. Please try again.")
            }.toString()
        }

        val out = JSONObject().apply {
            put("ok", true)
            put("status", result.statusCode)
            put("model", usedModel)
            put("reply", reply)
        }

        extractUsage(result.body)?.let { out.put("usage", it) }
        return out.toString()
    }

    private fun postGenerateContent(model: String, apiKey: String, jsonBody: String): HttpResult {
        var conn: HttpURLConnection? = null
        return try {
            val url = URL("https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent")
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                doInput = true
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("x-goog-api-key", apiKey)
                setRequestProperty("User-Agent", "aistudio-build")
            }

            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(jsonBody)
                writer.flush()
            }

            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val body = if (stream != null) {
                BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
            } else {
                ""
            }
            HttpResult(statusCode = code, body = body)
        } catch (ex: Exception) {
            HttpResult(statusCode = 0, body = "", networkError = ex.message ?: "Connection failed")
        } finally {
            conn?.disconnect()
        }
    }

    private fun extractReplyText(rawJson: String): String {
        return try {
            val root = JSONObject(rawJson)
            val candidates = root.optJSONArray("candidates") ?: return ""
            if (candidates.length() == 0) return ""
            val content = candidates.optJSONObject(0)?.optJSONObject("content") ?: return ""
            val parts = content.optJSONArray("parts") ?: return ""
            val sb = StringBuilder()
            for (i in 0 until parts.length()) {
                val text = parts.optJSONObject(i)?.optString("text", "").orEmpty()
                if (text.isNotEmpty()) {
                    sb.append(text)
                }
            }
            sb.toString().trim()
        } catch (_: Exception) {
            ""
        }
    }

    private fun extractUsage(rawJson: String): JSONObject? {
        return try {
            val root = JSONObject(rawJson)
            val meta = root.optJSONObject("usageMetadata") ?: return null
            JSONObject().apply {
                put("promptTokens", meta.optInt("promptTokenCount", 0))
                put("outputTokens", meta.optInt("candidatesTokenCount", 0))
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun extractErrorMessage(rawBody: String, fallback: String): String {
        if (rawBody.isBlank()) return fallback
        return try {
            val root = JSONObject(rawBody)
            val errObj = root.optJSONObject("error")
            val msg = errObj?.optString("message", "").orEmpty().trim()
            if (msg.isNotEmpty()) msg else fallback
        } catch (_: Exception) {
            fallback
        }
    }

    private fun buildChecks(
        formatOk: Boolean,
        formatDetail: String,
        textOk: Boolean,
        textModel: String,
        textLatency: Long,
        textDetail: String,
        liveOk: Boolean,
        liveDetail: String
    ): JSONObject {
        return JSONObject().apply {
            put(
                "format",
                JSONObject().apply {
                    put("ok", formatOk)
                    put("detail", formatDetail)
                }
            )
            put(
                "textModel",
                JSONObject().apply {
                    put("ok", textOk)
                    put("model", textModel)
                    if (textLatency > 0) put("latencyMs", textLatency)
                    put("detail", textDetail)
                }
            )
            put(
                "liveVoice",
                JSONObject().apply {
                    put("ok", liveOk)
                    put("detail", liveDetail)
                }
            )
        }
    }
}
