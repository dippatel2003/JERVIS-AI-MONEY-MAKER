const test = require("node:test");
const assert = require("node:assert/strict");
const { createTaskWorker } = require("./task-worker");

test("worker claims, executes and completes a persistent task", async () => {
  const events = [];
  let claimed = false;
  let stopWorker;
  const store = {
    async claimNext() {
      if (claimed) return null;
      claimed = true;
      return { id: "task-1", task: "Calculate 2 + 2" };
    },
    async extendLease(id, attempt) {
      events.push(["renew", id, attempt]);
      return true;
    },
    async complete(id, result) {
      events.push(["complete", id, result.answer]);
      stopWorker();
      return { id, status: "succeeded" };
    },
    async fail(id, error) {
      events.push(["fail", id, error]);
    }
  };
  const worker = createTaskWorker({
    store,
    pollIntervalMs: 1000,
    execute: async task => ({ answer: task.task === "Calculate 2 + 2" ? 4 : 0 }),
    logger: { error() {}, warn() {} }
  });
  stopWorker = () => worker.stop();
  const started = worker.start();
  await started;
  assert.deepEqual(events, [["complete", "task-1", 4]]);
});

test("worker records execution failures for retry handling", async () => {
  const events = [];
  let claimed = false;
  let stopWorker;
  const store = {
    async claimNext() {
      if (claimed) return null;
      claimed = true;
      return { id: "task-2", task: "Fail safely" };
    },
    async extendLease() { return true; },
    async complete() { throw new Error("should not complete"); },
    async fail(id, message) {
      events.push([id, message]);
      stopWorker();
    }
  };
  const worker = createTaskWorker({
    store,
    execute: async () => { throw new Error("temporary provider error"); },
    logger: { error() {}, warn() {} }
  });
  stopWorker = () => worker.stop();
  await worker.start();
  assert.deepEqual(events, [["task-2", "temporary provider error"]]);
});

test("worker rejects missing dependencies", () => {
  assert.throws(() => createTaskWorker({}), /persistent task store/i);
});


test("worker renews the lease while a long task is executing", async () => {
  let claimed = false;
  let renewals = 0;
  let stopWorker;
  const store = {
    async claimNext() {
      if (claimed) return null;
      claimed = true;
      return { id: "task-heartbeat", task: "Long task", attempts: 2 };
    },
    async extendLease(id, attempt, leaseSeconds) {
      assert.equal(id, "task-heartbeat");
      assert.equal(attempt, 2);
      assert.equal(leaseSeconds, 60);
      renewals += 1;
      return true;
    },
    async complete() {
      stopWorker();
      return { id: "task-heartbeat", status: "succeeded" };
    },
    async fail() {}
  };
  const worker = createTaskWorker({
    store,
    leaseSeconds: 60,
    heartbeatIntervalMs: 5,
    pollIntervalMs: 1000,
    execute: async () => new Promise(resolve => setTimeout(() => resolve({ ok: true }), 25)),
    logger: { error() {}, warn() {} }
  });
  stopWorker = () => worker.stop();
  await worker.start();
  assert.ok(renewals >= 1, "expected at least one lease renewal during execution");
});


test("worker discards a result after the task lease is lost", async () => {
  let claimed = false;
  let stopWorker;
  let completeCalls = 0;
  let failCalls = 0;
  const warnings = [];
  const store = {
    async claimNext() {
      if (claimed) return null;
      claimed = true;
      return { id: "task-lease-lost", task: "Long task", attempts: 1 };
    },
    async extendLease() {
      stopWorker();
      return false;
    },
    async complete() {
      completeCalls += 1;
      return { id: "task-lease-lost", status: "succeeded" };
    },
    async fail() {
      failCalls += 1;
    }
  };
  const worker = createTaskWorker({
    store,
    leaseSeconds: 60,
    heartbeatIntervalMs: 5,
    pollIntervalMs: 1000,
    execute: async () => new Promise(resolve => setTimeout(() => resolve({ sensitive: "stale result" }), 20)),
    logger: { error() {}, warn(...args) { warnings.push(args.join(" ")); } }
  });
  stopWorker = () => worker.stop();
  await worker.start();
  assert.equal(completeCalls, 0, "a worker without the lease must not complete the task");
  assert.equal(failCalls, 0, "a worker without the lease must not fail the task");
  assert.ok(warnings.some(message => message.includes("no longer owns the lease")));
  assert.ok(warnings.some(message => message.includes("result discarded")));
});


