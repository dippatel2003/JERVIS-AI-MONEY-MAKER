package com.jarvismoneyai

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.IBinder

class AgentService : Service() {
    override fun onCreate() {
        super.onCreate()
        val channelId = "jarvis_agent"
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(NotificationChannel(
                channelId, "JARVIS background status", NotificationManager.IMPORTANCE_LOW
            ))
        }
        val notification: Notification = if (Build.VERSION.SDK_INT >= 26) {
            Notification.Builder(this, channelId)
                .setContentTitle("JARVIS MONEY AI")
                .setContentText("Background service active; no autonomous jobs are running in this starter build.")
                .setSmallIcon(android.R.drawable.ic_dialog_info).build()
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this).setContentTitle("JARVIS MONEY AI")
                .setContentText("Background service active").setSmallIcon(android.R.drawable.ic_dialog_info).build()
        }
        startForeground(41, notification)
    }
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int) = START_NOT_STICKY
    override fun onBind(intent: Intent?): IBinder? = null
}
