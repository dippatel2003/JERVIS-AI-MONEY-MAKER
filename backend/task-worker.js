function createTaskWorker(options = {}) {
  const store = options.store;
  const execute = options.execute;
  const pollIntervalMs = Math.max(1000, Number(options.pollIntervalMs) || 5000);
  const leaseSeconds = Math.min(900, Math.max(60, Number(options.leaseSeconds) || 900));
  const logger = options.logger || console;
  if (!store || typeof store.claimNext !== "function" ||
      typeof store.complete !== "function" || typeof store.fail !== "function" ||
      typeof store.extendLease !== "function") {
    throw new Error("A compatible persistent task store is required.");
  }
  if (typeof execute !== "function") throw new Error("A task execution function is required.");

  let stopped = false;
  let running = false;
  let loopPromise = null;

  let pollTimer = null;
  let wakeLoop = null;
  const wait = milliseconds => new Promise(resolve => {
    const finish = () => {
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = null;
      if (wakeLoop === finish) wakeLoop = null;
      resolve();
    };
    wakeLoop = finish;
    pollTimer = setTimeout(finish, milliseconds);
  });

  async function loop() {
    if (running) return;
    running = true;
    try {
      while (!stopped) {
        let task;
        try {
          task = await store.claimNext(leaseSeconds);
        } catch (error) {
          logger.error("NEXORA task claim failed:", error && error.message || error);
          await wait(pollIntervalMs);
          continue;
        }
        if (!task) {
          await wait(pollIntervalMs);
          continue;
        }
        let heartbeatStopped = false;
        let heartbeatTimer = null;
        let wakeHeartbeat = null;
        let leaseLost = false;
        const heartbeatIntervalMs = Math.max(1, Number(options.heartbeatIntervalMs) || Math.floor(leaseSeconds * 1000 / 3));
        const heartbeat = (async () => {
          while (!heartbeatStopped) {
            await new Promise(resolve => {
              wakeHeartbeat = resolve;
              heartbeatTimer = setTimeout(resolve, heartbeatIntervalMs);
            });
            heartbeatTimer = null;
            wakeHeartbeat = null;
            if (heartbeatStopped) break;
            try {
              const renewed = await store.extendLease(task.id, task.attempts, leaseSeconds);
              if (!renewed) {
                leaseLost = true;
                logger.warn("NEXORA task lease is no longer owned by this worker:", task.id);
                break;
              }
            } catch (error) {
              // A failed renewal makes lease ownership uncertain. Stop treating this
              // worker as the owner so it cannot persist a stale result or failure.
              leaseLost = true;
              logger.warn("NEXORA task lease renewal failed; ownership is now uncertain:", task.id, error && error.message || error);
              break;
            }
          }
        })();
        try {
          let result;
          let executionError = null;
          try {
            result = await execute(task);
          } catch (error) {
            executionError = error;
          }

          if (executionError) {
            const message = String(executionError && executionError.message || executionError || "Task execution failed.");
            if (leaseLost) {
              logger.warn("NEXORA task failure was not recorded because this worker no longer owns the lease:", task.id);
            } else {
              try {
                const saved = await store.fail(task.id, message, task.attempts);
                if (saved === false) logger.warn("NEXORA task failure was not recorded:", task.id);
              } catch (saveError) {
                logger.error("NEXORA task failure could not be saved:", saveError && saveError.message || saveError);
              }
            }
          } else if (leaseLost) {
            logger.warn("NEXORA task result discarded because this worker no longer owns the lease:", task.id);
          } else {
            // Execution succeeded. If persistence fails, do not mark the task as an
            // execution failure: retrying it could duplicate completed external actions.
            try {
              const saved = await store.complete(task.id, result, task.attempts);
              if (!saved) logger.warn("NEXORA task completion was not recorded:", task.id);
            } catch (saveError) {
              logger.error("NEXORA task completion could not be saved; the lease will expire for safe recovery:", saveError && saveError.message || saveError);
            }
          }
        } finally {
          heartbeatStopped = true;
          if (heartbeatTimer) clearTimeout(heartbeatTimer);
          if (wakeHeartbeat) wakeHeartbeat();
          await heartbeat;
        }
      }
    } finally {
      running = false;
    }
  }

  function start() {
    if (!loopPromise) loopPromise = loop();
    return loopPromise;
  }

  async function stop() {
    stopped = true;
    // Wake an idle poll immediately instead of making shutdown wait for the
    // full polling interval. An in-flight task is still allowed to settle.
    if (wakeLoop) wakeLoop();
    if (loopPromise) await loopPromise;
  }

  return { start, stop, isRunning: () => running };
}

module.exports = { createTaskWorker };
