const test = require("node:test");
const assert = require("node:assert/strict");

// This route must work without any Gemini or TinyFish call when rejecting
// missing credentials or incomplete input.
process.env.NEXORA_TASK_API_KEY = "browser-route-test-key";
delete process.env.TINYFISH_API_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.GOOGLE_API_KEY;

const { app } = require("./server");
const server = app.listen(0, "127.0.0.1");
const baseUrl = new Promise(resolve => {
  server.once("listening", () => resolve("http://127.0.0.1:" + server.address().port));
});

test.after(async () => {
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

async function post(path, body, token = "browser-route-test-key") {
  const base = await baseUrl;
  return fetch(base + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: "Bearer " + token } : {})
    },
    body: JSON.stringify(body)
  });
}

test("direct browser route rejects missing task API credentials", async () => {
  const response = await post("/agent/browser/run", { url: "https://example.com", goal: "Read the home page" }, "wrong-key");
  assert.equal(response.status, 401);
  const payload = await response.json();
  assert.equal(payload.success, false);
});

test("direct browser route requires both a URL and a goal", async () => {
  const response = await post("/agent/browser/run", { url: "https://example.com" });
  assert.equal(response.status, 400);
  const payload = await response.json();
  assert.match(payload.error, /URL and a clear browser task goal/);
});

test("direct browser route does not depend on Gemini and keeps paid TinyFish disabled by default", async () => {
  const response = await post("/agent/browser/run", { url: "https://example.com", goal: "Read the public home page" });
  assert.equal(response.status, 503);
  const payload = await response.json();
  assert.equal(payload.success, false);
  assert.match(payload.error, /Paid TinyFish automation is disabled/);
});

test("browser approval gate pauses payment and deletion actions across languages", () => {
  const { getBrowserApprovalRequirement } = require("./server");
  const cases = [
    ["Pay ₹500 on the checkout page", "financial_transaction"],
    ["ડેટા ડિલીટ કરી નાખો", "data_deletion"],
    ["पैसे भेज दो", "financial_transaction"],
    ["删除账户", "data_deletion"],
    ["pagar la factura", "financial_transaction"],
    ["borrar la cuenta", "data_deletion"]
  ];
  for (const [goal, reason] of cases) {
    const result = getBrowserApprovalRequirement(goal);
    assert.equal(result.required, true, goal);
    assert.equal(result.reason, reason, goal);
  }
});

test("browser approval gate allows ordinary read-only public research", () => {
  const { getBrowserApprovalRequirement } = require("./server");
  const result = getBrowserApprovalRequirement("Open the public homepage and summarize its product categories.");
  assert.deepEqual(result, { required: false, reason: null });
});
