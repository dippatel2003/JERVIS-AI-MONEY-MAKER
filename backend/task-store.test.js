const test = require("node:test");
const assert = require("node:assert/strict");
const { createTaskStore, SCHEMA_SQL, publicTask } = require("./task-store");

function fakeRow(overrides = {}) {
  return {
    id: "c6ad2f31-79d6-4a68-8b63-6d01e7a36b32",
    task: "Research official public documentation",
    status: "queued",
    scheduled_at: new Date("2026-12-28T00:00:00Z"),
    attempts: 0,
    max_attempts: 3,
    lease_until: null,
    result: null,
    last_error: null,
    created_at: new Date("2026-12-28T00:00:00Z"),
    updated_at: new Date("2026-12-28T00:00:00Z"),
    started_at: null,
    finished_at: null,
    ...overrides
  };
}


test("schema migrates the legacy JERVIS task table and indexes without dropping queued data", () => {
  assert.match(SCHEMA_SQL, /ALTER TABLE jervis_agent_tasks RENAME TO nexora_agent_tasks/);
  assert.match(SCHEMA_SQL, /CREATE TABLE IF NOT EXISTS nexora_agent_tasks/);
  assert.match(SCHEMA_SQL, /ALTER INDEX jervis_agent_tasks_idempotency_idx RENAME TO nexora_agent_tasks_idempotency_idx/);
  assert.match(SCHEMA_SQL, /ALTER INDEX jervis_agent_tasks_due_idx RENAME TO nexora_agent_tasks_due_idx/);
  assert.match(SCHEMA_SQL, /ALTER INDEX jervis_agent_tasks_lease_idx RENAME TO nexora_agent_tasks_lease_idx/);
  assert.doesNotMatch(SCHEMA_SQL, /DROP TABLE/i);
});

test("task store initializes schema once and persists queued tasks", async () => {
  const calls = [];
  const pool = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes("INSERT INTO nexora_agent_tasks")) return { rows: [fakeRow({ task: params[1], max_attempts: params[3] })] };
      return { rows: [] };
    },
    async end() {}
  };
  const store = createTaskStore({ pool });
  await store.initialize();
  await store.initialize();
  const task = await store.enqueue("Research official public documentation", {
    scheduledAt: "2026-12-29T10:00:00Z",
    maxAttempts: 2
  });
  assert.equal(calls.filter(call => call.sql === SCHEMA_SQL).length, 1);
  assert.equal(task.status, "queued");
  assert.equal(task.maxAttempts, 2);
  assert.equal(calls.at(-1).params[1], "Research official public documentation");
});

test("task store rejects empty, oversized, invalid-date and invalid-retry tasks", async () => {
  const pool = { async query() { return { rows: [] }; }, async end() {} };
  const store = createTaskStore({ pool });
  await assert.rejects(() => store.enqueue("   "), /1 to 12,000 characters/);
  await assert.rejects(() => store.enqueue("x".repeat(12001)), /1 to 12,000 characters/);
  await assert.rejects(() => store.enqueue("task", { scheduledAt: "not-a-date" }), /valid date/);
  await assert.rejects(() => store.enqueue("task", { maxAttempts: 11 }), /1 to 10/);
});

test("task claim query uses row locks to avoid two workers claiming the same task", () => {
  assert.match(SCHEMA_SQL, /nexora_agent_tasks_due_idx/);
  assert.match(SCHEMA_SQL, /CREATE INDEX IF NOT EXISTS nexora_agent_tasks_approved_due_idx/);
  assert.match(SCHEMA_SQL, /WHERE status = 'queued' AND approval_status = 'approved'/);
  assert.match(SCHEMA_SQL, /nexora_agent_tasks_lease_idx/);
  assert.match(require("node:fs").readFileSync(require.resolve("./task-store"), "utf8"), /FOR UPDATE SKIP LOCKED/);
});

test("public task projection does not expose database internals", () => {
  const task = publicTask(fakeRow());
  assert.equal(task.id, "c6ad2f31-79d6-4a68-8b63-6d01e7a36b32");
  assert.equal(task.status, "queued");
  assert.equal(Object.hasOwn(task, "connectionString"), false);
});