test("worker does not record a failure after the task lease is lost", async () => {
  let claimed = false;
  let stopWorker;
  let failCalls = 0;
  const warnings = [];
  const store = {
    async claimNext() {
      if (claimed) return null;
      claimed = true;
      return { id: "task-lease-lost-error", task: "Long task", attempts: 3 };
    },
    async extendLease() {
      stopWorker();
      return false;
    },
    async complete() {
      throw new Error("should not complete");
    },
    async fail() {
      failCalls += 1;
    }
  };
  const worker = createTaskWorker({
    store,
    leaseSeconds: 60,
    heartbeatIntervalMs: 5,
    pollIntervalMs: 1000,
    execute: async () => new Promise((resolve, reject) => setTimeout(() => reject(new Error("late failure")), 20)),
    logger: { error() {}, warn(...args) { warnings.push(args.join(" ")); } }
  });
  stopWorker = () => worker.stop();
  await worker.start();
  assert.equal(failCalls, 0, "a worker without the lease must not record task failure");
  assert.ok(warnings.some(message => message.includes("failure was not recorded")));
});


test("worker discards results when lease renewal throws and ownership is uncertain", async () => {
  let claimed = false;
  let resolveExecution;
  let renewalAttempted;
  const execution = new Promise(resolve => { resolveExecution = resolve; });
  const renewal = new Promise(resolve => { renewalAttempted = resolve; });
  let completeCalls = 0;
  let failCalls = 0;
  const warnings = [];
  const store = {
    async claimNext() {
      if (claimed) return null;
      claimed = true;
      return { id: "task-renewal-error", task: "Long task", attempts: 1 };
    },
    async extendLease() {
      renewalAttempted();
      throw new Error("database temporarily unavailable");
    },
    async complete() {
      completeCalls += 1;
      return { id: "task-renewal-error", status: "succeeded" };
    },
    async fail() {
      failCalls += 1;
    }
  };
  const worker = createTaskWorker({
    store,
    leaseSeconds: 60,
    heartbeatIntervalMs: 5,
    pollIntervalMs: 1000,
    execute: async () => execution,
    logger: { error() {}, warn(...args) { warnings.push(args.join(" ")); } }
  });
  worker.start();
  await renewal;
  resolveExecution({ ok: true });
  await worker.stop();
  assert.equal(completeCalls, 0);
  assert.equal(failCalls, 0);
  assert.ok(warnings.some(message => message.includes("ownership is now uncertain")));
});

test("worker stops an idle polling loop immediately", async () => {
  let claimStarted;
  const claimed = new Promise(resolve => { claimStarted = resolve; });
  const store = {
    async claimNext() {
      claimStarted();
      return null;
    },
    async extendLease() { return true; },
    async complete() { return null; },
    async fail() { return null; }
  };
  const worker = createTaskWorker({
    store,
    pollIntervalMs: 5000,
    execute: async () => null,
    logger: { error() {}, warn() {} }
  });
  worker.start();
  await claimed;
  const stopped = await Promise.race([
    worker.stop().then(() => true),
    new Promise(resolve => setTimeout(() => resolve(false), 100))
  ]);
  assert.equal(stopped, true, "idle shutdown should not wait for the five-second poll interval");
  assert.equal(worker.isRunning(), false);
});

test("worker does not retry successful execution when saving completion fails", async () => {
  let claims = 0;
  let stopWorker;
  let failCalls = 0;
  const errors = [];
  const store = {
    async claimNext() {
      claims += 1;
      if (claims === 1) return { id: "task-save-error", task: "Send a message", attempts: 1 };
      stopWorker();
      return null;
    },
    async extendLease() { return true; },
    async complete() { throw new Error("database write failed"); },
    async fail() { failCalls += 1; }
  };
  const worker = createTaskWorker({
    store,
    pollIntervalMs: 1000,
    execute: async () => ({ sent: true }),
    logger: { error(...args) { errors.push(args.join(" ")); }, warn() {} }
  });
  stopWorker = () => worker.stop();
  await worker.start();
  assert.equal(failCalls, 0, "a completed external action must not be retried as an execution failure");
  assert.ok(errors.some(message => message.includes("completion could not be saved")));
  assert.equal(claims, 2);
});

