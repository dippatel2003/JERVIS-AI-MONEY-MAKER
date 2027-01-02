const test = require("node:test");
const assert = require("node:assert/strict");
const {
  calculateExpression,
  evaluateTaskPolicy,
  evaluateEarningOpportunity
} = require("../backend/server");

test("Gemini transient overloads are retried and recover", async () => {
  const { generateContentWithRetry } = require("../backend/server");
  let attempts = 0;
  const result = await generateContentWithRetry(async () => {
    attempts += 1;
    if (attempts < 3) {
      const error = new Error("model temporarily experiencing high demand");
      error.status = 503;
      throw error;
    }
    return { ok: true };
  }, { maxAttempts: 3, wait: async () => {} });
  assert.deepEqual(result, { ok: true });
  assert.equal(attempts, 3);
});

test("Gemini retry wrapper does not retry permanent client errors", async () => {
  const { generateContentWithRetry } = require("../backend/server");
  let attempts = 0;
  await assert.rejects(() => generateContentWithRetry(async () => {
    attempts += 1;
    const error = new Error("bad request");
    error.status = 400;
    throw error;
  }, { maxAttempts: 4, wait: async () => {} }), /bad request/);
  assert.equal(attempts, 1);
});

test("Gemini per-minute throttling is retried and can recover", async () => {
  const { generateContentWithRetry } = require("../backend/server");
  let attempts = 0;
  let waits = 0;
  const result = await generateContentWithRetry(async () => {
    attempts += 1;
    if (attempts === 1) {
      const error = new Error("Quota exceeded for metric: generate_content_free_tier_requests, limit: 15, description: Generate content requests per minute limit exceeded");
      error.status = 429;
      throw error;
    }
    return { ok: true };
  }, { maxAttempts: 2, wait: async () => { waits += 1; } });
  assert.deepEqual(result, { ok: true });
  assert.equal(attempts, 2);
  assert.equal(waits, 1);
});

test("research provider quota and rate limits trigger the safe browser fallback", () => {
  const { isResearchProviderUnavailable } = require("../backend/server");
  assert.equal(isResearchProviderUnavailable("Web research unavailable (429): quota exceeded"), true);
  assert.equal(isResearchProviderUnavailable("HTTP 429 from provider"), true);
  assert.equal(isResearchProviderUnavailable("provider rate limit reached"), true);
  assert.equal(isResearchProviderUnavailable("resource exhausted"), true);
  assert.equal(isResearchProviderUnavailable("temporary DNS lookup failure"), false);
});

test("Gemini daily quota exhaustion fails immediately without retrying", async () => {
  const { generateContentWithRetry } = require("../backend/server");
  let attempts = 0;
  let waits = 0;
  await assert.rejects(() => generateContentWithRetry(async () => {
    attempts += 1;
    const error = new Error("Quota exceeded for metric: generate_content_free_tier_requests, limit: 500, description: Generate content requests per day limit exceed");
    error.status = 429;
    throw error;
  }, { maxAttempts: 4, wait: async () => { waits += 1; } }), /Quota exceeded/i);
  assert.equal(attempts, 1);
  assert.equal(waits, 0);
});

test("calculator handles arithmetic and precedence", () => {
  assert.equal(calculateExpression("(1250*18)/100"), 225);
  assert.equal(calculateExpression("2^3^2"), 512);
});

test("calculator rejects unsafe or invalid expressions", () => {
  assert.throws(() => calculateExpression("process.exit()"));
  assert.throws(() => calculateExpression("1/0"));
});

test("calculator bounds expression size and parser complexity", () => {
  assert.throws(() => calculateExpression("1".repeat(257)), /too long/i);
  assert.throws(() => calculateExpression("1+".repeat(64) + "1"), /too complex/i);
});

test("task policy requires explicit AI permission evidence", () => {
  const result = evaluateTaskPolicy({
    taskInstructions: "Annotate text according to the project guide.",
    permissionEvidence: "AI assistance is expressly permitted for this task.",
    indiaEligibilityEvidence: "Applicants based in India may apply."
  });
  assert.equal(result.explicitAiAutomationPermissionFound, true);
  assert.equal(result.safeToSubmit, false);
  assert.equal(result.indiaEligibility, "evidence_provided_not_independently_verified");
});