test("task store schedules exponential retry after a failed attempt", async () => {
  let updateSql = "";
  let updateParams = [];
  const pool = {
    async query(sql, params) {
      if (sql === SCHEMA_SQL) return { rows: [] };
      updateSql = sql;
      updateParams = params;
      return { rows: [fakeRow({
        status: "queued",
        attempts: 1,
        max_attempts: 3,
        last_error: "temporary provider error",
        scheduled_at: new Date("2026-12-28T00:00:05Z")
      })] };
    },
    async end() {}
  };
  const store = createTaskStore({ pool });
  const task = await store.fail("c6ad2f31-79d6-4a68-8b63-6d01e7a36b32", "temporary provider error", 1);
  assert.match(updateSql, /WHEN \$4::boolean OR attempts < max_attempts THEN 'queued' ELSE 'failed'/);
  assert.match(updateSql, /POWER\(2, GREATEST\(0, attempts - 1\)\)/);
  assert.equal(updateParams[0], "c6ad2f31-79d6-4a68-8b63-6d01e7a36b32");
  assert.equal(updateParams[1], "temporary provider error");
  assert.equal(task.status, "queued");
  assert.equal(task.attempts, 1);
  assert.equal(task.maxAttempts, 3);
  assert.equal(task.lastError, "temporary provider error");
});

test("daily AI quota exhaustion pauses a durable task without consuming its retry attempts", async () => {
  let updateSql = "";
  let updateParams = [];
  const pool = {
    async query(sql, params) {
      if (sql === SCHEMA_SQL) return { rows: [] };
      updateSql = sql;
      updateParams = params;
      return { rows: [fakeRow({
        status: "queued",
        attempts: 0,
        max_attempts: 3,
        last_error: "The Gemini request quota is exhausted.",
        scheduled_at: new Date("2026-12-31T18:00:00Z")
      })] };
    },
    async end() {}
  };
  const store = createTaskStore({ pool });
  const task = await store.fail(
    "c6ad2f31-79d6-4a68-8b63-6d01e7a36b32",
    "The Gemini request quota is exhausted.",
    1
  );
  assert.match(updateSql, /WHEN \$4::boolean OR attempts < max_attempts THEN 'queued'/);
  assert.match(updateSql, /INTERVAL '12 hours'/);
  assert.match(updateSql, /attempts = CASE WHEN \$4::boolean THEN GREATEST\(0, attempts - 1\)/);
  assert.equal(updateParams[3], true);
  assert.equal(task.status, "queued");
  assert.equal(task.attempts, 0);
  assert.equal(task.maxAttempts, 3);
});

test("task store marks a task failed after its final allowed attempt", async () => {
  let updateSql = "";
  const pool = {
    async query(sql) {
      if (sql === SCHEMA_SQL) return { rows: [] };
      updateSql = sql;
      return { rows: [fakeRow({
        status: "failed",
        attempts: 3,
        max_attempts: 3,
        last_error: "permanent provider error",
        finished_at: new Date("2026-12-28T00:01:00Z")
      })] };
    },
    async end() {}
  };
  const store = createTaskStore({ pool });
  const task = await store.fail("c6ad2f31-79d6-4a68-8b63-6d01e7a36b32", "permanent provider error", 3);
  assert.match(updateSql, /WHEN \$4::boolean OR attempts < max_attempts THEN 'queued' ELSE 'failed'/);
  assert.match(updateSql, /finished_at = CASE WHEN \$4::boolean OR attempts < max_attempts THEN NULL ELSE NOW\(\) END/);
  assert.equal(task.status, "failed");
  assert.equal(task.attempts, 3);
  assert.equal(task.maxAttempts, 3);
  assert.equal(task.lastError, "permanent provider error");
});

