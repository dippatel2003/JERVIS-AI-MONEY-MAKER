const PREFIX = "NEXORA_BROWSER_TASK:";

function encodeQueuedBrowserTask(url, goal, approvalReason = null) {
  const payload = { url: String(url || "").trim(), goal: String(goal || "").trim() };
  if (["financial_transaction", "data_deletion"].includes(approvalReason)) {
    payload.approvalReason = approvalReason;
  }
  return PREFIX + JSON.stringify(payload);
}

function decodeQueuedBrowserTask(taskText) {
  const text = String(taskText || "");
  if (!text.startsWith(PREFIX)) return null;
  let payload;
  try {
    payload = JSON.parse(text.slice(PREFIX.length));
  } catch (_error) {
    throw new Error("Stored browser task payload is invalid.");
  }
  if (!payload || typeof payload.url !== "string" || !payload.url ||
      typeof payload.goal !== "string" || !payload.goal) {
    throw new Error("Stored browser task payload is incomplete.");
  }
  const result = { url: payload.url, goal: payload.goal };
  if (["financial_transaction", "data_deletion"].includes(payload.approvalReason)) {
    result.approvalReason = payload.approvalReason;
  }
  return result;
}

function createQueuedTaskExecutor(options = {}) {
  if (typeof options.browser !== "function" || typeof options.ai !== "function") {
    throw new Error("Browser and AI task executors are required.");
  }
  return async function executeQueuedTask(task) {
    const browserTask = decodeQueuedBrowserTask(task && task.task);
    if (browserTask) return options.browser(browserTask, task);
    return options.ai(task);
  };
}

module.exports = { PREFIX, encodeQueuedBrowserTask, decodeQueuedBrowserTask, createQueuedTaskExecutor };