test("task policy rejects CAPTCHA and fake engagement tasks", () => {
  const result = evaluateTaskPolicy({
    taskInstructions: "Solve CAPTCHA and post fake reviews.",
    permissionEvidence: "AI tools are allowed."
  });
  assert.equal(result.decision, "reject");
  assert.equal(result.prohibitedRequirementFound, true);
});

test("earning evaluator holds incomplete evidence", () => {
  const result = evaluateEarningOpportunity({
    taskInstructions: "Summarize public product manuals.",
    aiPermissionEvidence: "AI assistance is explicitly permitted."
  });
  assert.equal(result.decision, "insufficient_evidence_do_not_accept");
  assert.equal(result.safeToAcceptOrSubmit, false);
});

test("earning evaluator only returns review candidate when all evidence gates pass", () => {
  const result = evaluateEarningOpportunity({
    taskInstructions: "Summarize public product manuals.",
    aiPermissionEvidence: "AI assistance is explicitly permitted for this task.",
    indiaEligibilityEvidence: "Applicants residing in India are eligible.",
    payoutEvidence: "Payment is made weekly via PayPal at the rate shown per task.",
    withdrawalEvidence: "Minimum withdrawal is 10 USD."
  });
  assert.equal(result.decision, "candidate_for_human_review_only");
  assert.equal(result.safeToAcceptOrSubmit, false);
});

test("earning evaluator rejects human-only instructions even if AI permission text is supplied", () => {
  const result = evaluateEarningOpportunity({
    taskInstructions: "This is a human-only task; the contributor must personally perform it.",
    aiPermissionEvidence: "AI assistance is permitted.",
    indiaEligibilityEvidence: "India eligible.",
    payoutEvidence: "Weekly payout.",
    withdrawalEvidence: "Minimum withdrawal 5 USD."
  });
  assert.equal(result.decision, "reject");
  assert.equal(result.safeToAcceptOrSubmit, false);
});

test("web research intent is detected for online opportunity and market research", () => {
  const { needsWebResearch } = require("../backend/server");
  assert.equal(needsWebResearch("Find current genuine earning opportunities in India"), true);
  assert.equal(needsWebResearch("Research online competitors and suppliers"), true);
  assert.equal(needsWebResearch("Calculate 19 * 23"), false);
});

test("web research intent is detected in Gujarati and Hindi", () => {
  const { needsWebResearch } = require("../backend/server");
  assert.equal(needsWebResearch("ગુજરાતમાં કમાણીની તક શોધી આપ"), true);
  assert.equal(needsWebResearch("વેબ પર શોધ કરીને તાજી માહિતી આપ"), true);
  assert.equal(needsWebResearch("મને ઓનલાઇન કામ અને કમાણીના રસ્તા શોધી આપ"), true);
  assert.equal(needsWebResearch("भारत में ऑनलाइन नौकरी के अवसर खोजो"), true);
  assert.equal(needsWebResearch("ऑनलाइन काम और कमाई के तरीके बताओ"), true);
  assert.equal(needsWebResearch("Calculate 250 + 75"), false);
});


test("phone actions are proposals and require Android confirmation", () => {
  const { runAgentTool } = require("../backend/server");
  const proposal = runAgentTool("request_phone_action", {
    action: "open_app",
    target: "gmail"
  });
  assert.equal(proposal.pendingConfirmation, true);
  assert.equal(proposal.action, "open_app");
  assert.match(proposal.message, /user confirmation/i);
});

test("phone action rejects apps outside the allowlist", () => {
  const { runAgentTool } = require("../backend/server");
  assert.throws(
    () => runAgentTool("request_phone_action", { action: "open_app", target: "banking-app" }),
    /allowlist/i
  );
});

test("phone action rejects unsafe URL schemes", () => {
  const { runAgentTool } = require("../backend/server");
  assert.throws(
    () => runAgentTool("request_phone_action", { action: "open_url", target: "javascript:alert(1)" }),
    /http\/https/i
  );
});

test("phone action rejects invalid SMS recipients and empty messages", () => {
  const { runAgentTool } = require("../backend/server");
  assert.throws(
    () => runAgentTool("request_phone_action", { action: "prepare_sms", target: "123", text: "" }),
    /valid phone number/i
  );
});

