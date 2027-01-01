const test = require("node:test");
const assert = require("node:assert/strict");
const {
  encodeQueuedBrowserTask,
  decodeQueuedBrowserTask,
  createQueuedTaskExecutor
} = require("./queued-task");

test("queued browser payload round-trips without changing URL or goal", () => {
  const encoded = encodeQueuedBrowserTask("https://example.com/path", "Read the page and summarize it");
  assert.deepEqual(decodeQueuedBrowserTask(encoded), {
    url: "https://example.com/path",
    goal: "Read the page and summarize it"
  });
});

test("queued browser payload preserves only recognized action-specific approval reasons", () => {
  const encoded = encodeQueuedBrowserTask("https://example.com", "Pay the invoice", "financial_transaction");
  assert.deepEqual(decodeQueuedBrowserTask(encoded), {
    url: "https://example.com",
    goal: "Pay the invoice",
    approvalReason: "financial_transaction"
  });
  const untrustedReason = encodeQueuedBrowserTask("https://example.com", "Read a page", "anything_else");
  assert.deepEqual(decodeQueuedBrowserTask(untrustedReason), {
    url: "https://example.com",
    goal: "Read a page"
  });
});

test("ordinary natural-language tasks remain on the AI executor", async () => {
  const calls = [];
  const execute = createQueuedTaskExecutor({
    browser: async () => { calls.push("browser"); return {}; },
    ai: async task => { calls.push("ai:" + task.task); return { ok: true }; }
  });
  const result = await execute({ task: "Calculate 2 + 2" });
  assert.deepEqual(calls, ["ai:Calculate 2 + 2"]);
  assert.deepEqual(result, { ok: true });
});

test("typed browser tasks run directly through TinyFish executor, not AI", async () => {
  const calls = [];
  const execute = createQueuedTaskExecutor({
    browser: async (payload, task) => {
      calls.push({ type: "browser", payload, approvalStatus: task.approvalStatus });
      return { completed: true };
    },
    ai: async () => { calls.push({ type: "ai" }); return {}; }
  });
  const task = {
    task: encodeQueuedBrowserTask("https://example.com", "Read the public page"),
    approvalStatus: "approved"
  };
  const result = await execute(task);
  assert.deepEqual(calls, [{
    type: "browser",
    payload: { url: "https://example.com", goal: "Read the public page" },
    approvalStatus: "approved"
  }]);
  assert.deepEqual(result, { completed: true });
});

test("malformed typed browser payload fails closed", async () => {
  const execute = createQueuedTaskExecutor({
    browser: async () => ({}),
    ai: async () => ({})
  });
  await assert.rejects(() => execute({ task: "NEXORA_BROWSER_TASK:{broken" }), /payload is invalid/);
});
