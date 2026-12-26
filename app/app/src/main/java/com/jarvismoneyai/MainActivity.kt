package com.jarvismoneyai

import android.os.Bundle
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Button

class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val layout = LinearLayout(this)
        layout.orientation = LinearLayout.VERTICAL
        layout.setPadding(30, 50, 30, 30)

        val title = TextView(this)
        title.text = "JARVIS MONEY AI"
        title.textSize = 28f

        val status = TextView(this)
        status.text = "Your AI Agent is ready"
        status.textSize = 18f

        val button = Button(this)
        button.text = "START AI AGENT"

        button.setOnClickListener {
            status.text = "JARVIS AI Started"
        }

        layout.addView(title)
        layout.addView(status)
        layout.addView(button)

        setContentView(layout)
    }
}