test("task store reclaims expired worker leases and terminally fails exhausted leases", async () => {
  const statements = [];
  const client = {
    async query(sql, params) {
      statements.push({ sql, params });
      if (sql.includes("SELECT id FROM nexora_agent_tasks")) {
        return { rows: [{ id: "c6ad2f31-79d6-4a68-8b63-6d01e7a36b32" }] };
      }
      if (sql.includes("UPDATE nexora_agent_tasks") && sql.includes("RETURNING *")) {
        return { rows: [fakeRow({
          status: "running",
          attempts: 2,
          max_attempts: 3,
          lease_until: new Date("2026-12-28T00:15:00Z")
        })] };
      }
      return { rows: [] };
    },
    release() {}
  };
  const pool = {
    async query() { return { rows: [] }; },
    async connect() { return client; },
    async end() {}
  };
  const store = createTaskStore({ pool });
  const task = await store.claimNext(900);
  const selection = statements.find(x => x.sql.includes("SELECT id FROM nexora_agent_tasks"));
  const terminalCleanup = statements.find(x => x.sql.includes("attempts >= max_attempts"));
  assert.ok(terminalCleanup, "expired leases at max attempts should be marked failed");
  assert.match(selection.sql, /status = 'running' AND approval_status = 'approved' AND lease_until < NOW\(\) AND attempts < max_attempts/);
  assert.match(selection.sql, /FOR UPDATE SKIP LOCKED/);
  assert.equal(task.status, "running");
  assert.equal(task.attempts, 2);
  assert.equal(statements[0].sql, "BEGIN");
  assert.equal(statements.at(-1).sql, "COMMIT");
});


test("stale task attempts cannot overwrite a task reclaimed by a newer worker", async () => {
  const calls = [];
  const pool = {
    async query(sql, params) {
      if (sql === SCHEMA_SQL) return { rows: [] };
      calls.push({ sql, params });
      return { rows: [] };
    },
    async end() {}
  };
  const store = createTaskStore({ pool });
  const staleComplete = await store.complete("c6ad2f31-79d6-4a68-8b63-6d01e7a36b32", { answer: 4 }, 1);
  const staleFail = await store.fail("c6ad2f31-79d6-4a68-8b63-6d01e7a36b32", "late error", 1);
  assert.equal(staleComplete, null);
  assert.equal(staleFail, null);
  assert.match(calls[0].sql, /attempts = \$3 AND lease_until > NOW\(\)/);
  assert.match(calls[1].sql, /attempts = \$3 AND lease_until > NOW\(\)/);
  assert.equal(calls[0].params[2], 1);
  assert.equal(calls[1].params[2], 1);
});


test("task store renews only the current running attempt lease", async () => {
  const calls = [];
  const pool = {
    async query(sql, params) {
      if (sql === SCHEMA_SQL) return { rows: [] };
      calls.push({ sql, params });
      return { rows: [{ id: params[0] }] };
    },
    async end() {}
  };
  const store = createTaskStore({ pool });
  const renewed = await store.extendLease("c6ad2f31-79d6-4a68-8b63-6d01e7a36b32", 2, 90);
  assert.equal(renewed, true);
  assert.match(calls[0].sql, /status = 'running' AND attempts = \$2 AND lease_until > NOW\(\)/);
  assert.equal(calls[0].params[1], 2);
  assert.equal(calls[0].params[2], "90");
});

test("task store returns the existing task for a repeated idempotency key", async () => {
  const existingRow = fakeRow({
    idempotency_key: "client-request-123",
    task: "Original task"
  });
  const calls = [];
  const pool = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql === SCHEMA_SQL) return { rows: [] };
      if (sql.includes("INSERT INTO nexora_agent_tasks")) return { rows: [] };
      if (sql.includes("WHERE idempotency_key = $1")) return { rows: [existingRow] };
      return { rows: [] };
    },
    async end() {}
  };
  const store = createTaskStore({ pool });
  const task = await store.enqueue("Original task", { idempotencyKey: "client-request-123" });
  assert.equal(task.id, existingRow.id);
  assert.equal(task.task, "Original task");
  assert.equal(task.idempotencyKey, "client-request-123");
  assert.match(calls.find(call => call.sql.includes("INSERT INTO nexora_agent_tasks")).sql, /ON CONFLICT \(idempotency_key\)/);
});

