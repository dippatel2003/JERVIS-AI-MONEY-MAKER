package com.jarvismoneyai

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.widget.*
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

class MainActivity : Activity() {
    private lateinit var log: TextView
    private lateinit var task: EditText
    private lateinit var endpoint: EditText
    private lateinit var model: EditText
    private lateinit var key: EditText
    private val prefs by lazy { getSharedPreferences("jarvis", MODE_PRIVATE) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        requestNotificationPermission()

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(24, 24, 24, 16)
            setBackgroundColor(0xFF101827.toInt())
        }
        fun field(hint: String, value: String = "", secret: Boolean = false): EditText {
            return EditText(this).apply {
                this.hint = hint
                setText(value)
                setTextColor(0xFFFFFFFF.toInt())
                setHintTextColor(0xFF9AA7BA.toInt())
                if (secret) inputType = 129
                setPadding(12, 8, 12, 8)
            }
        }
        val heading = TextView(this).apply {
            text = "JARVIS MONEY AI"
            textSize = 24f; setTextColor(-1); gravity = Gravity.CENTER
        }
        endpoint = field("AI API URL (OpenAI-compatible)", prefs.getString("endpoint", "https://api.openai.com/v1/chat/completions")!!)
        model = field("Model name", prefs.getString("model", "gpt-4o-mini")!!)
        key = field("API key (saved on this phone)", prefs.getString("key", "")!!, true)
        task = field("Gujarati ma task lakho...")
        val run = Button(this).apply { text = "RUN AI TASK" }
        val background = Button(this).apply { text = "BACKGROUND SERVICE START" }
        val stop = Button(this).apply { text = "STOP BACKGROUND SERVICE" }
        log = TextView(this).apply { text = "Ready. AI API key add karo. Aa starter version chhe."; setTextColor(0xFFE5E7EB.toInt()); textSize = 15f }
        root.addView(heading)
        root.addView(endpoint); root.addView(model); root.addView(key)
        root.addView(task)
        root.addView(run); root.addView(background); root.addView(stop)
        val scroll = ScrollView(this).apply { addView(log); setPadding(0, 16, 0, 0) }
        root.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(root)

        run.setOnClickListener {
            val prompt = task.text.toString().trim()
            if (prompt.isEmpty()) { show("Pehla task lakho."); return@setOnClickListener }
            saveSettings()
            show("AI response mate request mokli rahyo chhu...")
            thread {
                val result = callModel(prompt)
                runOnUiThread { show(result) }
            }
        }
        background.setOnClickListener {
            saveSettings()
            ContextCompat.startForegroundService(this, Intent(this, AgentService::class.java))
            show("Background notification service started. Aa version background ma task execute nathi kartu; service foundation chhe.")
        }
        stop.setOnClickListener {
            stopService(Intent(this, AgentService::class.java))
            show("Background service stopped.")
        }
    }

    private fun saveSettings() {
        prefs.edit().putString("endpoint", endpoint.text.toString().trim())
            .putString("model", model.text.toString().trim())
            .putString("key", key.text.toString().trim()).apply()
    }
    private fun show(s: String) { log.text = s }
    private fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 12)
    }

    private fun callModel(prompt: String): String {
        val apiUrl = prefs.getString("endpoint", "") ?: ""
        val modelName = prefs.getString("model", "") ?: ""
        val apiKey = prefs.getString("key", "") ?: ""
        if (apiUrl.isBlank() || modelName.isBlank() || apiKey.isBlank())
            return "API URL, model ane API key bharvi jaruri chhe. API key chat ma share na karta."
        return try {
            val conn = (URL(apiUrl).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"; connectTimeout = 20000; readTimeout = 60000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("Authorization", "Bearer $apiKey")
            }
            val body = JSONObject().put("model", modelName)
                .put("messages", org.json.JSONArray()
                    .put(JSONObject().put("role", "system").put("content",
                        "You are JARVIS MONEY AI. Reply in Gujarati when possible. Help with lawful digital tasks. Never claim a task was completed unless verified. Ask for user approval before payments, account creation, submissions, or sharing personal data."))
                    .put(JSONObject().put("role", "user").put("content", prompt)))
                .put("temperature", 0.4).toString()
            conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val stream = if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream
            val response = stream.bufferedReader().use { it.readText() }
            if (conn.responseCode !in 200..299) "API error ${conn.responseCode}: $response"
            else JSONObject(response).optJSONArray("choices")?.optJSONObject(0)
                ?.optJSONObject("message")?.optString("content") ?: response
        } catch (e: Exception) { "Connection error: ${e.message}" }
    }
}
