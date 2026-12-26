package com.jarvismoneyai

import android.app.Activity
import android.os.Bundle
import android.graphics.Color
import android.view.Gravity
import android.widget.*

class MainActivity : Activity() {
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

        val task = EditText(this)
        task.hint = "તમારું Task અહીં લખો"
        task.setTextColor(Color.WHITE)
        task.setHintTextColor(Color.GRAY)
        layout.addView(task)

        val button = Button(this)
        button.text = "Start Task"
        layout.addView(button)

        val result = TextView(this)
        result.text = "તમારા Taskની રાહ જોઈ રહ્યો છું."
        result.setTextColor(Color.WHITE)
        result.textSize = 16f
        layout.addView(result)

        button.setOnClickListener {
            val value = task.text.toString().trim()
            result.text = if (value.isEmpty()) {
                "પહેલાં Task લખો."
            } else {
                "Task પ્રાપ્ત થયું: $value\nAI connection આગળ ઉમેરવાનું બાકી છે."
            }
        }

        setContentView(layout)
    }
}
