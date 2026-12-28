const test = require("node:test");
const assert = require("node:assert/strict");
const {
  calculateExpression,
  evaluateTaskPolicy,
  evaluateEarningOpportunity
} = require("../backend/server");

test("calculator handles arithmetic and precedence", () => {
  assert.equal(calculateExpression("(1250*18)/100"), 225);
  assert.equal(calculateExpression("2^3^2"), 512);
});

test("calculator rejects unsafe or invalid expressions", () => {
  assert.throws(() => calculateExpression("process.exit()"));
  assert.throws(() => calculateExpression("1/0"));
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
