package com.nexora

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.view.Gravity
import android.view.View
import android.widget.*
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.Locale
import java.util.concurrent.TimeUnit
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.workDataOf
import kotlin.concurrent.thread

class MainActivity : Activity(), TextToSpeech.OnInitListener {
    private lateinit var transcript: TextView
    private lateinit var taskInput: EditText
    private lateinit var sendButton: Button
    private lateinit var voiceButton: Button
    private lateinit var planButton: Button
    private var pendingPhoneActions = JSONArray()
    @Volatile private var stopAutomationRequested = false
    private lateinit var tts: TextToSpeech
    private var speechRecognizer: SpeechRecognizer? = null
    private val history = JSONArray()
    private var selectedSpeechLocale: String = ""
    private val prefs by lazy { getSharedPreferences("nexora", MODE_PRIVATE) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        tts = TextToSpeech(this, this)
        buildScreen()
        restoreHistory()
    }

    private fun buildScreen() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(22, 28, 22, 18)
            setBackgroundColor(Color.rgb(10, 17, 32))
        }
        val title = TextView(this).apply {
            text = "NEXORA"
            textSize = 25f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
        }
        root.addView(title)
        root.addView(TextView(this).apply {
            text = "તમારો બહુભાષી AI ડિજિટલ સહાયક • Multilingual AI"
            textSize = 15f
            setTextColor(Color.LTGRAY)
            gravity = Gravity.CENTER
            setPadding(0, 6, 0, 10)
        })

        val languageLocales = Locale.getAvailableLocales()
            .filter { it.language.isNotBlank() }
            .distinctBy { it.toLanguageTag() }
            .sortedBy { it.getDisplayName(it) }
        val languageTags = listOf("") + languageLocales.map { it.toLanguageTag() }
        val languageNames = listOf("Auto / Device default") +
            languageLocales.map { locale -> "${locale.getDisplayName(locale)} (${locale.toLanguageTag()})" }
        val languagePicker = Spinner(this).apply {
            adapter = ArrayAdapter(this@MainActivity, android.R.layout.simple_spinner_dropdown_item, languageNames)
            setSelection(0)
            onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) {
                    selectedSpeechLocale = languageTags.getOrElse(position) { "" }
                }
                override fun onNothingSelected(parent: AdapterView<*>?) {}
            }
        }
        root.addView(languagePicker)

        taskInput = EditText(this).apply {
            hint = "કામ લખો અથવા માઇકથી બોલો..."
            setHintTextColor(Color.GRAY)
            setTextColor(Color.WHITE)
            textSize = 16f
            minLines = 2
            gravity = Gravity.TOP
            setPadding(14, 12, 14, 12)
            setBackgroundColor(Color.rgb(30, 41, 59))
        }
        root.addView(taskInput)

        val actions = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }
        voiceButton = Button(this).apply {
            text = "🎙 બોલો"
            setOnClickListener { startVoiceInput() }
        }
        sendButton = Button(this).apply {
            text = "ટાસ્ક ચલાવો"
            setOnClickListener { submitTask() }
        }
        planButton = Button(this).apply {
            text = "યોજના બનાવો"
            setOnClickListener { submitTask(planOnly = true) }
        }
        actions.addView(voiceButton, LinearLayout.LayoutParams(0, -2, 1f))
        actions.addView(sendButton, LinearLayout.LayoutParams(0, -2, 1f))
        root.addView(actions)
        root.addView(planButton)
        root.addView(Button(this).apply {
            text = "🔎 AI-permitted online earning શોધો"
            setOnClickListener {
                taskInput.setText(
                    "Find legitimate online digital task and website-based earning opportunities available to a contributor in India. Prioritize tasks whose exact current task-specific written terms explicitly permit AI assistance, bots, scripts, or browser automation. Reject human-only work, personal performance requirements, voice/photo/video/identity submissions, CAPTCHA, fake reviews/ratings/likes, multiple accounts, referral spam, deposits, paid subscriptions, and eligibility/security bypasses. Do not create accounts, accept tasks, submit work, contact anyone, spend money, or access bank/UPI. Use current public sources only; distinguish verified evidence from unknowns; never invent rates, payout methods, India eligibility, or AI permission. Start by opening a web search for these terms if browser navigation is available, then request screen reading only through the normal user-approval flow."
                )
                submitTask()
            }
        })
        val scheduleActions = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
        }
        scheduleActions.addView(Button(this).apply {
            text = "⏰ Schedule task"
            setOnClickListener { showScheduleDialog() }
        }, LinearLayout.LayoutParams(0, -2, 1f))
        scheduleActions.addView(Button(this).apply {
            text = "⏹ Cancel scheduled tasks"
            setOnClickListener { cancelScheduledTasks() }
        }, LinearLayout.LayoutParams(0, -2, 1f))
        root.addView(scheduleActions)

        val utilityActions = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }
        utilityActions.addView(Button(this).apply {
            text = "નવી ચેટ"
            setOnClickListener { clearConversation() }
        }, LinearLayout.LayoutParams(0, -2, 1f))
        utilityActions.addView(Button(this).apply {
            text = "સર્વર ચેક"
            setOnClickListener { checkServer() }
        }, LinearLayout.LayoutParams(0, -2, 1f))
        utilityActions.addView(Button(this).apply {
            text = "⏹ Stop phone automation"
            setOnClickListener {
                stopAutomationRequested = true
                pendingPhoneActions = JSONArray()
                showMessage("Phone automation રોકવાની વિનંતી મોકલી. હાલનું Android પગલું પૂરું થયા પછી આગળનાં પગલાં અટકશે.")
            }
        }, LinearLayout.LayoutParams(0, -2, 1f))
        root.addView(utilityActions)

        root.addView(Button(this).apply {
            text = "📱 Phone Automation ચાલુ કરો"
            setOnClickListener {
                startActivity(Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS))
            }
        })

        val webButton = Button(this).apply {
            text = "વેબ પર શોધો"
            setOnClickListener {
                val q = taskInput.text.toString().trim()
                if (q.isNotEmpty()) {
                    val encoded = URLEncoder.encode(q, "UTF-8")
                    runOnUiThread { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/search?q=$encoded"))) }
                } else {
                    showMessage("પહેલાં શોધવાનો વિષય લખો.")
                }
            }
        }
        root.addView(webButton)

        root.addView(TextView(this).apply {
            text = "NEXORA જવાબ"
            textSize = 17f
            setTextColor(Color.rgb(125, 211, 252))
            setPadding(0, 12, 0, 6)
        })
        val scroll = ScrollView(this)
        transcript = TextView(this).apply {
            text = "તૈયાર છું. તમારું કામ લખો અથવા બોલો."
            textSize = 16f
            setTextColor(Color.WHITE)
            setPadding(12, 12, 12, 18)
        }
        scroll.addView(transcript)
        root.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))

        val footer = TextView(this).apply {
            text = "નોંધ: વેબસાઇટ પર અંતિમ સબમિટ, ચુકવણી કે ટ્રેડ માટે તમારી મંજૂરી જરૂરી છે."
            textSize = 11f
            setTextColor(Color.LTGRAY)
        }
        root.addView(footer)
        setContentView(root)
    }

    private fun showScheduleDialog() {
        val promptInput = EditText(this).apply {
            hint = "What should NEXORA monitor or analyze automatically?"
            minLines = 2
            setTextColor(Color.BLACK)
        }
        val intervalInput = EditText(this).apply {
            hint = "Repeat every 15+ minutes"
            inputType = android.text.InputType.TYPE_CLASS_NUMBER
            setText("60")
            setTextColor(Color.BLACK)
        }
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(40, 12, 40, 4)
            addView(promptInput)
            addView(intervalInput)
        }
        AlertDialog.Builder(this)
            .setTitle("Schedule recurring AI task")
            .setMessage("NEXORA will run safe server-side monitoring or analysis in the background when network is available. Minimum interval: 15 minutes. Background runs do not open apps, read your screen, or control your phone. Phone actions can only run from the active app after your approval.")
            .setView(layout)
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Schedule") { _, _ ->
                val prompt = promptInput.text.toString().trim()
                val interval = intervalInput.text.toString().toLongOrNull() ?: 60L
                if (prompt.isBlank()) {
                    showMessage("Scheduled task માટે કામ લખો.")
                } else if (interval < 15L || interval > 10080L) {
                    showMessage("Interval 15 મિનિટથી 7 દિવસ વચ્ચે રાખો.")
                } else {
                    val name = "nexora_periodic_" + java.util.UUID.randomUUID().toString()
                    val constraints = Constraints.Builder()
                        .setRequiredNetworkType(NetworkType.CONNECTED)
                        .build()
                    val request = PeriodicWorkRequestBuilder<ScheduledTaskWorker>(
                        interval, TimeUnit.MINUTES
                    )
                        .setInputData(workDataOf("task" to prompt))
                        .setConstraints(constraints)
                        .addTag("nexora_recurring")
                        .build()
                    WorkManager.getInstance(this).enqueueUniquePeriodicWork(
                        name, ExistingPeriodicWorkPolicy.KEEP, request
                    )
                    if (android.os.Build.VERSION.SDK_INT >= 33 &&
                        checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 42)
                    }
                    showMessage("Scheduled task save થઈ ગયું. દર $interval મિનિટે network ઉપલબ્ધ હોય ત્યારે NEXORA ચલાવશે. પરિણામ notification માં આવશે.")
                }
            }
            .show()
    }

    private fun cancelScheduledTasks() {
        AlertDialog.Builder(this)
            .setTitle("Cancel scheduled tasks?")
            .setMessage("આ એપના બધા recurring AI tasks બંધ થઈ જશે. ચાલુ chat અથવા phone actions પર અસર નહીં થાય.")
            .setNegativeButton("Keep", null)
            .setPositiveButton("Cancel all") { _, _ ->
                WorkManager.getInstance(this).cancelAllWorkByTag("nexora_recurring")
                showMessage("બધા scheduled AI tasks cancel કરવાની વિનંતી મોકલી.")
            }
            .show()
    }

    private fun submitTask(planOnly: Boolean = false) {
        val prompt = taskInput.text.toString().trim()
        if (prompt.isEmpty()) {
            showMessage("પહેલાં ટાસ્ક લખો અથવા બોલો.")
            return
        }
        sendButton.isEnabled = false
        voiceButton.isEnabled = false
        planButton.isEnabled = false
        Toast.makeText(this, "NEXORA વિચારી રહ્યું છે...", Toast.LENGTH_SHORT).show()
        thread {
            val answer = callBackend(prompt, if (planOnly) "/agent/plan" else "/agent/run")
            runOnUiThread {
                sendButton.isEnabled = true
                voiceButton.isEnabled = true
                planButton.isEnabled = true
                appendExchange(prompt, answer)
                showPendingPhoneActions()
                if (answer.isNotBlank()) speak(answer)
                taskInput.text.clear()
            }
        }
    }

    private fun callBackend(prompt: String, endpoint: String = "/task"): String {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL("https://jervis-ai-money-maker-1.onrender.com$endpoint").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 30000
                readTimeout = 120000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
            }
            val body = JSONObject()
                .put("task", prompt)
                .put("history", history)
                .toString()
            conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val raw = stream?.bufferedReader()?.use { it.readText() } ?: ""
            val json = JSONObject(raw)
            if (code in 200..299 && json.optBoolean("success")) {
                pendingPhoneActions = json.optJSONArray("pendingActions") ?: JSONArray()
            } else {
                pendingPhoneActions = JSONArray()
            }
            if (code !in 200..299 || !json.optBoolean("success")) {
                "ભૂલ: " + json.optString("error", "HTTP $code")
            } else {
                val answer = if (endpoint == "/agent/run") {
                    val plan = json.optString("plan", "")
                    val result = json.optString("response", "જવાબ મળ્યો નથી.")
                    val used = json.optJSONArray("toolsUsed")
                    val toolNames = mutableListOf<String>()
                    if (used != null) {
                        for (i in 0 until used.length()) {
                            val item = used.optJSONObject(i) ?: continue
                            val name = item.optString("tool")
                            val status = item.optString("status")
                            if (name.isNotBlank()) toolNames.add("$name ($status)")
                        }
                    }
                    buildString {
                        if (plan.isNotBlank()) append("યોજના / PLAN:\n").append(plan).append("\n\n")
                        append("પૂર્ણ પરિણામ / RESULT:\n").append(result)
                        if (toolNames.isNotEmpty()) {
                            append("\n\nવપરાયેલા tools: ").append(toolNames.joinToString(", "))
                        }
                    }
                } else {
                    json.optString("response", "જવાબ મળ્યો નથી.")
                }
                synchronized(history) {
                    history.put(JSONObject().put("role", "user").put("text", prompt))
                    history.put(JSONObject().put("role", "model").put("text", answer))
                    while (history.length() > 12) history.remove(0)
                    prefs.edit().putString("history", history.toString()).apply()
                }
                answer
            }
        } catch (e: Exception) {
            "કનેક્શન સમસ્યા: ${e.message ?: "કૃપા કરીને ફરી પ્રયાસ કરો."}"
        } finally {
            conn?.disconnect()
        }
    }

    // Routine in-scope phone actions run without repeated prompts. Only actions
    // whose visible/action text indicates payment, receipt of money, or data
    // deletion are held for an explicit user decision.
    private fun requiresExplicitApproval(item: JSONObject): Boolean {
        val details = listOf(
            item.optString("action"),
            item.optString("target"),
            item.optString("text"),
            item.optString("subject"),
            item.optString("taskContext")
        ).joinToString(" ")
        val sensitivePattern = Regex(
            "(?i)(\\b(pay|payment|pay now|checkout|purchase|buy now|upi|bank transfer|money transfer|send money|transfer money|receive money|receive payment|accept money|accept payment|accept transfer|collect payment|collect money|get paid|delete|remove data|erase|wipe|clear data|clear chat|clear conversation|clear history|remove file|delete file|delete account|factory reset|format device|permanently remove|withdraw money|cash out)\\b" +
            "|પૈસા મોકલો|પૈસા ચૂકવો|પૈસા સ્વીકારો|પૈસા મેળવો|ચુકવણી|પેમેન્ટ|ડિલીટ|કાઢી નાખો|મિટાવો|હટાવો" +
            "|भुगतान|पैसे भेजो|पैसे स्वीकार|पैसे प्राप्त|डिलीट|हटाएं|मिटाएं" +
            // Common payment, money-receipt, and deletion terms in additional languages.
            "|pago|pagar|recibir dinero|aceptar pago|eliminar|borrar|suprimir" +
            "|paiement|payer|recevoir de l'argent|accepter le paiement|supprimer|effacer" +
            "|pagamento|pagar|receber dinheiro|aceitar pagamento|excluir|apagar" +
            "|zahlung|bezahlen|geld senden|geld empfangen|geld annehmen|löschen|entfernen" +
            "|دفع|ادفع|تحويل الأموال|إرسال المال|استلام المال|قبول الدفع|حذف|مسح" +
            "|оплатить|оплата|перевести деньги|получить деньги|принять платеж|удалить|стереть" +
            "|付款|支付|转账|收款|接受付款|删除|清除" +
            "|支払う|支払い|送金|受け取る|入金|削除|消去" +
            "|결제|지불|송금|돈 보내기|돈 받기|삭제|지우기" +
            "|จ่ายเงิน|ชำระเงิน|โอนเงิน|รับเงิน|ลบ|ลบข้อมูล" +
            "|bayar|pembayaran|transfer uang|kirim uang|terima uang|hapus|menghapus" +
            "|ödeme|öde|para gönder|para transferi|para al|sil|silmek" +
            "|thanh toán|chuyển tiền|gửi tiền|nhận tiền|xóa|xóa dữ liệu" +
            "|টাকা পাঠান|টাকা গ্রহণ|টাকা নিন|পেমেন্ট|পরিশোধ|মুছে ফেলুন|মুছুন" +
            "|પૈસા ટ્રાન્સફર|રકમ મોકલો|રકમ સ્વીકારો|રકમ મેળવો|ડેટા ડિલીટ|ફાઇલ ડિલીટ" +
            "|पैसे ट्रांसफर|रकम भेजें|रकम स्वीकार|रकम प्राप्त|डेटा हटाएं|फ़ाइल हटाएं)"
        )
        return sensitivePattern.containsMatchIn(details)
    }

    private fun showPendingPhoneActions() {
        if (pendingPhoneActions.length() == 0) return
        val actions = (0 until pendingPhoneActions.length()).mapNotNull {
            pendingPhoneActions.optJSONObject(it)
        }
        if (actions.isEmpty()) return

        val routineActions = actions.filterNot { requiresExplicitApproval(it) }
        val sensitiveActions = actions.filter { requiresExplicitApproval(it) }
        pendingPhoneActions = JSONArray()

        // Complete ordinary steps autonomously first. Sensitive steps, if any,
        // remain paused and are presented separately after the routine batch.
        if (routineActions.isNotEmpty()) {
            executePhoneActionBatch(JSONArray(routineActions), JSONArray(sensitiveActions))
            return
        }

        pendingPhoneActions = JSONArray(sensitiveActions)
        showSensitivePhoneApprovalDialog()
    }

    private fun showSensitivePhoneApprovalDialog() {
        if (pendingPhoneActions.length() == 0) return
        val actions = (0 until pendingPhoneActions.length()).mapNotNull {
            pendingPhoneActions.optJSONObject(it)
        }
        if (actions.isEmpty()) return
        val summary = actions.mapIndexed { index, item ->
            val action = item.optString("action")
            val target = item.optString("target")
            val value = item.optString("text")
            when (action) {
                "open_app" -> "${index + 1}. Open app: $target"
                "tap_text" -> "${index + 1}. Tap visible text: $target"
                "type_text" -> "${index + 1}. Type text: $value"
                "press_back" -> "${index + 1}. Press Back"
                "scroll_forward" -> "${index + 1}. Scroll down"
                "scroll_backward" -> "${index + 1}. Scroll up"
                "open_url" -> "${index + 1}. Open URL: $target"
                "search_web" -> "${index + 1}. Search web: $target"
                "compose_email" -> "${index + 1}. Prepare email to: $target"
                "prepare_whatsapp" -> "${index + 1}. Prepare WhatsApp message"
                "prepare_sms" -> "${index + 1}. Prepare SMS to: $target"
                "read_screen" -> "${index + 1}. Read visible screen and send text to NEXORA for analysis"
                else -> "${index + 1}. Unsupported action"
            }
        }.joinToString("\n")
        AlertDialog.Builder(this)
            .setTitle("NEXORA: approval required")
            .setMessage("આ કામ પૈસા ચૂકવવા/સ્વીકારવા અથવા ડેટા ડિલીટ કરવા સંબંધિત હોઈ શકે છે. તમારી સ્પષ્ટ મંજૂરી વગર execute નહીં થાય:\n\n$summary")
            .setNegativeButton("Reject") { _, _ -> pendingPhoneActions = JSONArray() }
            .setPositiveButton("Approve & Run") { _, _ ->
                stopAutomationRequested = false
                val approved = pendingPhoneActions
                pendingPhoneActions = JSONArray()
                executePhoneActionBatch(approved)
            }
            .show()
    }

    private fun executePhoneActionBatch(actions: JSONArray, nextPending: JSONArray = JSONArray()) {
        stopAutomationRequested = false
        thread {
            val results = mutableListOf<String>()
            for (i in 0 until actions.length()) {
                if (stopAutomationRequested) {
                    results.add("Stopped by user before the next action.")
                    break
                }
                val item = actions.optJSONObject(i) ?: continue
                results.add(runApprovedPhoneAction(item))
                if (stopAutomationRequested) break
                Thread.sleep(1000)
            }
            val executionReport = results.joinToString("\n")
            val continuation = if (stopAutomationRequested) {
                "Phone automation was stopped by the user. No further actions will be proposed in this run."
            } else if (nextPending.length() > 0) {
                "Routine phone steps are complete. A sensitive action is paused and needs your explicit approval."
            } else {
                callBackend(
                    "Continue the user's original task using ONLY these actual Android execution results. " +
                        "Do not repeat successful steps. If any step failed, explain why and choose a safe recovery or ask the user. " +
                        "If more phone interaction is required, create the next small batch of request_phone_action proposals. " +
                        "Do not claim a proposed action has run. Stop when the task is complete or user input is required. " +
                        "Do not send messages, submit forms, make purchases, pay, delete data, or trade automatically. " +
                        "Payment, receipt/acceptance of money, and data deletion always require explicit user approval.\n\n" +
                        "ANDROID EXECUTION RESULTS:\n" + executionReport,
                    "/agent/run"
                )
            }
            runOnUiThread {
                transcript.append("\n\nPhone automation results:\n" + executionReport)
                if (continuation.isNotBlank()) {
                    transcript.append("\n\nNEXORA next-step reasoning:\n" + continuation)
                    speak(continuation)
                }
                if (nextPending.length() > 0) pendingPhoneActions = nextPending
                showPendingPhoneActions()
            }
        }
    }

    private fun runApprovedPhoneAction(item: JSONObject): String {
        val action = item.optString("action")
        val target = item.optString("target")
        val value = item.optString("text")
        val subject = item.optString("subject")
        return try {
            when (action) {
                "open_app" -> {
                    val packages = mapOf(
                        "chrome" to listOf("com.android.chrome"),
                        "youtube" to listOf("com.google.android.youtube"),
                        "gmail" to listOf("com.google.android.gm"),
                        "whatsapp" to listOf("com.whatsapp"),
                        "settings" to listOf("com.android.settings"),
                        "maps" to listOf("com.google.android.apps.maps"),
                        "phone" to listOf("com.samsung.android.dialer", "com.google.android.dialer"),
                        "camera" to listOf("com.sec.android.app.camera", "com.android.camera2")
                    )
                    val candidates = packages[target.lowercase()] ?: return "Blocked unknown app: $target"
                    val launch = candidates.firstNotNullOfOrNull { packageManager.getLaunchIntentForPackage(it) }
                        ?: return "App not found: $target"
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    runOnUiThread { startActivity(launch) }
                    "Opened $target"
                }
                "tap_text" -> {
                    val service = NexoraAccessibilityService.instance
                        ?: return "Accessibility service is not enabled."
                    if (service.tapExactText(target)) "Tapped: $target" else "Could not find visible text: $target"
                }
                "type_text" -> {
                    val service = NexoraAccessibilityService.instance
                        ?: return "Accessibility service is not enabled."
                    if (service.setFocusedText(value)) "Entered text in focused field." else "No editable focused field found."
                }
                "open_url" -> {
                    val uri = Uri.parse(target)
                    if (uri.scheme != "https" && uri.scheme != "http") return "Blocked unsafe URL."
                    runOnUiThread { startActivity(Intent(Intent.ACTION_VIEW, uri)) }
                    "Opened URL: $target"
                }
                "search_web" -> {
                    val encoded = URLEncoder.encode(target, "UTF-8")
                    runOnUiThread { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com/search?q=$encoded"))) }
                    "Opened web search for: $target"
                }
                "compose_email" -> {
                    if (!android.util.Patterns.EMAIL_ADDRESS.matcher(target).matches()) return "Blocked invalid email address."
                    val emailIntent = Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:$target")).apply {
                        putExtra(Intent.EXTRA_SUBJECT, subject)
                        putExtra(Intent.EXTRA_TEXT, value)
                    }
                    runOnUiThread { startActivity(Intent.createChooser(emailIntent, "Prepare email")) }
                    "Opened email draft. It has not been sent."
                }
                "prepare_whatsapp" -> {
                    if (value.isBlank()) return "Blocked empty WhatsApp message."
                    val encoded = URLEncoder.encode(value, "UTF-8")
                    val intent = if (target.isNotBlank()) {
                        val digits = target.replace("+", "")
                        Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/$digits?text=$encoded"))
                            .setPackage("com.whatsapp")
                    } else {
                        Intent(Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            setPackage("com.whatsapp")
                            putExtra(Intent.EXTRA_TEXT, value)
                        }
                    }
                    runOnUiThread { startActivity(intent) }
                    "Opened WhatsApp message draft. It has not been sent."
                }
                "prepare_sms" -> {
                    if (!target.matches(Regex("^\\+?[0-9]{7,15}$")) || value.isBlank()) return "Blocked invalid SMS details."
                    val smsIntent = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:$target")).apply {
                        putExtra("sms_body", value)
                    }
                    runOnUiThread { startActivity(Intent.createChooser(smsIntent, "Prepare SMS")) }
                    "Opened SMS draft. It has not been sent."
                }
                "read_screen" -> {
                    val service = NexoraAccessibilityService.instance
                        ?: return "Accessibility service is not enabled."
                    val visible = service.readVisibleScreenText()
                    if (visible.isBlank()) "SCREEN_TEXT: No readable visible text found."
                    else "SCREEN_TEXT:\n$visible"
                }
                "scroll_forward" -> {
                    val service = NexoraAccessibilityService.instance
                        ?: return "Accessibility service is not enabled."
                    if (service.scrollForward()) "Scrolled down" else "Scroll down failed"
                }
                "scroll_backward" -> {
                    val service = NexoraAccessibilityService.instance
                        ?: return "Accessibility service is not enabled."
                    if (service.scrollBackward()) "Scrolled up" else "Scroll up failed"
                }
                "press_back" -> {
                    val service = NexoraAccessibilityService.instance
                        ?: return "Accessibility service is not enabled."
                    if (service.pressBack()) "Pressed Back" else "Back action failed"
                }
                else -> "Blocked unsupported action: $action"
            }
        } catch (e: Exception) {
            "Action failed: ${e.message ?: "unknown error"}"
        }
    }

    private fun startVoiceInput() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            showMessage("આ ફોનમાં Voice Recognition ઉપલબ્ધ નથી.")
            return
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 41)
            return
        }
        speechRecognizer?.destroy()
        speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this).apply {
            setRecognitionListener(object : android.speech.RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) { showMessage("સાંભળી રહ્યો છું...") }
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() { voiceButton.isEnabled = true }
                override fun onError(error: Int) {
                    runOnUiThread { showMessage("અવાજ સમજાયો નથી. ફરી પ્રયાસ કરો.") }
                }
                override fun onResults(results: Bundle?) {
                    val words = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                    runOnUiThread { if (!words.isNullOrBlank()) taskInput.setText(words) }
                }
                override fun onPartialResults(partialResults: Bundle?) {}
                override fun onEvent(eventType: Int, params: Bundle?) {}
            })
            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                if (selectedSpeechLocale.isNotBlank()) {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, selectedSpeechLocale)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, selectedSpeechLocale)
                }
                putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak your task / તમારું ટાસ્ક બોલો")
            }
            startListening(intent)
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 41 && grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            startVoiceInput()
        } else if (requestCode == 41) {
            showMessage("Voice માટે Microphone permission આપવી પડશે.")
        }
    }

    private fun restoreHistory() {
        try {
            val saved = prefs.getString("history", "[]") ?: "[]"
            val array = JSONArray(saved)
            for (i in 0 until array.length()) history.put(array.getJSONObject(i))
            if (history.length() > 0) {
                val display = StringBuilder()
                for (i in 0 until history.length()) {
                    val item = history.getJSONObject(i)
                    val label = if (item.optString("role") == "user") "તમે" else "NEXORA"
                    display.append(label).append(":\n")
                        .append(item.optString("text")).append("\n\n")
                }
                transcript.text = display.toString()
            }
        } catch (_: Exception) { }
    }

    private fun appendExchange(prompt: String, answer: String) {
        val display = StringBuilder(transcript.text)
        if (display.isNotEmpty()) display.append("\n\n")
        display.append("તમે:\n").append(prompt)
            .append("\n\nNEXORA:\n").append(answer)
        transcript.text = display.toString()
    }

    private fun clearConversation() {
        while (history.length() > 0) history.remove(history.length() - 1)
        prefs.edit().remove("history").apply()
        transcript.text = "નવી ચેટ શરૂ થઈ. તમારું કામ લખો અથવા બોલો."
    }

    private fun checkServer() {
        showMessage("સર્વર તપાસી રહ્યું છે...")
        thread {
            var connection: HttpURLConnection? = null
            val result = try {
                connection = (URL("https://jervis-ai-money-maker-1.onrender.com/health").openConnection() as HttpURLConnection).apply {
                    connectTimeout = 15000
                    readTimeout = 15000
                }
                val code = connection.responseCode
                val stream = if (code in 200..299) connection.inputStream else connection.errorStream
                val body = stream?.bufferedReader()?.use { it.readText() } ?: ""
                if (code in 200..299) {
                    val json = JSONObject(body)
                    "સર્વર: ONLINE" +
                        "\nAgent version: " + json.optString("agentVersion", "unknown") +
                        "\nAI key present: " + json.optBoolean("aiConfigured") +
                        "\nModel: " + json.optString("model") +
                        "\nનોંધ: key present હોવું એટલે key valid હોવાની ખાતરી નથી."
                } else "સર્વર HTTP $code: $body"
            } catch (e: Exception) {
                "સર્વર કનેક્શન નિષ્ફળ: " + (e.message ?: "Unknown error")
            } finally {
                connection?.disconnect()
            }
            runOnUiThread { showMessage(result) }
        }
    }

    private fun showMessage(message: String) {
        runOnUiThread { transcript.text = message }
    }

    private fun detectReplyLocale(message: String): Locale {
        if (selectedSpeechLocale.isNotBlank()) return Locale.forLanguageTag(selectedSpeechLocale)
        val scripts = message.map { Character.UnicodeScript.of(it.code) }
            .filter { it != Character.UnicodeScript.COMMON && it != Character.UnicodeScript.INHERITED }
        val script = scripts.groupingBy { it }.eachCount().maxByOrNull { it.value }?.key
        val tag = when (script) {
            Character.UnicodeScript.GUJARATI -> "gu-IN"
            Character.UnicodeScript.DEVANAGARI -> "hi-IN"
            Character.UnicodeScript.BENGALI -> "bn-IN"
            Character.UnicodeScript.TAMIL -> "ta-IN"
            Character.UnicodeScript.TELUGU -> "te-IN"
            Character.UnicodeScript.KANNADA -> "kn-IN"
            Character.UnicodeScript.MALAYALAM -> "ml-IN"
            Character.UnicodeScript.GURMUKHI -> "pa-IN"
            Character.UnicodeScript.ARABIC -> "ar"
            Character.UnicodeScript.HEBREW -> "he"
            Character.UnicodeScript.THAI -> "th"
            Character.UnicodeScript.HIRAGANA, Character.UnicodeScript.KATAKANA -> "ja-JP"
            Character.UnicodeScript.HANGUL -> "ko-KR"
            Character.UnicodeScript.HAN -> "zh-CN"
            Character.UnicodeScript.CYRILLIC -> "ru-RU"
            Character.UnicodeScript.GREEK -> "el-GR"
            else -> "en-US"
        }
        return Locale.forLanguageTag(tag)
    }

    private fun speak(message: String) {
        if (::tts.isInitialized) {
            val short = if (message.length > 2500) message.take(2500) else message
            val targetLocale = detectReplyLocale(short)
            if (tts.isLanguageAvailable(targetLocale) >= TextToSpeech.LANG_AVAILABLE) {
                tts.language = targetLocale
            }
            tts.speak(short, TextToSpeech.QUEUE_FLUSH, null, "nexora_reply")
        }
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            val preferred = if (selectedSpeechLocale.isNotBlank()) {
                Locale.forLanguageTag(selectedSpeechLocale)
            } else Locale.getDefault()
            if (tts.isLanguageAvailable(preferred) >= TextToSpeech.LANG_AVAILABLE) {
                tts.language = preferred
            } else {
                tts.language = Locale.US
            }
        }
    }

    override fun onDestroy() {
        speechRecognizer?.destroy()
        if (::tts.isInitialized) tts.shutdown()
        super.onDestroy()
    }
}
