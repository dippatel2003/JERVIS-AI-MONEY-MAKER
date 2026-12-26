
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

        val title = TextView(this)
        title.text = "JARVIS MONEY AI"
        title.textSize = 28f

        val taskInput = EditText(this)
        taskInput.hint = "Enter your task..."

        val button = Button(this)
        button.text = "START AI AGENT"

        val result = TextView(this)
        result.text = "AI Ready"
        result.textSize = 17f

        layout.addView(title)
        layout.addView(taskInput)
        layout.addView(button)
        layout.addView(result)

        setContentView(layout)

        button.setOnClickListener {
            val task = taskInput.text.toString().trim()

            if (task.isEmpty()) {
                result.text = "Please enter a task"
                return@setOnClickListener
            }

            button.isEnabled = false
            result.text = "JARVIS is thinking..."

            thread {
                try {
                    val connection =
                        URL(backendUrl).openConnection() as HttpURLConnection

                    connection.requestMethod = "POST"
                    connection.connectTimeout = 30000
                    connection.readTimeout = 60000
                    connection.doOutput = true
                    connection.setRequestProperty(
                        "Content-Type", "application/json"
                    )

                    val body = JSONObject()
                    body.put("task", task)

                    connection.outputStream.use {
                        it.write(body.toString().toByteArray(Charsets.UTF_8))
                    }

                    val stream = if (connection.responseCode in 200..299) {
                        connection.inputStream
                    } else {
                        connection.errorStream
                    }

                    val response = stream.bufferedReader().use {
                        it.readText()
                    }

                    val json = JSONObject(response)
                    val answer = if (json.optBoolean("success")) {
                        json.optString("response")
                    } else {
                        "Error: " + json.optString("error")
                    }

                    runOnUiThread {
                        result.text = answer
                        button.isEnabled = true
                    }

                    connection.disconnect()

                } catch (e: Exception) {
                    runOnUiThread {
                        result.text = "Connection Error: ${e.message}"
                        button.isEnabled = true
                    }
                }
            }
        }
    }
}