test("metered TinyFish automation is disabled unless explicitly enabled server-side", () => {
  const { isTinyFishSpendingEnabled } = require("../backend/server");
  assert.equal(isTinyFishSpendingEnabled({}), false);
  assert.equal(isTinyFishSpendingEnabled({ TINYFISH_SPENDING_ENABLED: "false" }), false);
  assert.equal(isTinyFishSpendingEnabled({ TINYFISH_SPENDING_ENABLED: "true" }), true);
});

test("queued browser approval authorizes only the classified financial or deletion action", () => {
  const { getBrowserApprovalRequirement } = require("../backend/server");
  const source = require("node:fs").readFileSync(require.resolve("../backend/server"), "utf8");
  assert.equal(getBrowserApprovalRequirement("Pay the invoice using UPI").reason, "financial_transaction");
  assert.equal(getBrowserApprovalRequirement("Delete the customer account").reason, "data_deletion");
  assert.match(source, /approvalGranted:\s*Boolean\(\s*browserTask\.approvalReason\s*&&\s*task\.approvalStatus\s*===\s*"approved"\s*\)/);
  assert.match(source, /encodeQueuedBrowserTask\(parsed\.href, goal, browserApproval\.reason\)/);
});

test("unit conversion rejects incompatible dimensions", () => {
  const { runAgentTool } = require("../backend/server");
  assert.throws(
    () => runAgentTool("convert_units", { value: 2, from: "kg", to: "km" }),
    /incompatible units/i
  );
  assert.equal(runAgentTool("convert_units", { value: 1, from: "km", to: "m" }).result, 1000);
});


test("HTTP API returns clear client errors for malformed and oversized JSON", async () => {
  const { app } = require("../backend/server");
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const address = server.address();
    const base = `http://127.0.0.1:${address.port}`;

    const malformed = await fetch(`${base}/task`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not-json"
    });
    assert.equal(malformed.status, 400);
    assert.match((await malformed.json()).error, /invalid json/i);

    const oversized = await fetch(`${base}/task`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task: "x".repeat(1_050_000) })
    });
    assert.equal(oversized.status, 413);
    assert.match((await oversized.json()).error, /too large|too long/i);

    const missingTask = await fetch(`${base}/task`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})
    });
    assert.equal(missingTask.status, 400);
    assert.match((await missingTask.json()).error, /enter a task/i);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});


test("health endpoint reports service status without exposing secrets", async () => {
  const { app } = require("../backend/server");
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const response = await fetch(`http://127.0.0.1:${server.address().port}/health`);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.status, "ok");
    assert.equal(typeof body.aiConfigured, "boolean");
    assert.equal(Object.hasOwn(body, "apiKey"), false);
    assert.equal(Object.hasOwn(body, "GEMINI_API_KEY"), false);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test("AI request rate limit blocks the 31st request in one minute", async () => {
  const { app } = require("../backend/server");
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const url = `http://127.0.0.1:${server.address().port}/task`;
    const headers = {
      "Content-Type": "application/json",
      "X-Forwarded-For": "198.51.100.77"
    };
    for (let i = 0; i < 30; i++) {
      const response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({})
      });
      assert.equal(response.status, 400);
    }
    const limited = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({})
    });
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get("retry-after")) >= 1);
    assert.match((await limited.json()).error, /too many ai requests/i);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});


