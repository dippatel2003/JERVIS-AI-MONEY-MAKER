# NEXORA AI

Multilingual AI assistant with a free-first, multi-provider backend and an Android client.

## Backend

AI endpoints include a basic per-IP rate limit (30 requests per minute) to reduce accidental or abusive model usage.

- `GET /` — service status and capability list
- `GET /health` — backend and integration configuration status
- `POST /task` or `POST /chat` — standard AI conversation
- `POST /agent/plan` — task plan only
- `POST /agent/run` — multi-step agent run with safe built-in tools
- `POST /agent/tasks` — authenticated persistent task creation
- `GET /agent/tasks` and `GET /agent/tasks/:id` — authenticated task status and result retrieval

### Agent request

```json
{
  "task": "Calculate 18% GST on 125000 and convert 5 km to miles."
}
```

The agent can invoke:
- `calculate` — safe arithmetic (+, -, *, /, %, ^, parentheses)
- `get_current_time` — server UTC time
- `convert_units` — supported length, mass, volume, and Celsius/Fahrenheit conversions
- `tinyfish_browser_automation` — website workflows through TinyFish, including public-page research and user-authorized routine login, account creation, form submission, messaging, and ordinary profile updates. The server-side approval guard pauses recognized payments/financial transactions, accepting or receiving money, and data deletion; it does not authorize bypassing CAPTCHA, access controls, or security checks. Browser execution also depends on a configured TinyFish key and provider availability.
- `request_phone_action` — creates an Android action proposal; the server does not execute phone actions
- `evaluate_task_policy` — conservatively screens supplied task instructions for explicit task-specific AI/automation permission and disallowed requirements; screening only, never submits work
- `evaluate_earning_opportunity` — checks whether supplied evidence covers AI permission, India eligibility, payout and minimum withdrawal, and flags prohibited requirements; evidence-presence screening only

The response includes a plan, final answer, a `toolsUsed` execution log, and grounded research sources when web research is enabled. Gemini Google Search grounding is OFF by default and can be enabled only by setting `GEMINI_WEB_RESEARCH_ENABLED=true`; it requires working Gemini API quota. Without it, NEXORA uses its non-Gemini agent providers first and reports live research as unavailable unless a permitted browser-search tool is separately enabled. It must never claim a live search occurred when no source was retrieved.

### TinyFish browser integration

TinyFish is configured server-side with `TINYFISH_API_KEY`. The key must remain in the hosting environment and must never be placed in the Android client or exposed in API responses. The tool supports public-page research and routine user-authorized website workflows such as login, account creation, form submission, sending messages/emails, and ordinary account updates. Payments/financial transactions, accepting or receiving money, and data deletion are intended to pause for explicit user approval. The keyword-based approval guard has explicit regression-test coverage for English, Gujarati, Hindi, Spanish, French, German, Italian, Chinese, Japanese, Russian, and Arabic. This is not exhaustive coverage of every language, dialect, or phrasing. For consequential actions, ambiguous or unrecognized wording must be treated conservatively and must not be used to bypass the approval requirement. Never bypass CAPTCHA, access controls, or security checks. The backend validates public HTTP/HTTPS targets and rejects local/private network destinations. A successful tool response reports the provider run ID, status, steps, result, and whether the goal was achieved. This integration does not provide direct access to Gmail, banking, broker, or payment APIs.

## Configuration

Set these environment variables in the hosting service:
Free-first AI provider keys (keep every key server-side; never put them in the Android app):
- `GROQ_API_KEY` — Groq; default model `openai/gpt-oss-120b`.
- `OPENROUTER_API_KEY` — OpenRouter; default model `openrouter/free` (free-model router only).
- `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` — Cloudflare Workers AI; usage is subject to the account's free Neurons allowance and model eligibility.
- `MISTRAL_API_KEY` — Mistral API; plan and model limits depend on the account.
- `SAMBANOVA_API_KEY` — SambaNova Cloud; plan and model limits depend on the account.
- `GEMINI_API_KEY` — optional bootstrap fallback: used only while no non-Gemini provider key is configured, unless `GEMINI_PRIMARY=true` or `GEMINI_FALLBACK=true` explicitly overrides the routing.
- `GEMINI_MODEL` — optional; defaults to `gemini-3.5-flash-lite`.
- `GEMINI_PRIMARY=true` — explicitly makes Gemini the first provider.
- `GEMINI_FALLBACK=true` — explicitly permits Gemini after non-Gemini providers fail, even when those provider keys are configured.
- `GEMINI_WEB_RESEARCH_ENABLED=true` — separately opts in to Gemini Google Search grounding; off by default.

