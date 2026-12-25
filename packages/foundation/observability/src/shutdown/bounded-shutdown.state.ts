/** How long a telemetry shutdown may take before the caller moves on; queued data is lost. */
const SHUTDOWN_TIMEOUT_MS = 5000;

/** One stop of a telemetry provider. */
export class BoundedShutdown {
  constructor(private readonly stop: () => Promise<unknown>) {}

  /**
   * Runs `stop` and resolves within the shutdown bound: `true` when it finished, `false`
   * when it failed or timed out. Never rejects.
   */
  async finished(): Promise<boolean> {
    return await new Promise((resolve) => {
      const timer = setTimeout(() => {
        resolve(false);
      }, SHUTDOWN_TIMEOUT_MS);
      timer.unref();
      Promise.resolve()
        .then(this.stop)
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
}
