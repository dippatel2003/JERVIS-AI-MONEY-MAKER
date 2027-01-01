const { Pool } = require("pg");
const { randomUUID } = require("node:crypto");

const SCHEMA_SQL = `
DO $migration$
BEGIN
  -- Keep existing queued tasks and their data during the one-time rename.
  IF to_regclass('nexora_agent_tasks') IS NULL AND to_regclass('jervis_agent_tasks') IS NOT NULL THEN
    ALTER TABLE jervis_agent_tasks RENAME TO nexora_agent_tasks;
  END IF;
  IF to_regclass('nexora_agent_tasks_idempotency_idx') IS NULL AND to_regclass('jervis_agent_tasks_idempotency_idx') IS NOT NULL THEN
    ALTER INDEX jervis_agent_tasks_idempotency_idx RENAME TO nexora_agent_tasks_idempotency_idx;
  END IF;
  IF to_regclass('nexora_agent_tasks_due_idx') IS NULL AND to_regclass('jervis_agent_tasks_due_idx') IS NOT NULL THEN
    ALTER INDEX jervis_agent_tasks_due_idx RENAME TO nexora_agent_tasks_due_idx;
  END IF;
  IF to_regclass('nexora_agent_tasks_lease_idx') IS NULL AND to_regclass('jervis_agent_tasks_lease_idx') IS NOT NULL THEN
    ALTER INDEX jervis_agent_tasks_lease_idx RENAME TO nexora_agent_tasks_lease_idx;
  END IF;
END $migration$;
CREATE TABLE IF NOT EXISTS nexora_agent_tasks (
  id UUID PRIMARY KEY,
  task TEXT NOT NULL CHECK (length(task) BETWEEN 1 AND 12000),
  idempotency_key TEXT,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  scheduled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 10),
  lease_until TIMESTAMPTZ,
  result JSONB,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ
);
ALTER TABLE nexora_agent_tasks ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
ALTER TABLE nexora_agent_tasks ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'approved';
ALTER TABLE nexora_agent_tasks ALTER COLUMN approval_status SET DEFAULT 'approved';
ALTER TABLE nexora_agent_tasks ADD COLUMN IF NOT EXISTS approval_decided_at TIMESTAMPTZ;
DO $approval_constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'nexora_agent_tasks_approval_status_check') THEN
    ALTER TABLE nexora_agent_tasks ADD CONSTRAINT nexora_agent_tasks_approval_status_check
      CHECK (approval_status IN ('pending', 'approved', 'rejected'));
  END IF;
END $approval_constraint$;
CREATE UNIQUE INDEX IF NOT EXISTS nexora_agent_tasks_idempotency_idx
  ON nexora_agent_tasks (idempotency_key) WHERE idempotency_key IS NOT NULL;
-- Add a correctly filtered index without dropping the legacy due index.
-- The old index may still exist under the same legacy name with a broader predicate.
CREATE INDEX IF NOT EXISTS nexora_agent_tasks_approved_due_idx
  ON nexora_agent_tasks (scheduled_at, created_at)
  WHERE status = 'queued' AND approval_status = 'approved';
CREATE INDEX IF NOT EXISTS nexora_agent_tasks_lease_idx
  ON nexora_agent_tasks (lease_until)
  WHERE status = 'running';
`;

function publicTask(row) {
  if (!row) return null;
  return {
    id: row.id,
    task: row.task,
    idempotencyKey: row.idempotency_key || null,
    approvalStatus: row.approval_status || 'pending',
    approvalDecidedAt: row.approval_decided_at || null,
    status: row.status,
    scheduledAt: row.scheduled_at,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    leaseUntil: row.lease_until,
    result: row.result,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at
  };
}

