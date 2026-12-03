import { Client, Connection } from '@temporalio/client';
import { NativeConnection, Worker } from '@temporalio/worker';
import type { WorkerOptions, WorkerStatus } from '@temporalio/worker';

/** Detached copy of the three observable Worker status fields. */
export type WorkerStatusSnapshot = Readonly<Pick<WorkerStatus, 'runState' | 'workflowPollerState' | 'activityPollerState'>>;

export interface TemporalWorkerHost {
  startWorker(
    options: Omit<WorkerOptions, 'connection' | 'namespace'>,
  ): Promise<{ readonly termination: Promise<void> }>;
  stopWorker(): Promise<void>;
  close(): Promise<void>;
  /**
   * Synchronous point-in-time Worker status copy while the host is running;
   * null when no running generation exists or the native read throws.
   */
  getWorkerStatus(): WorkerStatusSnapshot | null;
}

/**
 * Native Temporal host custody: one native connection, one client connection,
 * one Client and at most one Worker at a time. No timers, signals, retry,
 * registry or error logging. No import-time I/O.
 */
export interface TemporalHost extends TemporalWorkerHost {
  readonly client: Client;
}

type HostState = 'idle' | 'starting' | 'running' | 'stopping' | 'closing' | 'closed' | 'failed';

/** Private seam for injected acquisition; not exported from index.ts. */
export interface HostDependencies {
  connectNative(address: string): Promise<NativeConnection>;
  connectClient(address: string): Promise<Connection>;
  createClient(connection: Connection, namespace: string): Client;
  createWorker(options: WorkerOptions): Promise<Pick<Worker, 'run' | 'shutdown' | 'getStatus'>>;
}

/** Injected native acquisition for worker-only host unit tests. */
export type WorkerHostDependencies = Pick<HostDependencies, 'connectNative' | 'createWorker'>;

const nativeDependencies: HostDependencies = {
  connectNative: (address) => NativeConnection.connect({ address }),
  connectClient: (address) => Connection.connect({ address }),
  createClient: (connection, namespace) => new Client({ connection, namespace }),
  createWorker: (options) => Worker.create(options),
};

type RunOutcome = { readonly ok: true } | { readonly ok: false; readonly err: unknown };

interface Generation {
  readonly worker: Pick<Worker, 'run' | 'shutdown' | 'getStatus'>;
  outcome: Promise<RunOutcome>;
  stopping: boolean;
}

const noop = (): void => undefined;

function compose(primary: unknown, cleanup: readonly unknown[]): unknown {
  if (cleanup.length === 0) return primary;
  return new AggregateError([primary, ...cleanup], 'Temporal host operation failed with cleanup errors');
}

async function attempt(close: () => Promise<void>, errors: unknown[]): Promise<void> {
  try {
    await close();
  } catch (err) {
    errors.push(err);
  }
}

function requireText(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`temporal-runtime: ${name} must be a nonempty string`);
  }
  return value.trim();
}

function parseHostOptions(options: unknown): { address: string; namespace: string } {
  if (typeof options !== 'object' || options === null) {
    throw new Error('temporal-runtime: options must be an object');
  }
  const bag = options as { address?: unknown; namespace?: unknown };
  return {
    address: requireText(bag.address, 'address'),
    namespace: requireText(bag.namespace, 'namespace'),
  };
}

function hasRegisteredActivityFunctions(activities: unknown): boolean {
  if (typeof activities !== 'object' || activities === null) return false;
  const bag = activities as Record<string, unknown>;
  for (const key of Object.keys(bag)) {
    if (typeof bag[key] === 'function') return true;
  }
  return false;
}

export function openTemporalHost(options: { address: string; namespace: string }): Promise<TemporalHost> {
  return openHostWithDependencies(options, nativeDependencies);
}

export function openTemporalWorkerHost(options: { address: string; namespace: string }): Promise<TemporalWorkerHost> {
  return openWorkerHostWithDependencies(options, {
    connectNative: nativeDependencies.connectNative,
    createWorker: nativeDependencies.createWorker,
  });
}

export async function openWorkerHostWithDependencies(
  options: { address: string; namespace: string },
  deps: WorkerHostDependencies,
): Promise<TemporalWorkerHost> {
  const { address, namespace } = parseHostOptions(options);
  const nativeConnection = await deps.connectNative(address);
  return new Host(namespace, nativeConnection, deps, undefined);
}

