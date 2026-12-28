# JARVIS MONEY AI

Multilingual AI assistant with a server-side Gemini backend and an Android client.

## Backend

AI endpoints include a basic per-IP rate limit (30 requests per minute) to reduce accidental or abusive model usage.

- `GET /` — service status and endpoint list
- `GET /health` — health and AI-key configuration status
- `POST /task` or `POST /chat` — standard AI conversation
- `POST /agent/plan` — task plan only
- `POST /agent/run` — multi-step agent run with safe built-in tools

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
- `evaluate_task_policy` — conservatively screens supplied task instructions for explicit task-specific AI/automation permission and disallowed requirements; screening only, never submits work
- `evaluate_earning_opportunity` — checks whether supplied evidence covers AI permission, India eligibility, payout and minimum withdrawal, and flags prohibited requirements; evidence-presence screening only

The response includes a plan, final answer, a `toolsUsed` execution log, and grounded research sources when web research is triggered. Requests mentioning current/latest information, online research, earning opportunities, competitors, market research, prices, or suppliers trigger a separate Google Search-grounded research pass before the agent plans and executes. The response exposes source titles, URLs, and search queries; if Google Search grounding is blocked by provider quota, the response reports the failure and can propose an approval-gated Android browser search instead of pretending a live search occurred. Google Search grounding may require available Gemini API quota/billing; a configured API key alone does not guarantee search quota.

## Configuration

Set these environment variables in the hosting service:
- `GEMINI_API_KEY` — required; keep it server-side and never put it in the Android app.
- `GEMINI_MODEL` — optional; defaults to `gemini-3.5-flash-lite`.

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

## Background scheduled tasks (v0.6.0)

The Android app can schedule recurring AI checks with WorkManager. Tasks repeat at a user-selected interval (15 minutes to 7 days) when network is available and results are delivered as Android notifications. WorkManager persists schedules across app restarts and device reboots. This feature runs AI analysis in the background; phone UI actions returned by the backend remain approval-gated and are not executed by the background worker.

## Safety and current limits

This version does not have direct Gmail inbox access, arbitrary server-side browser control, broker, payment, messaging-send, or durable server-side job-queue integrations. Grounded Google Search research is available inside the agent, but it is not general-purpose website clicking or account login. Browser opening and opt-in Android UI actions are available through confirmation-gated proposals with iterative result feedback. It does not send messages, submit forms, trade, purchase, or change accounts. Fully unattended operation is not implemented; it requires reliable background execution, durable task storage, authenticated service integrations, and explicit user confirmation for consequential actions.

## AI-permitted digital task screening

JARVIS can screen task instructions only when the user supplies the relevant text. A task is not considered eligible merely because a platform generally uses AI. The task-specific written instructions must explicitly permit the proposed AI/automation method. The screening tool flags common exclusions (human-only work, prohibited AI, CAPTCHA, fake engagement, multiple accounts, referral spam, deposits, paid subscriptions, and required identity/voice/photo/video submissions). India eligibility is reported as unknown unless evidence is supplied. The result is a conservative candidate screen, not independent legal or policy verification.
The earning-opportunity evaluator returns `candidate_for_human_review_only` only when all five evidence gates are present and no disallowed requirement is detected. This is not verification of authenticity or current availability. All other incomplete cases are held/rejected. No task is accepted or submitted.
 JARVIS does not create contributor accounts, accept tasks, submit work, contact platforms, spend money, or access banking/payment accounts.


## Persistent server-side task queue (preview)

The backend now includes an authenticated PostgreSQL task-record API. Configure `DATABASE_URL` and a strong `TASK_API_KEY` in the hosting environment to enable it. See [backend/TASK_QUEUE.md](backend/TASK_QUEUE.md) for setup and API details. The queue persists task records and includes an opt-in in-process worker (`TASK_WORKER_ENABLED=true`) that executes due tasks through the existing AI pipeline and resumes expired leases after restarts. Do not treat a saved/queued task as completed work; check its persisted status and result.
