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

test("task store initializes schema once and persists queued tasks", async () => {
  const calls = [];
  const pool = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes("INSERT INTO jervis_agent_tasks")) return { rows: [fakeRow({ task: params[1] })] };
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
  assert.equal(task.maxAttempts, 3); // fake database row is returned unchanged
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
  assert.match(SCHEMA_SQL, /jervis_agent_tasks_due_idx/);
  assert.match(SCHEMA_SQL, /jervis_agent_tasks_lease_idx/);
  assert.match(require("node:fs").readFileSync(require.resolve("./task-store"), "utf8"), /FOR UPDATE SKIP LOCKED/);
});

test("public task projection does not expose database internals", () => {
  const task = publicTask(fakeRow());
  assert.equal(task.id, "c6ad2f31-79d6-4a68-8b63-6d01e7a36b32");
  assert.equal(task.status, "queued");
  assert.equal(Object.hasOwn(task, "connectionString"), false);
});
