export type RelayCustodyRuntime = {
  done: Promise<void>;
  stop(): Promise<void>;
};

export type CleanupResource = 'runtime' | 'database' | 'signals';

/**
 * Owns the relay runtime and database for one worker process. The primary
 * failure always wins; cleanup failures are reported, never swallowed. Signal
 * handlers stay installed until runtime stop and database close have settled,
 * so duplicate signals during the drain remain handled.
 */
export async function runRelayWithCustody(args: {
  database: { close(): Promise<void> };
  start: () => Promise<RelayCustodyRuntime>;
  registerStop: (requestStop: () => void) => () => void;
  reportCleanup: (resource: CleanupResource, error: unknown) => void;
}): Promise<void> {
  const { database, start, registerStop, reportCleanup } = args;
  let runtime: RelayCustodyRuntime | undefined;
  let stopping: Promise<void> | undefined;
  const stopOnce = (): Promise<void> => {
    if (!runtime) return Promise.resolve();
    const target = runtime;
    return (stopping ??= (async () => target.stop())());
  };
  let unregister: (() => void) | undefined;
  let failed = false;
  let primary: unknown;
  try {
    runtime = await start();
    unregister = registerStop(() => {
      stopOnce().catch(() => {});
    });
    await runtime.done;
  } catch (error) {
    failed = true;
    primary = error;
  }
  const cleanup: [CleanupResource, unknown][] = [];
  const secondary = (resource: CleanupResource, error: unknown) => {
    if (failed) {
      reportCleanup(resource, error);
    } else {
      cleanup.push([resource, error]);
    }
  };
  try {
    await stopOnce();
  } catch (error) {
    secondary('runtime', error);
  }
  try {
    await database.close();
  } catch (error) {
    secondary('database', error);
  }
  try {
    unregister?.();
  } catch (error) {
    secondary('signals', error);
  }
  if (failed) throw primary;
  if (cleanup.length > 0) {
    for (const [resource, error] of cleanup.slice(1)) {
      reportCleanup(resource, error);
    }
    throw cleanup[0]![1];
  }
}
