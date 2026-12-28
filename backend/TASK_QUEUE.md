# JARVIS persistent task queue

The backend can persist task records in PostgreSQL when both `DATABASE_URL` and `TASK_API_KEY` are configured.

## Environment

- `DATABASE_URL`: PostgreSQL connection string. Use a managed PostgreSQL database or a database with durable storage.
- `TASK_API_KEY`: a long, randomly generated secret used by task API clients. Keep it private.
- `PGSSL`: optional; set to `disable` only for a trusted local database that does not use TLS.

The task table is created automatically on first use. Do not expose the database URL or task API key to a browser or public client.

## Authenticated API

Send `Authorization: Bearer <TASK_API_KEY>` (or `x-task-api-key`).

- `POST /agent/tasks` — save a task. JSON: `{"task":"...","scheduledAt":"2026-12-29T10:00:00Z","maxAttempts":3}`. `scheduledAt` and `maxAttempts` are optional.
- `GET /agent/tasks?status=queued&limit=25` — list recent tasks.
- `GET /agent/tasks/:id` — retrieve one task.

The task store module also provides atomic `claimNext`, `complete`, and `fail` operations for a future worker. Claims use PostgreSQL row locking and expiring leases so concurrent workers cannot claim the same task. Failed work can be retried up to its configured attempt limit.

## Important current limitation

This change adds durable task records and queue primitives only. It does **not** yet run queued tasks automatically or resume AI execution after a restart. A separate worker/scheduler and a configured PostgreSQL database are still required. The live service remains unchanged until the branch is merged/deployed and the two environment variables are configured.