export async function openHostWithDependencies(
  options: { address: string; namespace: string },
  deps: HostDependencies,
): Promise<TemporalHost> {
  const { address, namespace } = parseHostOptions(options);

  // Phase: host acquisition — native connection first, then client connection and Client.
  const nativeConnection = await deps.connectNative(address);
  let clientConnection: Connection;
  try {
    clientConnection = await deps.connectClient(address);
  } catch (err) {
    const cleanup: unknown[] = [];
    await attempt(() => nativeConnection.close(), cleanup);
    throw compose(err, cleanup);
  }
  let client: Client;
  try {
    client = deps.createClient(clientConnection, namespace);
  } catch (err) {
    const cleanup: unknown[] = [];
    await attempt(() => clientConnection.close(), cleanup);
    await attempt(() => nativeConnection.close(), cleanup);
    throw compose(err, cleanup);
  }
  const host = new Host(namespace, nativeConnection, deps, clientConnection);
  return Object.assign(host, { client }) as TemporalHost;
}

class Host implements TemporalWorkerHost {
  private state: HostState = 'idle';
  private generation: Generation | undefined;
  private stopReceipt: Promise<void> | undefined;
  private closePromise: Promise<void> | undefined;
  private failure: { readonly err: unknown } | undefined;
  /** True when a Worker may still hold the native connection (quiescence unestablished). */
  private unsafe = false;
  private released = false;

  constructor(
    private readonly namespace: string,
    private readonly nativeConnection: NativeConnection,
    private readonly deps: Pick<HostDependencies, 'createWorker'>,
    private readonly clientConnection: Connection | undefined,
  ) {}

  startWorker(
    options: Omit<WorkerOptions, 'connection' | 'namespace'>,
  ): Promise<{ readonly termination: Promise<void> }> {
    if (this.state !== 'idle') {
      return Promise.reject(new Error(`temporal-runtime: cannot start a Worker while ${this.state}`));
    }
    let copied: WorkerOptions;
    try {
      copied = this.validateStart(options);
    } catch (err) {
      return Promise.reject(err);
    }
    // Phase: Worker startup admission — only from idle; validates workflow source vs activities before native create.
    this.state = 'starting';
    this.stopReceipt = undefined;
    return this.start(copied);
  }

  private validateStart(options: unknown): WorkerOptions {
    if (typeof options !== 'object' || options === null) {
      throw new Error('temporal-runtime: Worker options must be an object');
    }
    const bag = options as Record<string, unknown>;
    if ('connection' in bag || 'namespace' in bag) {
      throw new Error('temporal-runtime: Worker options must not supply connection or namespace');
    }
    const taskQueue = requireText(bag.taskQueue, 'taskQueue');
    const hasPath = bag.workflowsPath !== undefined;
    const hasBundle = bag.workflowBundle !== undefined;
    if (hasPath && hasBundle) {
      throw new Error('temporal-runtime: workflowsPath and workflowBundle cannot both be supplied');
    }
    if (!hasPath && !hasBundle && !hasRegisteredActivityFunctions(bag.activities)) {
      throw new Error(
        'temporal-runtime: Worker options require workflowsPath, workflowBundle, or at least one registered activity',
      );
    }
    return { ...bag, taskQueue, connection: this.nativeConnection, namespace: this.namespace } as WorkerOptions;
  }

  private async start(workerOptions: WorkerOptions): Promise<{ readonly termination: Promise<void> }> {
    let worker: Pick<Worker, 'run' | 'shutdown' | 'getStatus'>;
    try {
      worker = await this.deps.createWorker(workerOptions);
    } catch (err) {
      // No Worker exists: acquired connections are safe to close.
      const error = compose(err, await this.release());
      this.fail(error);
      throw error;
    }
    const generation: Generation = {
      worker,
      outcome: undefined as unknown as Promise<RunOutcome>,
      stopping: false,
    };
    this.generation = generation;
    this.state = 'running';
    let run: Promise<void>;
    try {
      run = worker.run();
    } catch (err) {
      // Run never started but the Worker's native resources are not confirmed released.
      this.unsafe = true;
      this.fail(err);
      throw err;
    }
    generation.outcome = run.then(
      (): RunOutcome => ({ ok: true }),
      (err: unknown): RunOutcome => ({ ok: false, err }),
    );
    const termination = generation.outcome.then((outcome) => {
      if (outcome.ok) {
        if (generation.stopping) return;
        const err = new Error('temporal-runtime: Worker run ended unexpectedly');
        this.fail(err);
        throw err;
      }
      this.unsafe = true;
      this.fail(outcome.err);
      throw outcome.err;
    });
    // Keep an unexpected failure observable without an unhandled rejection;
    // the consumer still receives the original rejecting promise.
    termination.catch(noop);
    return { termination };
  }

