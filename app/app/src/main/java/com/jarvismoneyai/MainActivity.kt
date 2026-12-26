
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

    private lateinit var status: TextView
    private lateinit var taskInput: EditText
    private lateinit var result: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val layout = LinearLayout(this)
        layout.orientation = LinearLayout.VERTICAL
        layout.setPadding(30, 40, 30, 30)

        val title = TextView(this)
        title.text = "JARVIS MONEY AI"
        title.textSize = 28f

        status = TextView(this)
        status.text = "AI is ready"
        status.textSize = 18f

        taskInput = EditText(this)
        taskInput.hint = "Enter your task..."

        val startButton = Button(this)
        startButton.text = "START AI AGENT"

        result = TextView(this)
        result.textSize = 16f

        layout.addView(title)
        layout.addView(status)
        layout.addView(taskInput)
        layout.addView(startButton)
        layout.addView(result)

        setContentView(layout)

        startButton.setOnClickListener {
            val task = taskInput.text.toString().trim()

            if (task.isEmpty()) {
                Toast.makeText(
                    this,
                    "Enter a task first",
                    Toast.LENGTH_SHORT
                ).show()
            } else {
                sendTask(task)
            }
        }
    }

    private fun sendTask(task: String) {
        status.text = "Please wait..."

        thread {
            try {
                val url = URL(backendUrl)
                val connection =
                    url.openConnection() as HttpURLConnection

                connection.requestMethod = "POST"
                connection.connectTimeout = 30000
                connection.readTimeout = 30000
                connection.doOutput = true
                connection.setRequestProperty(
                    "Content-Type",
                    "application/json"
                )

                val json = JSONObject()
                json.put("task", task)

                connection.outputStream.use {
                    it.write(json.toString().toByteArray())
                }

                val responseCode = connection.responseCode

                val stream =
                    if (responseCode in 200..299)
                        connection.inputStream
                    else
                        connection.errorStream

                val response = stream.bufferedReader().use {
                    it.readText()
                }

                runOnUiThread {
                    status.text = "Response received"
                    result.text = response
                }

                connection.disconnect()

            } catch (e: Exception) {
                runOnUiThread {
                    status.text = "Connection error"
                    result.text = e.message ?: "Unknown error"
                }
            }
        }
    }
}