test("grounded web research rejects answers without verifiable source URLs", async () => {
  const { groundedWebResearch } = require("../backend/server");
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    json: async () => ({
      candidates: [{
        content: { parts: [{ text: "An answer without sources." }] },
        groundingMetadata: { groundingChunks: [], webSearchQueries: ["example query"] }
      }]
    })
  });
  try {
    await assert.rejects(
      () => groundedWebResearch("Find current information."),
      /no verifiable sources/i
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test("research source normalization allows only safe unique HTTP(S) URLs", () => {
  const { normalizeResearchSources } = require("../backend/server");
  const sources = normalizeResearchSources([
    { web: { title: "Official", uri: "https://example.com/policy" } },
    { web: { title: "Duplicate", uri: "https://example.com/policy" } },
    { web: { title: "Unsafe scheme", uri: "javascript:alert(1)" } },
    { web: { title: "Credentials", uri: "https://user:pass@example.com/" } },
    { web: { title: "Invalid", uri: "not a URL" } },
    { web: { title: "HTTP allowed", uri: "http://example.org/info" } }
  ]);
  assert.deepEqual(sources, [
    { title: "Official", url: "https://example.com/policy" },
    { title: "HTTP allowed", url: "http://example.org/info" }
  ]);
});

test("research source normalization caps output and title length", () => {
  const { normalizeResearchSources } = require("../backend/server");
  const chunks = Array.from({ length: 25 }, (_, i) => ({
    web: { title: "T".repeat(400), uri: "https://example.com/" + i }
  }));
  const sources = normalizeResearchSources(chunks);
  assert.equal(sources.length, 20);
  assert.equal(sources[0].title.length, 300);
});


test("task policy rejects negated AI permission evidence", () => {
  const { evaluateTaskPolicy } = require("../backend/server");
  const result = evaluateTaskPolicy({
    taskInstructions: "Complete the assigned task.",
    permissionEvidence: "AI assistance is not permitted for this task."
  });
  assert.equal(result.explicitAiAutomationPermissionFound, false);
  assert.equal(result.prohibitedRequirementFound, true);
  assert.equal(result.decision, "reject");
});

test("earning evaluator rejects negated AI permission evidence", () => {
  const result = evaluateEarningOpportunity({
    taskInstructions: "Summarize public product manuals.",
    aiPermissionEvidence: "AI tools are not allowed for this task.",
    indiaEligibilityEvidence: "Applicants residing in India are eligible.",
    payoutEvidence: "Payment is made weekly.",
    withdrawalEvidence: "Minimum withdrawal is 10 USD."
  });
  assert.equal(result.checks.explicitTaskSpecificAiPermission, false);
  assert.equal(result.checks.disallowedRequirementFound, true);
  assert.equal(result.decision, "reject");
});


test("task policy rejects AI bans in task instructions even if permission evidence conflicts", () => {
  const result = evaluateTaskPolicy({
    taskInstructions: "AI tools are not allowed. Complete the task manually.",
    permissionEvidence: "AI assistance is expressly permitted for this task."
  });
  assert.equal(result.explicitAiAutomationPermissionFound, true);
  assert.equal(result.prohibitedRequirementFound, true);
  assert.equal(result.decision, "reject");
});

test("earning evaluator rejects AI bans in task instructions despite positive permission evidence", () => {
  const result = evaluateEarningOpportunity({
    taskInstructions: "AI tools are not allowed. Complete the task manually.",
    aiPermissionEvidence: "AI assistance is expressly permitted for this task.",
    indiaEligibilityEvidence: "Applicants residing in India are eligible.",
    payoutEvidence: "Payment is made weekly.",
    withdrawalEvidence: "Minimum withdrawal is 10 USD."
  });
  assert.equal(result.checks.disallowedRequirementFound, true);
  assert.equal(result.decision, "reject");
});


test("agent exposes the authorized TinyFish browser tool with required URL and goal", () => {
  const { AGENT_TOOLS } = require("./server");
  const declarations = AGENT_TOOLS.flatMap(group => group.functionDeclarations || []);
  const tool = declarations.find(item => item.name === "tinyfish_browser_automation");
  assert.ok(tool, "TinyFish must be available to the model when configured");
  assert.deepEqual(tool.parameters.required, ["url", "goal"]);
  assert.equal(tool.parameters.properties.url.type, "STRING");
  assert.equal(tool.parameters.properties.goal.type, "STRING");
  assert.match(tool.description, /routine login/i);
  assert.match(tool.description, /form submission/i);
  assert.match(tool.description, /explicit user approval/i);
});



test("failed or unfinished TinyFish browser runs are not reported as successful execution", () => {
  const { isSuccessfulAgentToolResult } = require("./server");
  assert.equal(isSuccessfulAgentToolResult("tinyfish_browser_automation", { status: "FAILED", goalAchieved: false }), false);
  assert.equal(isSuccessfulAgentToolResult("tinyfish_browser_automation", { status: "RUNNING", goalAchieved: false }), false);
  assert.equal(isSuccessfulAgentToolResult("tinyfish_browser_automation", { status: "COMPLETED", goalAchieved: false }), false);
  assert.equal(isSuccessfulAgentToolResult("tinyfish_browser_automation", { status: "COMPLETED", goalAchieved: true }), true);
  assert.equal(isSuccessfulAgentToolResult("calculate", { result: 42 }), true);
});

test("TinyFish browser target filter blocks private, reserved and local hosts", () => {
  const { isBlockedBrowserHost } = require("../backend/server");
  const blocked = [
    "localhost", "api.localhost", "router.local", "service.internal",
    "test.example.test", "metadata.google.internal", "home.home.arpa",
    "0.1.2.3", "10.0.0.1", "100.64.0.1", "127.0.0.1",
    "169.254.169.254", "172.16.0.1", "172.31.255.255",
    "192.0.0.8", "192.0.2.1", "192.88.99.1", "192.168.1.1",
    "198.18.0.1", "198.19.255.254", "198.51.100.1",
    "203.0.113.1", "224.0.0.1", "255.255.255.255",
    "::", "::1", "[fe80::1]", "fd00::1", "::ffff:127.0.0.1"
  ];
  for (const host of blocked) {
    assert.equal(isBlockedBrowserHost(host), true, host + " should be blocked");
  }
  assert.equal(isBlockedBrowserHost("8.8.8.8"), false);
  assert.equal(isBlockedBrowserHost("example.com"), false);
});

test("TinyFish browser permits routine authorized actions and pauses financial/deletion actions for approval", () => {
  const { getBrowserApprovalRequirement } = require("../backend/server");
  for (const goal of [
    "Log in to my account and read the dashboard.",
    "Create an account using the details I provided.",
    "Fill in and submit the application form.",
    "Send an email to the supplier.",
    "Change my account profile details."
  ]) assert.deepEqual(getBrowserApprovalRequirement(goal), { required: false, reason: null }, goal);
  for (const goal of [
    "Pay the invoice using UPI.",
    "Purchase the selected item and complete checkout.",
    "Accept and receive the payout into my wallet.",
    "Transfer funds to the supplier.",
    "Make a bank transfer to the supplier.",
    "Initiate a wire transfer to the vendor.",
    "Send ₹500 to the vendor.",
    "Place an order for the selected item.",
    "Upgrade to the paid Pro plan.",
    "Close my account permanently.",
    "Delete the old account and its data.",
    "મારા એકાઉન્ટનો ડેટા કાઢી નાખો.",
    "મેસેજ ડિલીટ કરી દો.",
    "પૈસા સપ્લાયરને મોકલો.",
    "UPI દ્વારા ચુકવણી કરો.",
    "મને મળેલી રકમ સ્વીકારી લો.",
    "पुराना अकाउंट और उसका डेटा हटा दो।",
    "विक्रेता को पैसे भेज दो।",
    "UPI से भुगतान कर दो।",
    "मेरे वॉलेट में आई रकम स्वीकार करो।"
  ]) assert.equal(getBrowserApprovalRequirement(goal).required, true, goal);
  assert.deepEqual(getBrowserApprovalRequirement("Read the public pricing page and summarize the plans."), { required: false, reason: null });
});

test("TinyFish target validation rejects DNS names resolving to private or reserved IPv4 addresses", async () => {
  const { isBlockedBrowserTarget } = require("../backend/server");
  const privateLookup = async () => [{ address: "10.2.3.4", family: 4 }];
  const mixedLookup = async () => [
    { address: "93.184.216.34", family: 4 },
    { address: "127.0.0.1", family: 4 }
  ];
  assert.equal(await isBlockedBrowserTarget("private.example", privateLookup), true);
  assert.equal(await isBlockedBrowserTarget("mixed.example", mixedLookup), true);
});

test("TinyFish target validation allows public IPv4 DNS and blocks unresolved hosts", async () => {
  const { isBlockedBrowserTarget } = require("../backend/server");
  const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];
  const emptyLookup = async () => [];
  const failedLookup = async () => { throw new Error("DNS unavailable"); };
  assert.equal(await isBlockedBrowserTarget("public.example", publicLookup), false);
  assert.equal(await isBlockedBrowserTarget("empty.example", emptyLookup), true);
  assert.equal(await isBlockedBrowserTarget("failed.example", failedLookup), true);
});

test("TinyFish target validation allows public IPv6 and mixed public DNS answers", async () => {
  const { isBlockedBrowserTarget, isBlockedBrowserHost } = require("../backend/server");
  const ipv6OnlyLookup = async (_host, options) => {
    assert.equal(options.all, true);
    assert.equal(Object.hasOwn(options, "family"), false);
    return [{ address: "2001:4860:4860::8888", family: 6 }];
  };
  const mixedLookup = async () => [
    { address: "93.184.216.34", family: 4 },
    { address: "2001:4860:4860::8888", family: 6 }
  ];
  assert.equal(isBlockedBrowserHost("2001:4860:4860::8888"), false);
  assert.equal(await isBlockedBrowserTarget("ipv6-only.example", ipv6OnlyLookup), false);
  assert.equal(await isBlockedBrowserTarget("mixed.example", mixedLookup), false);
});

test("TinyFish browser target filter blocks special-use IPv6 ranges", () => {
  const { isBlockedBrowserHost } = require("../backend/server");
  const blocked = [
    "::", "::1", "fe80::1", "fd00::1", "ff02::1",
    "2001:db8::1", "2001:0::1", "2002::1",
    "::ffff:127.0.0.1", "::ffff:10.0.0.1"
  ];
  for (const host of blocked) {
    assert.equal(isBlockedBrowserHost(host), true, host + " should be blocked");
  }
  assert.equal(isBlockedBrowserHost("2001:4860:4860::8888"), false);
  assert.equal(isBlockedBrowserHost("2606:4700:4700::1111"), false);
});

test("multi-step agent run has a independent rate limit of thirty per minute", async () => {
  const { app } = require("../backend/server");
  const previousTaskKey = process.env.TASK_API_KEY;
  const previousNexoraKey = process.env.NEXORA_TASK_API_KEY;
  process.env.TASK_API_KEY = "nexora-test-only-key";
  delete process.env.NEXORA_TASK_API_KEY;
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const url = `http://127.0.0.1:${server.address().port}/agent/run`;
    const headers = {
      "Content-Type": "application/json",
      "Authorization": "Bearer nexora-test-only-key",
      "X-Forwarded-For": "198.51.100.88"
    };
    for (let i = 0; i < 30; i++) {
      const response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({})
      });
      assert.equal(response.status, 400);
    }
    const limited = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({})
    });
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get("retry-after")) >= 1);
    assert.match((await limited.json()).error, /too many agent runs/i);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (previousTaskKey === undefined) delete process.env.TASK_API_KEY;
    else process.env.TASK_API_KEY = previousTaskKey;
    if (previousNexoraKey === undefined) delete process.env.NEXORA_TASK_API_KEY;
    else process.env.NEXORA_TASK_API_KEY = previousNexoraKey;
  }
});


