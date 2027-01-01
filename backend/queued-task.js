const PREFIX = "NEXORA_BROWSER_TASK:";

function encodeQueuedBrowserTask(url, goal) {
  return PREFIX + JSON.stringify({ url: String(url || "").trim(), goal: String(goal || "").trim() });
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
  return { url: payload.url, goal: payload.goal };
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
