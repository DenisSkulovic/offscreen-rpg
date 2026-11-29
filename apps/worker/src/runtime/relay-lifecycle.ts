/**
 * Stop owner for the legacy worker runtime: relay, Worker and Temporal
 * connections. Cleanup never force-kills; connections close only after the
 * Worker has actually settled.
 */
export function createRelayLifecycle(args: {
  abort: () => void;
  relay: Promise<void>;
  work: Promise<void>;
  worker: { getState: () => string; shutdown: () => void };
  closeConnections: () => Promise<void>;
}): { done: Promise<void>; stop: () => Promise<void> } {
  const { abort, relay, work, worker, closeConnections } = args;
  // Observe raw promises so a rejection is never unhandled.
  relay.catch(() => {});
  work.catch(() => {});
  const done = Promise.race([work, relay.then(() => work)]).finally(abort);
  done.catch(() => {});
  let stopping: Promise<void> | undefined;
  return {
    done,
    stop() {
      return (stopping ??= (async () => {
        const failures: unknown[] = [];
        const record = (error: unknown) => {
          if (!failures.includes(error)) failures.push(error);
        };
        try {
          abort();
        } catch (error) {
          record(error);
        }
        try {
          await relay;
        } catch (error) {
          record(error);
        }
        try {
          if (worker.getState() === 'RUNNING') worker.shutdown();
        } catch (error) {
          record(error);
        }
        // Wait for actual Worker settlement even if shutdown failed.
        try {
          await work;
        } catch (error) {
          record(error);
        }
        try {
          await closeConnections();
        } catch (error) {
          record(error);
        }
        if (failures.length === 1) throw failures[0];
        if (failures.length > 1) {
          throw new AggregateError(failures, 'Worker runtime cleanup failed');
        }
      })());
    },
  };
}
