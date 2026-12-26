
package com.jarvismoneyai

import android.os.Bundle
import android.view.View
import android.widget.*
import androidx.activity.ComponentActivity
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import kotlin.concurrent.thread

class MainActivity : ComponentActivity() {

    private val backendUrl =
        "https://jervis-ai-money-maker-1.onrender.com/task"

    private lateinit var status: TextView
    private lateinit var taskInput: EditText
    private lateinit var result: TextView
    private lateinit var startButton: Button

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(30, 40, 30, 30)
        }

        val title = TextView(this).apply {
            text = "JARVIS MONEY AI"
            textSize = 28f
        }

        status = TextView(this).apply {
            text = "Gemini AI Ready"
            textSize = 18f
        }

        taskInput = EditText(this).apply {
            hint = "Enter your task..."
            minLines = 2
            gravity = android.view.Gravity.TOP
        }

        startButton = Button(this).apply {
            text = "START AI AGENT"
        }

        val resultTitle = TextView(this).apply {
            text = "AI RESPONSE"
            textSize = 20f
        }

        result = TextView(this).apply {
            text = "Your AI response will appear here."
            textSize = 16f
            setTextIsSelectable(true)
        }

        val scrollView = ScrollView(this)
        scrollView.addView(result)

        layout.addView(title)
        layout.addView(status)
        layout.addView(taskInput)
        layout.addView(startButton)
        layout.addView(resultTitle)
        layout.addView(scrollView)

        setContentView(layout)

        startButton.setOnClickListener {
            val task = taskInput.text.toString().trim()

            if (task.isEmpty()) {
                Toast.makeText(
                    this,
                    "Please enter a task",
                    Toast.LENGTH_SHORT
                ).show()
            } else {
                sendTask(task)
            }
        }
    }

    private fun sendTask(task: String) {

        startButton.isEnabled = false
        status.text = "Gemini AI is working..."
        result.text = "Processing your task..."

        thread {
            var connection: HttpURLConnection? = null

            try {
                connection =
                    URL(backendUrl).openConnection()
                            as HttpURLConnection

                connection.requestMethod = "POST"
                connection.connectTimeout = 30000
                connection.readTimeout = 60000
                connection.doOutput = true

                connection.setRequestProperty(
                    "Content-Type",
                    "application/json; charset=UTF-8"
                )

                val json = JSONObject()
                json.put("task", task)

                connection.outputStream.use {
                    it.write(
                        json.toString().toByteArray(
                            StandardCharsets.UTF_8
                        )
                    )
                }

                val code = connection.responseCode

                val stream =
                    if (code in 200..299) {
                        connection.inputStream
                    } else {
                        connection.errorStream
                    }

                val response = stream?.bufferedReader(
                    StandardCharsets.UTF_8
                )?.use { it.readText() } ?: ""

                val responseJson = JSONObject(response)

                if (code in 200..299 &&
                    responseJson.optBoolean("success")) {

                    val answer = responseJson.optString(
                        "response",
                        "No response received"
                    )

                    runOnUiThread {
                        status.text = "Gemini AI Connected"
                        result.text = answer
                    }

                } else {
                    val error = responseJson.optString(
                        "error",
                        "Server error: HTTP $code"
                    )

                    runOnUiThread {
                        status.text = "Task failed"
                        result.text = error
                    }
                }

            } catch (e: Exception) {

                runOnUiThread {
                    status.text = "Connection Error"
                    result.text =
                        e.message ?: "Unknown error"
                }

            } finally {
                connection?.disconnect()

                runOnUiThread {
                    startButton.isEnabled = true
                }
            }
        }
    }
}