test("task store rejects reusing an idempotency key for a different task", async () => {
  const existingRow = fakeRow({ idempotency_key: "client-request-123", task: "Original task" });
  const pool = {
    async query(sql) {
      if (sql === SCHEMA_SQL) return { rows: [] };
      if (sql.includes("INSERT INTO nexora_agent_tasks")) return { rows: [] };
      if (sql.includes("WHERE idempotency_key = $1")) return { rows: [existingRow] };
      return { rows: [] };
    },
    async end() {}
  };
  const store = createTaskStore({ pool });
  await assert.rejects(
    () => store.enqueue("Different task", { idempotencyKey: "client-request-123" }),
    /already associated with a different task/
  );
});

test("task store rejects oversized or multiline idempotency keys", async () => {
  const pool = { async query() { return { rows: [] }; }, async end() {} };
  const store = createTaskStore({ pool });
  await assert.rejects(() => store.enqueue("task", { idempotencyKey: "x".repeat(201) }), /idempotencyKey/);
  await assert.rejects(() => store.enqueue("task", { idempotencyKey: "bad\nkey" }), /idempotencyKey/);
});


test("task store cancels queued tasks but never claims a running task was stopped", async () => {
  const calls = [];
  let cancellationUpdateCount = 0;
  const pool = {
    async query(sql, params) {
      if (sql === SCHEMA_SQL) return { rows: [] };
      calls.push({ sql, params });
      if (sql.includes("SET status = 'cancelled'")) {
        cancellationUpdateCount += 1;
        if (cancellationUpdateCount === 1) {
          return { rows: [fakeRow({ status: "cancelled", finished_at: new Date("2026-12-30T00:00:00Z") })] };
        }
        return { rows: [] };
      }
      if (sql.includes("SELECT * FROM nexora_agent_tasks")) {
        return { rows: [fakeRow({ status: "running" })] };
      }
      return { rows: [] };
    },
    async end() {}
  };
  const store = createTaskStore({ pool });
  const id = "c6ad2f31-79d6-4a68-8b63-6d01e7a36b32";
  const cancelled = await store.cancel(id);
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.task.status, "cancelled");
  assert.match(calls[0].sql, /WHERE id = \$1 AND status = 'queued'/);

  const running = await store.cancel(id);
  assert.equal(running.cancelled, false);
  assert.equal(running.reason, "already_running");
  assert.equal(running.task.status, "running");
});

test("task store reports missing task when cancellation target does not exist", async () => {
  const pool = {
    async query(sql) {
      if (sql === SCHEMA_SQL) return { rows: [] };
      return { rows: [] };
    },
    async end() {}
  };
  const store = createTaskStore({ pool });
  const outcome = await store.cancel("c6ad2f31-79d6-4a68-8b63-6d01e7a36b32");
  assert.equal(outcome.cancelled, false);
  assert.equal(outcome.reason, "not_found");
  assert.equal(outcome.task, null);
});

test("expired task leases cannot be renewed, completed or failed", async () => {
  const calls = [];
  const pool = {
    async query(sql, params) {
      if (sql === SCHEMA_SQL) return { rows: [] };
      calls.push({ sql, params });
      return { rows: [] };
    },
    async end() {}
  };
  const store = createTaskStore({ pool });
  const id = "c6ad2f31-79d6-4a68-8b63-6d01e7a36b32";
  assert.equal(await store.extendLease(id, 1, 90), false);
  assert.equal(await store.complete(id, { answer: 4 }, 1), null);
  assert.equal(await store.fail(id, "late error", 1), null);
  assert.equal(calls.length, 3);
  for (const call of calls) assert.match(call.sql, /lease_until > NOW\(\)/);
});


test("new durable tasks remain pending until an explicit approval decision", async () => {
  const calls = [];
  const pool = {
    async query(sql, params) {
      if (sql === SCHEMA_SQL) return { rows: [] };
      calls.push({ sql, params });
      if (sql.includes("INSERT INTO nexora_agent_tasks")) {
        return { rows: [fakeRow({ approval_status: "pending" })] };
      }
      return { rows: [] };
    },
    async end() {}
  };
  const store = createTaskStore({ pool });
  const task = await store.enqueue("Prepare a website research report", { requiresApproval: true });
  assert.equal(task.approvalStatus, "pending");
  assert.match(SCHEMA_SQL, /approval_status TEXT NOT NULL DEFAULT 'approved'/);
});

