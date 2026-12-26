# JARVIS MONEY AI

Multilingual AI assistant with a server-side Gemini backend and an Android client.

## Backend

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

The response includes a plan, final answer, and `toolsUsed` execution log.

## Configuration

Set these environment variables in the hosting service:
- `GEMINI_API_KEY` — required; keep it server-side and never put it in the Android app.
- `GEMINI_MODEL` — optional; defaults to `gemini-2.5-flash`.

## Safety and current limits

This version does not have browser, Gmail, phone-control, broker, payment, messaging, or background-job integrations. It does not send messages, submit forms, trade, purchase, or change accounts. Those capabilities require separate authenticated integrations and explicit user confirmation for consequential actions.
