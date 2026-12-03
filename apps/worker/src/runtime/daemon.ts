/**
 * Injectable process lifecycle for the inactive worker scaffold. One generation:
 * starting, serving, draining, stopped or failed. Single signal owner, single
 * idempotent shutdown owner. The caller (main) owns process exit and uses the
 * code returned by run().
 */
import { validateProcessEnv } from '../config.js';
import { classify, type Diagnostics } from '../diagnostics.js';
import type { HealthProbe, HealthServerFactory } from './health.js';

export const STARTUP_DEADLINE_MS = 90_000;
export const SHUTDOWN_DEADLINE_MS = 35_000;

export type DaemonState = 'starting' | 'serving' | 'draining' | 'stopped' | 'failed';
export type ShutdownSignal = 'SIGTERM' | 'SIGINT';

export interface DaemonDeps {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly diagnostics: Diagnostics;
  createHealthServer: HealthServerFactory;
  readonly signals: {
    on(signal: ShutdownSignal, listener: () => void): void;
    off(signal: ShutdownSignal, listener: () => void): void;
  };
  readonly timers: {
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
  };
}

export interface Daemon {
  /** Resolves with the process exit code; never rejects. */
  run(): Promise<number>;
  state(): DaemonState;
}

const SIGNALS: readonly ShutdownSignal[] = ['SIGTERM', 'SIGINT'];

export function createDaemon(deps: DaemonDeps): Daemon {
  const { diagnostics, timers } = deps;

  let state: DaemonState = 'starting';
  let intent = false;
  let failure: string | undefined;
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

  const scaffoldReady = (): boolean => state === 'serving' && !intent;
  const probe: HealthProbe = {
    startup: scaffoldReady,
    ready: () => false,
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
    validateProcessEnv(deps.env);
    if (intent) return;
    health = deps.createHealthServer(probe);
    await health.listen();
    if (intent) return;
    state = 'serving';
    diagnostics.emit('initialized', { state });
  }

  return {
    state: () => state,
    run(): Promise<number> {
      for (const signal of SIGNALS) deps.signals.on(signal, onSignal);
      diagnostics.emit('startup', { state });
      startupTimer = timers.setTimeout(() => fail('startup-deadline'), STARTUP_DEADLINE_MS);
      startupSettled = startup().then(
        () => {
          timers.clearTimeout(startupTimer);
        },
        (error: unknown) => {
          timers.clearTimeout(startupTimer);
          fail(classify(error, 'startup-failed'));
        },
      );
      return done;
    },
  };
}