test("rate limiter caps bucket memory and evicts the oldest entry", () => {
  const { createRateLimiter } = require("../backend/server");
  const buckets = new Map();
  const now = Date.now();
  for (let i = 0; i < 10000; i++) {
    buckets.set("ip-" + i, { startedAt: now, count: 1 });
  }
  const limiter = createRateLimiter(buckets, 30, "limited");
  let continued = false;
  limiter(
    { ip: "new-ip", socket: { remoteAddress: "127.0.0.1" } },
    { set() {}, status() { return this; }, json() { return this; } },
    () => { continued = true; }
  );
  assert.equal(continued, true);
  assert.equal(buckets.size, 10000);
  assert.equal(buckets.has("ip-0"), false);
  assert.equal(buckets.has("new-ip"), true);
});

test("multi-step agent run rejects missing task API credentials before AI execution", async () => {
  const { app } = require("../backend/server");
  const previous = process.env.TASK_API_KEY;
  const previousNexora = process.env.NEXORA_TASK_API_KEY;
  process.env.TASK_API_KEY = "nexora-test-only-key";
  delete process.env.NEXORA_TASK_API_KEY;
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const response = await fetch(`http://127.0.0.1:${server.address().port}/agent/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task: "Run an external browser action." })
    });
    assert.equal(response.status, 401);
    assert.match((await response.json()).error, /invalid task api credentials/i);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (previous === undefined) delete process.env.TASK_API_KEY;
    else process.env.TASK_API_KEY = previous;
    if (previousNexora === undefined) delete process.env.NEXORA_TASK_API_KEY;
    else process.env.NEXORA_TASK_API_KEY = previousNexora;
  }
});

// Approval endpoints must reject requests without the configured task API credential.
test("approval and rejection HTTP routes require task API authentication", async () => {
  const { app } = require("../backend/server");
  const previous = process.env.TASK_API_KEY;
  const previousNexora = process.env.NEXORA_TASK_API_KEY;
  process.env.TASK_API_KEY = "nexora-test-only-key";
  delete process.env.NEXORA_TASK_API_KEY;
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const action of ["approve", "reject"]) {
      const response = await fetch(`${base}/agent/tasks/00000000-0000-4000-8000-000000000001/${action}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": action === "approve" ? "198.51.100.91" : "198.51.100.92"
        },
        body: "{}"
      });
      assert.equal(response.status, 401, action + " route must reject missing credentials");
      assert.match((await response.json()).error, /invalid task api credentials/i);
    }
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (previous === undefined) delete process.env.TASK_API_KEY;
    else process.env.TASK_API_KEY = previous;
    if (previousNexora === undefined) delete process.env.NEXORA_TASK_API_KEY;
    else process.env.NEXORA_TASK_API_KEY = previousNexora;
  }
});


