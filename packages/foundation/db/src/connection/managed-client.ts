import {
  createAdmissionController,
  type AcquireOptions,
  type AdmissionClock,
  type CompletionPolicy,
  type ReleasableClient,
} from './admission';
import type { AdmissionInstrumentation } from '../telemetry/runtime.js';

export interface ManagedClientOptions<C extends ReleasableClient> {
  maxActive: number;
  maxQueued: number;
  acquireTimeoutMs: number;
  connect: () => Promise<C>;
  end: () => Promise<void>;
  clock?: AdmissionClock;
  instrumentation?: AdmissionInstrumentation;
}

export interface ManagedClientRuntime<C extends ReleasableClient> {
  withClient<T>(
    options: Pick<
      AcquireOptions,
      'timeoutMs' | 'signal' | 'workload' | 'operationName'
    >,
    run: (
      client: C,
      remainingMs: () => number,
      discard: () => void,
    ) => Promise<T>,
  ): Promise<T>;
  /** Internal: settled-transaction lease for the managed transaction executor only. */
  withTransactionClient<T>(
    options: Pick<
      AcquireOptions,
      'timeoutMs' | 'signal' | 'workload' | 'operationName'
    >,
    run: (
      client: C,
      remainingMs: () => number,
      discard: () => void,
    ) => Promise<T>,
  ): Promise<T>;
  close(): Promise<void>;
}

export function safeBackgroundErrorSink(
  handler: (error: Error) => void,
): (error: Error) => void {
  return (error: Error) => {
    try {
      handler(error);
    } catch {
      // Idle socket handlers must not throw back into pg.
    }
  };
}

export function createManagedClientRuntime<C extends ReleasableClient>(
  options: ManagedClientOptions<C>,
): ManagedClientRuntime<C> {
  const admission = createAdmissionController<C>({
    maxActive: options.maxActive,
    maxQueued: options.maxQueued,
    acquireTimeoutMs: options.acquireTimeoutMs,
    connect: options.connect,
    ...(options.clock ? { clock: options.clock } : {}),
    ...(options.instrumentation
      ? { instrumentation: options.instrumentation }
      : {}),
  });

  let outstanding = 0;
  const idleWaiters: Array<() => void> = [];

  const notifyIfIdle = () => {
    if (outstanding === 0) {
      while (idleWaiters.length > 0) {
        const notifyIdle = idleWaiters.shift();
        if (notifyIdle === undefined) {
          break;
        }
        notifyIdle();
      }
    }
  };

  const waitForOutstanding = (): Promise<void> => {
    if (outstanding === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      idleWaiters.push(resolve);
    });
  };

  let closePromise: Promise<void> | undefined;
  let ended = false;

  // Lease policy: callback-deadline for withClient; settled-transaction for executeManagedTransaction.
  const lease = async <T>(
    completionPolicy: CompletionPolicy,
    acquireOptions: Pick<
      AcquireOptions,
      'timeoutMs' | 'signal' | 'workload' | 'operationName'
    >,
    run: (
      client: C,
      remainingMs: () => number,
      discard: () => void,
    ) => Promise<T>,
  ): Promise<T> => {
    outstanding += 1;
    try {
      return await admission.acquire(acquireOptions, run, completionPolicy);
    } finally {
      outstanding -= 1;
      notifyIfIdle();
    }
  };

  const withClient: ManagedClientRuntime<C>['withClient'] = (
    acquireOptions,
    run,
  ) => lease('callback-deadline', acquireOptions, run);

  const withTransactionClient: ManagedClientRuntime<C>['withTransactionClient'] =
    (acquireOptions, run) => lease('settled-transaction', acquireOptions, run);

  // Shutdown drainage: stop admission, wait for in-flight leases, then end the pool once.
  const close = (): Promise<void> => {
    if (closePromise) {
      return closePromise;
    }
    admission.close();
    closePromise = Promise.all([
      waitForOutstanding(),
      admission.whenDrained(),
    ]).then(async () => {
      if (!ended) {
        ended = true;
        await options.end();
      }
    });
    return closePromise;
  };

  return { withClient, withTransactionClient, close };
}