  getWorkerStatus(): WorkerStatusSnapshot | null {
    if (this.state !== 'running' || !this.generation) return null;
    try {
      const status = this.generation.worker.getStatus();
      return {
        runState: status.runState,
        workflowPollerState: status.workflowPollerState,
        activityPollerState: status.activityPollerState,
      };
    } catch {
      return null;
    }
  }

  stopWorker(): Promise<void> {
    switch (this.state) {
      case 'idle':
        return this.stopReceipt ?? Promise.resolve();
      case 'running': {
        this.state = 'stopping';
        const receipt = this.stopGeneration(this.generation!);
        receipt.catch(noop);
        this.stopReceipt = receipt;
        return receipt;
      }
      case 'stopping':
        return this.stopReceipt!;
      case 'failed':
      case 'closing':
        return (
          this.stopReceipt ??
          Promise.reject(this.failure ? this.failure.err : new Error('temporal-runtime: host is closing'))
        );
      default:
        return Promise.reject(new Error(`temporal-runtime: cannot stop a Worker while ${this.state}`));
    }
  }

  close(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    if (this.state === 'starting' || this.state === 'stopping') {
      return Promise.reject(new Error(`temporal-runtime: cannot close while ${this.state}`));
    }
    const wasRunning = this.state === 'running';
    this.state = 'closing';
    // Stop (if needed) is initiated synchronously within this admission.
    this.closePromise = this.closeOwned(wasRunning);
    this.closePromise.catch(noop);
    return this.closePromise;
  }

  /** Phase: host shutdown — stop running Worker if needed, then release connections. */
  private async closeOwned(wasRunning: boolean): Promise<void> {
    const extra: unknown[] = [];
    if (wasRunning) {
      const receipt = this.stopGeneration(this.generation!);
      receipt.catch(noop);
      this.stopReceipt = receipt;
      try {
        await receipt;
      } catch (err) {
        if (!this.failure || this.failure.err !== err) extra.push(err);
      }
    }
    extra.push(...(await this.release()));
    this.state = 'closed';
    const all = this.failure ? [this.failure.err, ...extra] : extra;
    if (all.length === 0) return;
    if (all.length === 1) throw all[0];
    throw new AggregateError(all, 'Temporal host closed with errors');
  }

  /**
   * Phase: unsafe-custody cleanup — close client connection when acquired; skip native close when Worker
   * quiescence is unestablished (`unsafe`).
   */
  private async release(): Promise<unknown[]> {
    const errors: unknown[] = [];
    if (this.released) return errors;
    this.released = true;
    if (this.clientConnection !== undefined) {
      await attempt(() => this.clientConnection!.close(), errors);
    }
    if (!this.unsafe) await attempt(() => this.nativeConnection.close(), errors);
    return errors;
  }

  /** Phase: Worker termination — shutdown, await run outcome, return to idle when quiescent. */
  private async stopGeneration(generation: Generation): Promise<void> {
    generation.stopping = true;
    try {
      generation.worker.shutdown();
    } catch (err) {
      this.unsafe = true;
      this.fail(err);
      throw err;
    }
    const outcome = await generation.outcome;
    if (!outcome.ok) {
      this.unsafe = true;
      this.fail(outcome.err);
      throw outcome.err;
    }
    if (this.state === 'stopping') this.state = 'idle';
  }

  private fail(err: unknown): void {
    if (!this.failure) this.failure = { err };
    if (this.state === 'starting' || this.state === 'running' || this.state === 'stopping') {
      this.state = 'failed';
    }
  }
}