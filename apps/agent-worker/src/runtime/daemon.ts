/**
 * Injectable process lifecycle. One generation: starting, serving, draining,
 * stopped or failed. Single signal owner, single idempotent shutdown owner,
 * single host close. The caller (main) owns process exit and uses the code
 * returned by run().
 */
import type { Logger } from '@temporalio/common';
import type { TemporalHost } from '@offscreen/temporal-runtime';
import { verifyBundle, verifyNamespace, type NamespaceProbeClient } from '../admission.js';
import { parseConfig } from '../config.js';
import { classify, createModelObserver, createSdkLogger, type Diagnostics } from '../diagnostics.js';
import { createSyntheticPlugin } from '../models/synthetic.js';
import type { HealthProbe, HealthServerFactory } from './health.js';

export const STARTUP_DEADLINE_MS = 90_000;
export const SHUTDOWN_DEADLINE_MS = 35_000;

export type DaemonState = 'starting' | 'serving' | 'draining' | 'stopped' | 'failed';
export type ShutdownSignal = 'SIGTERM' | 'SIGINT';

export type DaemonHost = Pick<TemporalHost, 'startWorker' | 'close' | 'getWorkerStatus'> & {
  readonly client: NamespaceProbeClient;
};

export interface DaemonDeps {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly distDir: string;
  readonly diagnostics: Diagnostics;
  openHost(options: { address: string; namespace: string }): Promise<DaemonHost>;
  installRuntime(logger: Logger): void;
  createHealthServer: HealthServerFactory;
  readonly signals: {
    on(signal: ShutdownSignal, listener: () => void): void;
    off(signal: ShutdownSignal, listener: () => void): void;
  };
  readonly timers: {
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
  };
  readonly verifyBundle?: typeof verifyBundle;
  readonly verifyNamespace?: typeof verifyNamespace;
}

export interface Daemon {
  /** Resolves with the process exit code; never rejects. */
  run(): Promise<number>;
  state(): DaemonState;
}

/** Fixed Worker options (canonical capacity and drain deadlines). */
export function workerOptions(
  queue: string,
  codePath: string,
  plugin: ReturnType<typeof createSyntheticPlugin>,
): Parameters<DaemonHost['startWorker']>[0] {
  return {
    taskQueue: queue,
    workflowBundle: { codePath },
    plugins: [plugin],
    maxConcurrentWorkflowTaskExecutions: 2,
    maxConcurrentActivityTaskExecutions: 2,
    workflowThreadPoolSize: 1,
    maxCachedWorkflows: 4,
    reuseV8Context: true,
    shutdownGraceTime: '15s',
    shutdownForceTime: '25s',
  };
}

const SIGNALS: readonly ShutdownSignal[] = ['SIGTERM', 'SIGINT'];

export function createDaemon(deps: DaemonDeps): Daemon {
  const { diagnostics, timers } = deps;
  const checkBundle = deps.verifyBundle ?? verifyBundle;
  const checkNamespace = deps.verifyNamespace ?? verifyNamespace;

  let state: DaemonState = 'starting';
  let intent = false;
  let failure: string | undefined;
  let host: DaemonHost | undefined;
  let health: ReturnType<HealthServerFactory> | undefined;
  let shutdownPromise: Promise<void> | undefined;
  let startupSettled: Promise<void> = Promise.resolve();
  let startupTimer: unknown;
  let shutdownTimer: unknown;
  let resolveDone!: (code: number) => void;
  let finished = false;
  const done = new Promise<number>((resolve) => {
    resolveDone = resolve;
  });

  const finish = (code: number): void => {
    if (finished) return;
    finished = true;
    resolveDone(code);
  };

  const workerReady = (): boolean => {
    if (state !== 'serving' || intent || host === undefined) return false;
    const status = host.getWorkerStatus();
    return (
      status !== null &&
      status.runState === 'RUNNING' &&
      status.workflowPollerState === 'POLLING' &&
      status.activityPollerState === 'POLLING'
    );
  };
  const probe: HealthProbe = {
    startup: workerReady,
    ready: workerReady,
    live: () => !finished,
  };

  const onSignal = (): void => {
    beginShutdown();
  };

  function fail(code: string): void {
    failure ??= code;
    beginShutdown();
  }

  function beginShutdown(): void {
    if (shutdownPromise !== undefined) return;
    intent = true;
    state = 'draining';
    diagnostics.emit('draining', { state, ...(failure === undefined ? {} : { code: failure }) });
    shutdownTimer = timers.setTimeout(() => {
      failure ??= 'shutdown-deadline';
      state = 'failed';
      diagnostics.emit('failed', { state, code: failure });
      finish(1);
    }, SHUTDOWN_DEADLINE_MS);
    shutdownPromise = doShutdown();
  }

  async function doShutdown(): Promise<void> {
    await Promise.resolve();
    await startupSettled;
    const closing: Promise<unknown>[] = [];
    if (health !== undefined) closing.push(health.close());
    if (host !== undefined) closing.push(host.close());
    const outcomes = await Promise.allSettled(closing);
    for (const outcome of outcomes) {
      if (outcome.status === 'rejected') failure ??= classify(outcome.reason, 'cleanup-failed');
    }
    timers.clearTimeout(shutdownTimer);
    timers.clearTimeout(startupTimer);
    for (const signal of SIGNALS) deps.signals.off(signal, onSignal);
    if (finished) return;
    state = failure === undefined ? 'stopped' : 'failed';
    diagnostics.emit(failure === undefined ? 'stopped' : 'failed', {
      state,
      ...(failure === undefined ? {} : { code: failure }),
    });
    finish(failure === undefined ? 0 : 1);
  }

  async function startup(): Promise<void> {
    const config = parseConfig(deps.env);
    const bundle = await checkBundle(config, deps.distDir);
    if (intent) return;
    health = deps.createHealthServer(probe);
    await health.listen();
    if (intent) return;
    host = await deps.openHost({ address: config.address, namespace: config.namespace });
    if (intent) return;
    await checkNamespace(host.client, config);
    if (intent) return;
    const plugin = createSyntheticPlugin(createModelObserver(diagnostics));
    const started = await host.startWorker(workerOptions(config.queue, bundle.codePath, plugin));
    // Observe termination immediately, before any intent check.
    started.termination.then(
      () => {
        if (!intent) fail('worker-ended-unexpectedly');
      },
      (error: unknown) => fail(classify(error, 'worker-failed')),
    );
    // M01: an already-admitted start may finish after intent; stay draining, never ready.
    if (intent) return;
    state = 'serving';
    diagnostics.emit('ready', { state });
  }

  return {
    state: () => state,
    run(): Promise<number> {
      for (const signal of SIGNALS) deps.signals.on(signal, onSignal);
      diagnostics.emit('startup', { state });
      startupTimer = timers.setTimeout(() => fail('startup-deadline'), STARTUP_DEADLINE_MS);
      let installed = true;
      try {
        deps.installRuntime(createSdkLogger(diagnostics));
      } catch (error) {
        installed = false;
        fail(classify(error, 'runtime-install-failed'));
      }
      if (installed) {
        startupSettled = startup().then(
          () => {
            timers.clearTimeout(startupTimer);
          },
          (error: unknown) => {
            timers.clearTimeout(startupTimer);
            fail(classify(error, 'startup-failed'));
          },
        );
      }
      return done;
    },
  };
}