test("voice transcription accepts supported audio formats and valid base64", () => {
  const { validateAudioPayload } = require("../backend/server");
  const result = validateAudioPayload(Buffer.from("hello audio").toString("base64"), "audio/webm;codecs=opus");
  assert.equal(result.valid, true);
  assert.equal(result.mimeType, "audio/webm");
  assert.equal(result.sizeBytes, 11);
});

test("voice transcription rejects missing, malformed, and unsupported audio", () => {
  const { validateAudioPayload } = require("../backend/server");
  assert.equal(validateAudioPayload("", "audio/webm").valid, false);
  assert.match(validateAudioPayload("not base64!", "audio/webm").error, /valid base64/i);
  assert.match(validateAudioPayload(Buffer.from("x").toString("base64"), "application/pdf").error, /unsupported audio/i);
});

test("voice transcription rejects audio larger than 8 MB", () => {
  const { validateAudioPayload } = require("../backend/server");
  const oversized = "A".repeat(Math.ceil((8 * 1024 * 1024) * 4 / 3) + 8);
  assert.match(validateAudioPayload(oversized, "audio/webm").error, /maximum size is 8 MB/i);
});

test("voice transcription HTTP endpoint validates requests before calling Gemini", async () => {
  const { app } = require("../backend/server");
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    const response = await fetch(`${base}/voice/transcribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": "198.51.100.171" },
      body: JSON.stringify({ audioBase64: "not base64!", mimeType: "audio/webm" })
    });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /valid base64/i);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});


test("TinyFish completed runs with explicit failure payloads are never reported as success", () => {
  const { isSuccessfulAgentToolResult } = require("./server");
  const failures = [
    { status: "COMPLETED", goalAchieved: true, result: { success: false } },
    { status: "COMPLETED", goalAchieved: true, result: { ok: false } },
    { status: "COMPLETED", goalAchieved: true, result: { completed: false } },
    { status: "COMPLETED", goalAchieved: true, result: { status: "failed" } },
    { status: "COMPLETED", goalAchieved: true, result: { status: "error" } },
    { status: "COMPLETED", goalAchieved: true, result: { error: "form submission rejected" } }
  ];
  for (const output of failures) {
    assert.equal(isSuccessfulAgentToolResult("tinyfish_browser_automation", output), false);
  }
  assert.equal(isSuccessfulAgentToolResult("tinyfish_browser_automation", {
    status: "COMPLETED", goalAchieved: true, result: { success: true, status: "success" }
  }), true);
});


test("TinyFish approval guard pauses high-signal financial and deletion actions in additional languages", () => {
  const { getBrowserApprovalRequirement } = require("../backend/server");
  for (const goal of [
    "Pagar la factura con tarjeta.",
    "Envoyer de l'argent au fournisseur.",
    "Bitte Geld überweisen.",
    "Effettuare un bonifico al venditore.",
    "请转账给供应商并付款。",
    "銀行振込で支払いをする。",
    "Перевести деньги поставщику.",
    "إرسال أموال إلى المورد."
  ]) {
    assert.equal(getBrowserApprovalRequirement(goal).required, true, goal);
    assert.equal(getBrowserApprovalRequirement(goal).reason, "financial_transaction", goal);
  }
  for (const goal of [
    "Borrar los datos de la cuenta.",
    "Supprimer le compte et ses données.",
    "Konto löschen.",
    "Eliminar a conta antiga.",
    "删除账户数据。",
    "アカウントを削除する。",
    "Удалить аккаунт.",
    "حذف الحساب."
  ]) {
    assert.equal(getBrowserApprovalRequirement(goal).required, true, goal);
    assert.equal(getBrowserApprovalRequirement(goal).reason, "data_deletion", goal);
  }
});


test("AI provider fallback order includes every configured independent provider", () => {
  const { getAiProviderOrder, getConfiguredAiProviders, isGeminiFallbackEnabled } = require("../backend/server");
  const env = {
    GROQ_API_KEY: "test", OPENROUTER_API_KEY: "test", CLOUDFLARE_API_TOKEN: "test",
    CLOUDFLARE_ACCOUNT_ID: "account", COHERE_API_KEY: "test", NVIDIA_API_KEY: "test",
    MISTRAL_API_KEY: "test", SAMBANOVA_API_KEY: "test", CEREBRAS_API_KEY: "test",
    GEMINI_API_KEY: "test", ZAI_API_KEY: "test", DEEPSEEK_API_KEY: "test",
    DEEPINFRA_API_KEY: "test", TOGETHER_API_KEY: "test", HF_TOKEN: "test", SILICONFLOW_API_KEY: "test",
    NEXORA_PAID_AI_PROVIDERS_ENABLED: "true"
  };
  assert.deepEqual(getAiProviderOrder(env), [
    "groq", "cloudflare", "cohere", "nvidia", "openrouter", "mistral", "sambanova", "cerebras",
    "zai", "deepseek", "deepinfra", "together", "huggingface", "siliconflow"
  ]);
  assert.equal(isGeminiFallbackEnabled(env), true);
  assert.deepEqual(getConfiguredAiProviders(env), [...getAiProviderOrder(env), "gemini"]);
});

test("Gemini is retained as final fallback after all alternative providers", () => {
  const { getConfiguredAiProviders, isGeminiFallbackEnabled } = require("../backend/server");
  const env = { GEMINI_API_KEY: "test", GROQ_API_KEY: "test", OPENROUTER_API_KEY: "test" };
  assert.equal(isGeminiFallbackEnabled(env), true);
  assert.deepEqual(getConfiguredAiProviders(env), ["groq", "openrouter", "gemini"]);
});

test("Gemini can be explicitly retained as a fallback after other providers are configured", () => {
  const { getConfiguredAiProviders, isGeminiFallbackEnabled } = require("../backend/server");
  const env = { GEMINI_API_KEY: "test", GROQ_API_KEY: "test", GEMINI_FALLBACK: "true" };
  assert.equal(isGeminiFallbackEnabled(env), true);
  assert.deepEqual(getConfiguredAiProviders(env), ["groq", "gemini"]);
});

test("Gemini fallback can be explicitly disabled", () => {
  const { getConfiguredAiProviders, isGeminiFallbackEnabled } = require("../backend/server");
  const env = { GEMINI_API_KEY: "test", GROQ_API_KEY: "test", GEMINI_FALLBACK: "false" };
  assert.equal(isGeminiFallbackEnabled(env), false);
  assert.deepEqual(getConfiguredAiProviders(env), ["groq"]);
});


test("paid AI providers stay disabled unless explicitly enabled", () => {
  const { getAiProviderOrder, isPaidAiProvidersEnabled } = require("../backend/server");
  const env = { GROQ_API_KEY: "free-key", DEEPSEEK_API_KEY: "paid-key", DEEPINFRA_API_KEY: "paid-key", TOGETHER_API_KEY: "paid-key", HF_TOKEN: "paid-key", SILICONFLOW_API_KEY: "paid-key" };
  assert.equal(isPaidAiProvidersEnabled(env), false);
  assert.deepEqual(getAiProviderOrder(env), ["groq"]);
  env.NEXORA_PAID_AI_PROVIDERS_ENABLED = "true";
  assert.equal(isPaidAiProvidersEnabled(env), true);
  assert.deepEqual(getAiProviderOrder(env), ["groq", "deepseek", "deepinfra", "together", "huggingface", "siliconflow"]);
});

test("Z.AI provider is included when its API key is configured", () => {
  const { getAiProviderOrder } = require("../backend/server");
  assert.deepEqual(getAiProviderOrder({ ZAI_API_KEY: "test" }), ["zai"]);
});
