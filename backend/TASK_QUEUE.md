# NEXORA persistent task queue

The backend can persist task records in PostgreSQL when both `DATABASE_URL` and `TASK_API_KEY` are configured.

## Environment

- `DATABASE_URL`: PostgreSQL connection string. Use a managed PostgreSQL database or a database with durable storage.
- `TASK_API_KEY`: a long, randomly generated secret used by task API clients. Keep it private.
- `PGSSL`: optional; set to `disable` only for a trusted local database that does not use TLS.
- `TASK_WORKER_ENABLED`: set to `true` to start the in-process worker. It stays off by default and only starts when `DATABASE_URL` is also configured.

The task table is created automatically on first use. Do not expose the database URL or task API key to a browser or public client.

## Authenticated API

Send `Authorization: Bearer <TASK_API_KEY>` (or `x-task-api-key`).

- `POST /agent/tasks` — save a task and authorize the agent to begin it immediately within the requested scope. JSON: `{"task":"...","scheduledAt":"2026-12-29T10:00:00Z","maxAttempts":3}`. `scheduledAt` and `maxAttempts` are optional.
- `POST /agent/tasks/:id/approve` — explicitly approve a pending task for worker execution.
- `POST /agent/tasks/:id/reject` — reject a pending task; rejected tasks are never claimed by the worker.
- `GET /agent/tasks?status=queued&limit=25` — list recent tasks.
- `GET /agent/tasks/:id` — retrieve one task.

A user-submitted task is stored with `approvalStatus: "approved"` by default, so the agent can start autonomously without asking for confirmation at every step. Set `requiresApproval: true` only when the whole task must wait for a separate approval. The authenticated approve/reject endpoints persist that one-time decision; only tasks with `approvalStatus: "approved"` can be claimed. Pending and rejected tasks are excluded by the worker claim query, including lease-recovery claims. A task request authorizes other in-scope routine actions without repeated confirmation. Explicit confirmation is required before making a payment, accepting or receiving money, or deleting data. Law, safety, privacy, platform rules, and account permissions still apply; autonomous trading and investment transactions remain disabled. The Android client runs routine in-scope phone actions after the user's initial task instruction and pauses payment, receiving/accepting money, and data-deletion actions for explicit approval. It classifies using both the original task context and proposed action text. The task store module provides atomic approval decisions, `claimNext`, `complete`, and `fail` operations. When `TASK_WORKER_ENABLED=true`, the backend starts one in-process worker that claims due approved tasks, calls the existing `/agent/run` pipeline, and persists the result. Claims use PostgreSQL row locking and expiring leases so concurrent workers cannot claim the same task. While a task executes, the worker renews its lease periodically using the attempt number as a fencing token; a stale worker cannot renew or complete a lease reclaimed by a newer attempt. Failed work is retried up to its configured attempt limit with exponential backoff. If the process restarts while a task is running, its lease expires and another worker cycle can reclaim it.

## Important current limitation

The worker is opt-in and must be enabled with `TASK_WORKER_ENABLED=true`. Creating a durable task is the user’s authorization for the agent to begin work within the task scope. A separate approval API call is needed only when `requiresApproval: true` was explicitly requested. The approval endpoints require the same `TASK_API_KEY` authentication. The worker runs approved tasks using the existing multi-step AI pipeline. Routine in-scope Android actions proceed automatically after the initial task instruction; payment, receiving/accepting money, and data-deletion actions require a separate Android approval. A durable PostgreSQL database is required. The deployed service must have `DATABASE_URL` and `TASK_WORKER_ENABLED=true` configured; task API access additionally requires `TASK_API_KEY`. Verify worker startup from service logs and confirm a task reaches `succeeded` before treating live queue execution as operational.