function createTaskStore(options = {}) {
  const pool = options.pool || new Pool({
    connectionString: options.connectionString || process.env.DATABASE_URL,
    ssl: options.ssl === undefined
      ? (process.env.PGSSL === "disable" ? false : { rejectUnauthorized: false })
      : options.ssl,
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
  });
  let initialized = false;
  let initPromise = null;

  async function initialize() {
    if (initialized) return;
    if (!initPromise) {
      initPromise = pool.query(SCHEMA_SQL).then(() => { initialized = true; })
        .catch(error => { initPromise = null; throw error; });
    }
    await initPromise;
  }

  async function enqueue(task, options = {}) {
    await initialize();
    const text = String(task || "").trim();
    if (!text || text.length > 12000) throw new Error("Task must contain 1 to 12,000 characters.");
    const scheduledAt = options.scheduledAt ? new Date(options.scheduledAt) : new Date();
    if (!Number.isFinite(scheduledAt.getTime())) throw new Error("scheduledAt must be a valid date.");
    const maxAttempts = Number(options.maxAttempts ?? 3);
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) {
      throw new Error("maxAttempts must be an integer from 1 to 10.");
    }
    const idempotencyKey = options.idempotencyKey == null || options.idempotencyKey === ""
      ? null
      : String(options.idempotencyKey).trim();
    if (idempotencyKey && (idempotencyKey.length > 200 || /[\r\n]/.test(idempotencyKey))) {
      throw new Error("idempotencyKey must be 1 to 200 characters without line breaks.");
    }
    const approvalStatus = options.requiresApproval === true ? "pending" : "approved";
    const id = randomUUID();
    const result = idempotencyKey
      ? await pool.query(
          `INSERT INTO nexora_agent_tasks (id, task, scheduled_at, max_attempts, idempotency_key, approval_status, approval_decided_at)
           VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $6 = 'approved' THEN NOW() ELSE NULL END)
           ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
           RETURNING *`,
          [id, text, scheduledAt.toISOString(), maxAttempts, idempotencyKey, approvalStatus]
        )
      : await pool.query(
          `INSERT INTO nexora_agent_tasks (id, task, scheduled_at, max_attempts, approval_status, approval_decided_at)
           VALUES ($1, $2, $3, $4, $5, CASE WHEN $5 = 'approved' THEN NOW() ELSE NULL END) RETURNING *`,
          [id, text, scheduledAt.toISOString(), maxAttempts, approvalStatus]
        );
    if (result.rows[0]) return publicTask(result.rows[0]);
    const existing = await pool.query(
      "SELECT * FROM nexora_agent_tasks WHERE idempotency_key = $1",
      [idempotencyKey]
    );
    if (!existing.rows[0]) throw new Error("Could not resolve the existing idempotent task.");
    if (existing.rows[0].task !== text) {
      throw new Error("This idempotencyKey is already associated with a different task.");
    }
    return publicTask(existing.rows[0]);
  }

  async function get(id) {
    await initialize();
    const result = await pool.query("SELECT * FROM nexora_agent_tasks WHERE id = $1", [id]);
    return publicTask(result.rows[0]);
  }

  async function list(options = {}) {
    await initialize();
    const limit = Math.min(100, Math.max(1, Number(options.limit) || 25));
    const status = options.status ? String(options.status) : null;
    const result = await pool.query(
      `SELECT * FROM nexora_agent_tasks
       WHERE ($1::text IS NULL OR status = $1)
       ORDER BY created_at DESC LIMIT $2`,
      [status, limit]
    );
    return result.rows.map(publicTask);
  }

  async function decideApproval(id, decision) {
    await initialize();
    if (!["approved", "rejected"].includes(decision)) {
      throw new Error("Approval decision must be approved or rejected.");
    }
    const updated = await pool.query(
      `UPDATE nexora_agent_tasks
       SET approval_status = $2,
           status = CASE WHEN $2 = 'rejected' THEN 'cancelled' ELSE status END,
           approval_decided_at = NOW(), updated_at = NOW(),
           finished_at = CASE WHEN $2 = 'rejected' THEN NOW() ELSE finished_at END
       WHERE id = $1 AND status = 'queued' AND approval_status = 'pending'
       RETURNING *`,
      [id, decision]
    );
    if (updated.rows[0]) return { changed: true, task: publicTask(updated.rows[0]) };
    const existing = await get(id);
    if (!existing) return { changed: false, reason: "not_found", task: null };
    return { changed: false, reason: existing.approvalStatus === decision ? "already_decided" : "not_pending", task: existing };
  }

  async function approve(id) {
    return decideApproval(id, "approved");
  }

  async function reject(id) {
    return decideApproval(id, "rejected");
  }

  async function claimNext(leaseSeconds = 120) {
    await initialize();
    const lease = Math.min(900, Math.max(15, Number(leaseSeconds) || 120));
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE nexora_agent_tasks
         SET status = 'failed', last_error = COALESCE(last_error, 'Worker lease expired after final attempt.'),
             lease_until = NULL, updated_at = NOW(), finished_at = NOW()
         WHERE status = 'running' AND lease_until < NOW() AND attempts >= max_attempts`
      );
      const selected = await client.query(
        `SELECT id FROM nexora_agent_tasks
         WHERE (status = 'queued' AND approval_status = 'approved' AND scheduled_at <= NOW())
            OR (status = 'running' AND approval_status = 'approved' AND lease_until < NOW() AND attempts < max_attempts)
         ORDER BY scheduled_at ASC, created_at ASC
         LIMIT 1 FOR UPDATE SKIP LOCKED`
      );
      if (!selected.rows.length) {
        await client.query("COMMIT");
        return null;
      }
      const updated = await client.query(
        `UPDATE nexora_agent_tasks
         SET status = 'running', attempts = attempts + 1,
             lease_until = NOW() + ($2::text || ' seconds')::interval,
             started_at = COALESCE(started_at, NOW()), updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [selected.rows[0].id, String(lease)]
      );
      await client.query("COMMIT");
      return publicTask(updated.rows[0]);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function extendLease(id, attempt, leaseSeconds = 120) {
    await initialize();
    if (!Number.isInteger(attempt) || attempt < 1) {
      throw new Error("A valid task attempt number is required to renew a task lease.");
    }
    const lease = Math.min(900, Math.max(15, Number(leaseSeconds) || 120));
    const updated = await pool.query(
      `UPDATE nexora_agent_tasks
       SET lease_until = NOW() + ($3::text || ' seconds')::interval, updated_at = NOW()
       WHERE id = $1 AND status = 'running' AND attempts = $2 AND lease_until > NOW() RETURNING id`,
      [id, attempt, String(lease)]
    );
    return updated.rows.length > 0;
  }

  async function complete(id, result, attempt) {
    await initialize();
    if (!Number.isInteger(attempt) || attempt < 1) {
      throw new Error("A valid task attempt number is required to complete a claimed task.");
    }
    const updated = await pool.query(
      `UPDATE nexora_agent_tasks
       SET status = 'succeeded', result = $2::jsonb, last_error = NULL,
           lease_until = NULL, updated_at = NOW(), finished_at = NOW()
       WHERE id = $1 AND status = 'running' AND approval_status = 'approved'
         AND attempts = $3 AND lease_until > NOW() RETURNING *`,
      [id, JSON.stringify(result ?? null), attempt]
    );
    return publicTask(updated.rows[0]);
  }

  async function fail(id, error, attempt) {
    await initialize();
    if (!Number.isInteger(attempt) || attempt < 1) {
      throw new Error("A valid task attempt number is required to fail a claimed task.");
    }
    const message = String(error || "Task execution failed.").slice(0, 2000);
    // A daily provider quota is not a failed user task. Put it back in the
    // queue for a long cooldown and refund this execution attempt so it can
    // resume automatically after the provider quota resets.
    const dailyQuotaExhausted = /quota exceeded|quota.{0,40}(exhausted|exceeded|limit)|requests per day|daily.{0,40}quota|daily request limit|generate_content_free_tier_requests/i.test(message);
    const updated = await pool.query(
      `UPDATE nexora_agent_tasks
       SET status = CASE WHEN $4::boolean OR attempts < max_attempts THEN 'queued' ELSE 'failed' END,
           attempts = CASE WHEN $4::boolean THEN GREATEST(0, attempts - 1) ELSE attempts END,
           scheduled_at = CASE
             WHEN $4::boolean THEN NOW() + INTERVAL '12 hours'
             WHEN attempts < max_attempts
               THEN NOW() + (LEAST(300, 5 * POWER(2, GREATEST(0, attempts - 1)))::text || ' seconds')::interval
             ELSE scheduled_at END,
           last_error = $2, lease_until = NULL, updated_at = NOW(),
           finished_at = CASE WHEN $4::boolean OR attempts < max_attempts THEN NULL ELSE NOW() END
       WHERE id = $1 AND status = 'running' AND approval_status = 'approved'
         AND attempts = $3 AND lease_until > NOW() RETURNING *`,
      [id, message, attempt, dailyQuotaExhausted]
    );
    return publicTask(updated.rows[0]);
  }

  async function cancel(id) {
    await initialize();
    const updated = await pool.query(
      `UPDATE nexora_agent_tasks
       SET status = 'cancelled', lease_until = NULL, updated_at = NOW(), finished_at = NOW()
       WHERE id = $1 AND status = 'queued' RETURNING *`,
      [id]
    );
    if (updated.rows[0]) return { cancelled: true, task: publicTask(updated.rows[0]) };
    const existing = await get(id);
    if (!existing) return { cancelled: false, reason: "not_found", task: null };
    return { cancelled: false, reason: existing.status === "running" ? "already_running" : "not_queued", task: existing };
  }

  async function close() {
    if (pool && typeof pool.end === "function") await pool.end();
  }

  return { initialize, enqueue, get, list, approve, reject, claimNext, extendLease, complete, fail, cancel, close };
}

module.exports = { createTaskStore, publicTask, SCHEMA_SQL };
