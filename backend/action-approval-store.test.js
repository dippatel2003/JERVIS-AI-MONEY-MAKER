const test = require("node:test");
const assert = require("node:assert/strict");
const { validateProposal, createActionApprovalStore } = require("./action-approval-store");
const { persistPendingActions } = require("./server");

test("action proposal accepts only low-impact allowlisted actions", () => {
  const proposal = validateProposal({ action: "open_app", target: "chrome", payload: { source: "user" } });
  assert.equal(proposal.action, "open_app");
  assert.equal(proposal.target, "chrome");
  assert.deepEqual(proposal.payload, { source: "user" });
});

test("action proposal rejects unsupported and high-impact actions", () => {
  assert.throws(() => validateProposal({ action: "purchase", target: "item" }), /unsupported/i);
  assert.throws(() => validateProposal({ action: "compose_email", target: "a@example.com" }), /unsupported/i);
  assert.throws(() => validateProposal({ action: "open_app", target: "banking-app" }), /allowlist/i);

});

test("action proposal rejects unsafe URLs and oversized payloads", () => {
  assert.throws(() => validateProposal({ action: "open_url", target: "javascript:alert(1)" }), /public http\/https/i);
  assert.throws(() => validateProposal({ action: "open_url", target: "http://127.0.0.1/admin" }), /public http\/https/i);
  assert.throws(() => validateProposal({ action: "search_web", target: "search", payload: { text: "x".repeat(9000) } }), /too large/i);
});

test("approval decision uses one atomic compare-and-set update", async () => {
  const calls = [];
  const row = { id: "f7b6a7a1-0b3f-4f5c-9c90-a34e36d5a0cc", action: "open_app", target: "chrome",
    payload: {}, status: "approved", created_at: new Date(), expires_at: new Date(Date.now() + 60000), decided_at: new Date() };
  const pool = { query: async (sql, params) => {
    calls.push({ sql, params });
    if (sql.startsWith("UPDATE nexora_action_approvals SET status=$2")) return { rows: [row] };
    return { rows: [] };
  }};
  const store = createActionApprovalStore({ pool });
  const result = await store.decide(row.id, "approved");
  assert.equal(result.status, "approved");
  const update = calls.find(call => call.sql.startsWith("UPDATE nexora_action_approvals SET status=$2"));
  assert.ok(update);
  assert.match(update.sql, /status='proposed'/);
  assert.match(update.sql, /expires_at>NOW\(\)/);
});

test("approval cannot accept arbitrary decision states", async () => {
  const pool = { query: async () => ({ rows: [] }) };
  const store = createActionApprovalStore({ pool });
  await assert.rejects(() => store.decide("id", "executing"), /approved or rejected/i);
});

test("agent action proposals are persisted without claiming execution", async () => {
  const saved = [];
  const store = { create: async proposal => {
    saved.push(proposal);
    return { id: "approval-" + saved.length, action: proposal.action, target: proposal.target, status: "proposed" };
  }};
  const result = await persistPendingActions([
    { action: "search_web", target: "find official documentation", text: "query" },
    { action: "open_url", target: "https://example.com", text: "", subject: "" }
  ], store);
  assert.equal(result.approvalPersistenceError, null);
  assert.equal(result.approvalRecords.length, 2);
  assert.equal(saved[0].action, "search_web");
  assert.deepEqual(saved[0].payload, { text: "query", subject: "" });
  assert.equal(result.approvalRecords[0].status, "proposed");
});

test("agent action proposal persistence reports a storage failure honestly", async () => {
  const result = await persistPendingActions([
    { action: "search_web", target: "find official documentation" }
  ], { create: async () => { throw new Error("database unavailable"); } });
  assert.equal(result.approvalRecords.length, 0);
  assert.match(result.approvalPersistenceError, /database unavailable/);
});

test("empty agent action proposals do not require a database", async () => {
  const result = await persistPendingActions([], null);
  assert.deepEqual(result, { approvalRecords: [], approvalPersistenceError: null });
});
