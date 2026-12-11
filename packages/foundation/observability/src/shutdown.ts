/** How long a telemetry shutdown may take before the caller moves on; queued data is lost. */
const SHUTDOWN_TIMEOUT_MS = 5000;

/**
 * Runs `stop` once and resolves within the shutdown bound: `true` when it finished, `false`
 * when it failed or timed out. Never rejects.
 */
export function boundedShutdown(
  stop: () => Promise<unknown>,
): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(false);
    }, SHUTDOWN_TIMEOUT_MS);
    timer.unref();
    Promise.resolve()
      .then(stop)
      .then(
        () => {
          resolve(true);
        },
        () => {
          resolve(false);
        },
      )
      .finally(() => {
        clearTimeout(timer);
      });
  });
}
