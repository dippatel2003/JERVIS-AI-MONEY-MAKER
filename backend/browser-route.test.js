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

test("direct browser route does not depend on Gemini and reports missing TinyFish configuration", async () => {
  const response = await post("/agent/browser/run", { url: "https://example.com", goal: "Read the public home page" });
  assert.equal(response.status, 503);
  const payload = await response.json();
  assert.equal(payload.success, false);
  assert.match(payload.error, /TinyFish browser automation is not configured/);
});
