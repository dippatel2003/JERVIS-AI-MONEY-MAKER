package com.jarvismoneyai

import android.app.Activity
import android.os.Bundle
import android.graphics.Color
import android.view.Gravity
import android.widget.*
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

class MainActivity : Activity() {
    private lateinit var log: TextView
    private lateinit var taskInput: EditText

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val layout = LinearLayout(this)
        layout.orientation = LinearLayout.VERTICAL
        layout.setPadding(24, 40, 24, 24)
        layout.setBackgroundColor(Color.rgb(15, 23, 42))

        val title = TextView(this)
        title.text = "JARVIS MONEY AI"
        title.textSize = 26f
        title.setTextColor(Color.WHITE)
        title.gravity = Gravity.CENTER
        layout.addView(title)

        val subtitle = TextView(this)
        subtitle.text = "તમારો AI Digital Assistant"
        subtitle.textSize = 16f
        subtitle.setTextColor(Color.LTGRAY)
        subtitle.gravity = Gravity.CENTER
        layout.addView(subtitle)

        taskInput = EditText(this)
        taskInput.hint = "તમારું Task અહીં લખો"
        taskInput.setTextColor(Color.WHITE)
        taskInput.setHintTextColor(Color.GRAY)
        layout.addView(taskInput)

        val button = Button(this)
        button.text = "Start Task"
        layout.addView(button)

        val scroll = ScrollView(this)
        log = TextView(this)
        log.text = "Ready. Task લખો અને Start Task દબાવો."
        log.setTextColor(Color.WHITE)
        log.textSize = 16f
        scroll.addView(log)
        scroll.setPadding(0, 16, 0, 0)
        layout.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))

        button.setOnClickListener {
            val prompt = taskInput.text.toString().trim()
            if (prompt.isEmpty()) {
                log.text = "પહેલાં Task લખો."
                return@setOnClickListener
            }
            log.text = "AI response mate request mokli rahyo chhu..."
            thread {
                val result = callBackend(prompt)
                runOnUiThread { log.text = result }
            }
        }
        setContentView(layout)
    }

    private fun callBackend(prompt: String): String {
        return try {
            val url = URL("https://jervis-ai-money-maker-1.onrender.com/task")
            val conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 30000
                readTimeout = 120000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
            val body = JSONObject().put("task", prompt).toString()
            conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val stream = if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream
            val response = stream?.bufferedReader()?.use { it.readText() } ?: ""
            if (conn.responseCode in 200..299) {
                val json = JSONObject(response)
                if (json.optBoolean("success")) {
                    json.optString("response", "No response received")
                } else {
                    "Error: ${json.optString("error", "Unknown error")}"
                }
            } else {
                "HTTP ${conn.responseCode}: $response"
            }
        } catch (e: Exception) {
            "Connection error: ${e.message}"
        }
    }
}