test("approval decisions are persisted once and cannot be overwritten", async () => {
  const calls = [];
  const pool = {
    async query(sql, params) {
      if (sql === SCHEMA_SQL) return { rows: [] };
      calls.push({ sql, params });
      if (sql.includes("SET approval_status")) {
        return { rows: [fakeRow({
          approval_status: params[1],
          approval_decided_at: new Date("2026-12-30T00:00:00Z")
        })] };
      }
      return { rows: [] };
    },
    async end() {}
  };
  const store = createTaskStore({ pool });
  const approved = await store.approve("c6ad2f31-79d6-4a68-8b63-6d01e7a36b32");
  assert.equal(approved.changed, true);
  assert.equal(approved.task.approvalStatus, "approved");
  assert.match(calls[0].sql, /approval_status = 'pending'/);
  assert.match(calls[0].sql, /status = 'queued'/);
  assert.deepEqual(calls[0].params, ["c6ad2f31-79d6-4a68-8b63-6d01e7a36b32", "approved"]);
});

test("rejected and pending tasks cannot be claimed by a worker", async () => {
  const statements = [];
  const client = {
    async query(sql) {
      statements.push(sql);
      if (sql.includes("SELECT id FROM nexora_agent_tasks")) return { rows: [] };
      return { rows: [] };
    },
    release() {}
  };
  const pool = {
    async query() { return { rows: [] }; },
    async connect() { return client; },
    async end() {}
  };
  const store = createTaskStore({ pool });
  assert.equal(await store.claimNext(), null);
  const selection = statements.find(sql => sql.includes("SELECT id FROM nexora_agent_tasks"));
  assert.match(selection, /approval_status = 'approved'/);
  assert.match(selection, /status = 'queued'/);
});

test("rejecting a task persists rejection and prevents worker execution", async () => {
  const pool = {
    async query(sql, params) {
      if (sql === SCHEMA_SQL) return { rows: [] };
      if (sql.includes("SET approval_status")) {
        return { rows: [fakeRow({
          approval_status: params[1],
          status: params[1] === "rejected" ? "cancelled" : "queued",
          finished_at: params[1] === "rejected" ? new Date() : null,
          approval_decided_at: new Date()
        })] };
      }
      return { rows: [] };
    },
    async end() {}
  };
  const store = createTaskStore({ pool });
  const result = await store.reject("c6ad2f31-79d6-4a68-8b63-6d01e7a36b32");
  assert.equal(result.changed, true);
  assert.equal(result.task.approvalStatus, "rejected");
  assert.equal(result.task.status, "cancelled");
  assert.ok(result.task.finishedAt);
});


test("user-submitted tasks are approved to start without another prompt", async () => {
  let insertParams = [];
  const pool = {
    async query(sql, params) {
      if (sql === SCHEMA_SQL) return { rows: [] };
      if (sql.includes("INSERT INTO nexora_agent_tasks")) {
        insertParams = params;
        return { rows: [fakeRow({ approval_status: "approved", approval_decided_at: new Date() })] };
      }
      return { rows: [] };
    },
    async end() {}
  };
  const store = createTaskStore({ pool });
  const task = await store.enqueue("Research public websites and prepare a report");
  assert.equal(task.approvalStatus, "approved");
  assert.equal(insertParams[4], "approved");
});

test("tasks explicitly requiring upfront approval remain pending", async () => {
  const pool = {
    async query(sql, params) {
      if (sql === SCHEMA_SQL) return { rows: [] };
      if (sql.includes("INSERT INTO nexora_agent_tasks")) {
        return { rows: [fakeRow({ approval_status: params[4] })] };
      }
      return { rows: [] };
    },
    async end() {}
  };
  const store = createTaskStore({ pool });
  const task = await store.enqueue("Task requiring upfront authorization", { requiresApproval: true });
  assert.equal(task.approvalStatus, "pending");
});
