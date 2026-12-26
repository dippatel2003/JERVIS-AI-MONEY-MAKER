
package com.jarvismoneyai

import android.os.Bundle
import android.widget.*
import androidx.activity.ComponentActivity
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

class MainActivity : ComponentActivity() {

    private val backendUrl =
        "https://jervis-ai-money-maker-1.onrender.com/task"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val layout = LinearLayout(this)
        layout.orientation = LinearLayout.VERTICAL
        layout.setPadding(30, 50, 30, 30)

        val title = TextView(this).apply {
            text = "JARVIS MONEY AI"
            textSize = 28f
        }

        val status = TextView(this).apply {
            text = "Backend: Ready"
            textSize = 16f
        }

        val taskInput = EditText(this).apply {
            hint = "Enter your task..."
        }

        val button = Button(this).apply {
            text = "START AI AGENT"
        }

        val result = TextView(this).apply {
            text = "AI is ready"
            textSize = 17f
        }

        layout.addView(title)
        layout.addView(status)
        layout.addView(taskInput)
        layout.addView(button)
        layout.addView(result)

        setContentView(layout)

        button.setOnClickListener
        { Toast.makeText(this, "BUTTON WORKING", Toast.LENGTH_LONG).show()
        
            val task = taskInput.text.toString().trim()

            if (task.isEmpty()) {
                result.text = "Please enter a task"
                return@setOnClickListener
            }

            button.isEnabled = false
            status.text = "Connecting to Gemini..."
            result.text = "Please wait..."

            thread {
                var connection: HttpURLConnection? = null

                try {
                    connection =
                        URL(backendUrl).openConnection() as HttpURLConnection

                    connection.requestMethod = "POST"
                    connection.connectTimeout = 30000
                    connection.readTimeout = 90000
                    connection.doOutput = true
                    connection.setRequestProperty(
                        "Content-Type", "application/json"
                    )

                    val body = JSONObject()
                    body.put("task", task)

                    connection.outputStream.use {
                        it.write(body.toString().toByteArray(Charsets.UTF_8))
                    }

                    val code = connection.responseCode

                    val stream = if (code in 200..299) {
                        connection.inputStream
                    } else {
                        connection.errorStream
                    }

                    val response = stream?.bufferedReader()?.use {
                        it.readText()
                    } ?: "Empty server response"

                    val json = JSONObject(response)

                    val answer = if (code in 200..299 &&
                        json.optBoolean("success")) {
                        json.optString("response", "No AI response")
                    } else {
                        "Server Error ($code): " +
                            json.optString("error", response)
                    }

                    runOnUiThread {
                        status.text = "Server response: $code"
                        result.text = answer
                        button.isEnabled = true
                    }

                } catch (e: Exception) {
                    runOnUiThread {
                        status.text = "Connection Failed"
                        result.text =
                            "${e.javaClass.simpleName}: ${e.message}"
                        button.isEnabled = true
                    }
                } finally {
                    connection?.disconnect()
                }
            }
        }
    }
}