Cohere trial keys and NVIDIA Developer NIM free endpoints are useful for evaluation/prototyping, but their free access is not treated as a production entitlement here, so NEXORA does not automatically route production tasks to them. Check each provider's current terms and account limits before use.
- `TINYFISH_API_KEY` — required for TinyFish browser automation, including public-page research and user-authorized routine website workflows; keep it server-side.
- `DATABASE_URL`, `NEXORA_TASK_API_KEY` (preferred; `TASK_API_KEY` is also supported), and `TASK_WORKER_ENABLED=true` — required to enable the authenticated persistent task queue and its in-process worker.

## Android phone automation (opt-in)

The Android app includes an AccessibilityService that is OFF until the user explicitly enables it in Android Accessibility settings. When the agent proposes a supported phone action, the app displays a confirmation dialog. Only after the user taps **Approve & Run** does the app attempt the action.

Supported proposals:
- Open allowlisted apps: Chrome, YouTube, Gmail, WhatsApp, Settings, Maps, Phone, Camera
- Open an HTTP/HTTPS URL or run a Google web search
- Tap visible text, enter text into the currently focused field, scroll, and press Back
- Prepare an email draft in the user's email app; it is not sent automatically
- Prepare WhatsApp and SMS drafts; messages are not sent automatically
- Read visible non-editable screen text after approval and send it to the AI backend for analysis

The service can inspect visible UI text and interact with the current window while enabled. After an approved batch, the app sends the actual execution results back to the planner so it can propose the next small batch; each new batch requires another explicit approval. The app also includes a stop control that prevents the next action in an approved batch from starting. This is supervised multi-step automation, not unattended autonomy. Enable Accessibility only if you understand and accept Android's permission warning. Do not use it to automate sensitive account changes, purchases, payments, or trades.

## Background scheduled tasks (Android)

The Android app can schedule recurring AI checks with WorkManager. Tasks repeat at a user-selected interval (15 minutes to 7 days) when network is available and results are delivered as Android notifications. WorkManager persists schedules across app restarts and device reboots. This feature runs AI analysis in the background; phone UI actions returned by the backend remain approval-gated and are not executed by the background worker.

## Safety and current limits

NEXORA does not have direct Gmail inbox, broker, or payment-account API connectors and never autonomously places trades. TinyFish can perform user-authorized routine website workflows. Its keyword-based financial/deletion approval guard has explicit regression-test coverage for English, Gujarati, Hindi, Spanish, French, German, Italian, Chinese, Japanese, Russian, and Arabic, but this does not guarantee detection of every language, dialect, or phrasing; ambiguous consequential actions must be handled conservatively. Phone UI actions are proposals for the Android app and require explicit user approval. The persistent server-side queue can execute AI pipeline tasks, but a queued or running task is not proof of completion; clients must check the persisted status and result. Fully unattended control of a user's phone or sensitive accounts is not implemented.

## AI-permitted digital task screening

NEXORA can screen task instructions only when the user supplies the relevant text. A task is not considered eligible merely because a platform generally uses AI. The task-specific written instructions must explicitly permit the proposed AI/automation method. The screening tool flags common exclusions (human-only work, prohibited AI, CAPTCHA, fake engagement, multiple accounts, referral spam, deposits, paid subscriptions, and required identity/voice/photo/video submissions). India eligibility is reported as unknown unless evidence is supplied. The result is a conservative candidate screen, not independent legal or policy verification.

The earning-opportunity evaluator returns `candidate_for_human_review_only` only when all five evidence gates are present and no disallowed requirement is detected. This is not verification of authenticity or current availability. All other incomplete cases are held/rejected. No task is accepted or submitted. NEXORA does not create contributor accounts, accept tasks, submit work, contact platforms, spend money, or access banking/payment accounts.

## Persistent server-side task queue (preview)

The backend includes an authenticated PostgreSQL task-record API. Configure `DATABASE_URL` and a strong `TASK_API_KEY` in the hosting environment to enable it. See [backend/TASK_QUEUE.md](backend/TASK_QUEUE.md) for setup and API details. The opt-in in-process worker (`TASK_WORKER_ENABLED=true`) claims due tasks, executes them through the existing multi-step AI pipeline, persists results, and retries failed work according to the task attempt limit. Claims use PostgreSQL row locking and expiring leases. Keep the task API key private; do not expose it to a browser or public client.

The deployed backend has been tested with a queued task that invoked TinyFish against a public example page and persisted a successful result. This verifies the backend-to-worker-to-TinyFish path for that read-only test case; it does not certify every website or every task type.
