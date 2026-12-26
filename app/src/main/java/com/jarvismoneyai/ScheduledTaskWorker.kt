package com.jarvismoneyai

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

class ScheduledTaskWorker(
    appContext: Context,
    params: WorkerParameters
) : Worker(appContext, params) {

    override fun doWork(): Result {
        val task = inputData.getString("task")?.trim().orEmpty()
        if (task.isBlank()) return Result.failure()

        var connection: HttpURLConnection? = null
        return try {
            connection = (URL("https://jervis-ai-money-maker-1.onrender.com/agent/run")
                .openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 20000
                readTimeout = 120000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
            }
            val scheduledPrompt = "This is a background scheduled run. Do not request or propose phone UI actions. Perform only safe server-side analysis using available tools, then report the result.\\n\\nTASK:\\n$task"\n            val payload = JSONObject().put("task", scheduledPrompt).toString()
            connection.outputStream.use { it.write(payload.toByteArray(Charsets.UTF_8)) }
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            val raw = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (code == 429 || code >= 500) return Result.retry()
            if (code !in 200..299) return Result.failure()

            val json = JSONObject(raw)
            if (!json.optBoolean("success")) return Result.retry()
            val answer = json.optString("response", "JARVIS completed a scheduled check.")
            val pending = json.optBoolean("pendingUserConfirmation")
            val display = if (pending) {
                "$answer\n\nPhone actions are waiting for your approval in the JARVIS app."
            } else answer
            postNotification(display)
            Result.success()
        } catch (_: IOException) {
            Result.retry()
        } catch (_: Exception) {
            Result.failure()
        } finally {
            connection?.disconnect()
        }
    }

    private fun postNotification(message: String) {
        val manager = applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "JARVIS scheduled tasks", NotificationManager.IMPORTANCE_DEFAULT)
            )
        }
        val notification = NotificationCompat.Builder(applicationContext, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("JARVIS scheduled task")
            .setContentText(message.take(180))
            .setStyle(NotificationCompat.BigTextStyle().bigText(message.take(3500)))
            .setAutoCancel(true)
            .build()
        try {
            NotificationManagerCompat.from(applicationContext).notify(
                (System.currentTimeMillis() % Int.MAX_VALUE).toInt(), notification
            )
        } catch (_: SecurityException) {
            // The AI task still completes if notification permission is denied.
        }
    }

    companion object {
        private const val CHANNEL_ID = "jarvis_scheduled_tasks"
    }
}
