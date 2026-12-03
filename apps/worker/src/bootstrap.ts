/**
 * Process lifecycle for the worker application. One generation:
 * starting, serving, draining, stopped or failed. Single signal owner, single
 * idempotent shutdown owner. The caller (main) owns process exit and uses the
 * code returned by run().
 */
import {
  DEFAULT_SHUTDOWN_TIMEOUT_MS,
  DEFAULT_STARTUP_TIMEOUT_MS,
  readWorkerConfig,
  type TemporalProbeWorkerConfig,
  type WorkerConfig,
} from './config/env.schema.js';
import { classify, type Diagnostics } from './diagnostics.js';
import type { HealthProbe, HealthServerFactory } from './health/server.js';

export const STARTUP_DEADLINE_MS = DEFAULT_STARTUP_TIMEOUT_MS;
export const SHUTDOWN_DEADLINE_MS = DEFAULT_SHUTDOWN_TIMEOUT_MS;

export type BootstrapState = 'starting' | 'serving' | 'draining' | 'stopped' | 'failed';
export type ShutdownSignal = 'SIGTERM' | 'SIGINT';

export interface RunningRole {
  readonly termination: Promise<void>;
  isReady(): boolean;
  close(): Promise<void>;
}

export interface BootstrapDeps {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly diagnostics: Diagnostics;
  createHealthServer: HealthServerFactory;
  startRole: (config: TemporalProbeWorkerConfig, signal: AbortSignal) => Promise<RunningRole>;
  readonly signals: {
    on(signal: ShutdownSignal, listener: () => void): void;
    off(signal: ShutdownSignal, listener: () => void): void;
  };
  readonly timers: {
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
  };
}

export interface WorkerBootstrap {
  /** Resolves with the process exit code; never rejects. */
  run(): Promise<number>;
  state(): BootstrapState;
}

const SIGNALS: readonly ShutdownSignal[] = ['SIGTERM', 'SIGINT'];
const STARTUP_CANCELLED = Symbol('startup-cancelled');

export function createWorkerBootstrap(deps: BootstrapDeps): WorkerBootstrap {
  const { diagnostics, timers } = deps;

  let state: BootstrapState = 'starting';
  let intent = false;
  let failure: string | undefined;
  let health: ReturnType<HealthServerFactory> | undefined;
  let role: RunningRole | undefined;
  let roleStartupAbort: AbortController | undefined;
  let shutdownPromise: Promise<void> | undefined;
  let startupSettled: Promise<void> = Promise.resolve();
  let startupTimer: unknown;
  let shutdownTimer: unknown;
  let workerConfig: WorkerConfig | undefined;
  let interruptStartup: (() => void) | undefined;
  let resolveDone!: (code: number) => void;
  let finished = false;
  const done = new Promise<number>((resolve) => {
    resolveDone = resolve;
  });

  const finish = (code: number): void => {
    if (finished) return;
    finished = true;
    timers.clearTimeout(shutdownTimer);
    timers.clearTimeout(startupTimer);
    for (const signal of SIGNALS) deps.signals.off(signal, onSignal);
    resolveDone(code);
  };

  const observeRoleTermination = (active: RunningRole): void => {
    active.termination.then(
      () => {
        if (!intent) fail('role-terminated');
      },
      (reason: unknown) => {
        fail(classify(reason, 'role-terminated'));
      },
    );
  };

  const scaffoldReady = (): boolean => state === 'serving' && !intent;
  const probe: HealthProbe = {
    startup: scaffoldReady,
    ready: () => scaffoldReady() && role !== undefined && role.isReady(),
    live: () => !finished,
  };

  const onSignal = (): void => {
    beginShutdown();
  };

  function fail(code: string): void {
    failure ??= code;
    interruptStartup?.();
    roleStartupAbort?.abort();
    beginShutdown();
  }

  function beginShutdown(): void {
    if (shutdownPromise !== undefined) return;
    intent = true;
    interruptStartup?.();
    roleStartupAbort?.abort();
    state = 'draining';
    diagnostics.emit('draining', { state, ...(failure === undefined ? {} : { code: failure }) });
    const shutdownBudgetMs = workerConfig?.shutdownTimeoutMs ?? SHUTDOWN_DEADLINE_MS;
    shutdownTimer = timers.setTimeout(() => {
      failure ??= 'shutdown-deadline';
      state = 'failed';
      diagnostics.emit('failed', { state, code: failure });
      finish(1);
    }, shutdownBudgetMs);
    shutdownPromise = doShutdown();
  }

  async function doShutdown(): Promise<void> {
    await Promise.resolve();
    await startupSettled;
    if (role !== undefined) {
      try {
        await role.close();
      } catch (reason: unknown) {
        failure ??= classify(reason, 'cleanup-failed');
      }
    }
    if (health !== undefined) {
      try {
        await health.close();
      } catch (reason: unknown) {
        failure ??= classify(reason, 'cleanup-failed');
      }
    }
    if (finished) return;
    state = failure === undefined ? 'stopped' : 'failed';
    diagnostics.emit(failure === undefined ? 'stopped' : 'failed', {
      state,
      ...(failure === undefined ? {} : { code: failure }),
    });
    finish(failure === undefined ? 0 : 1);
  }

  async function startup(config: WorkerConfig): Promise<void> {
    if (intent) return;
    health = deps.createHealthServer(probe, config.healthHost, config.healthPort);
    try {
      await Promise.race([
        health.listen(),
        new Promise<void>((_, reject) => {
          interruptStartup = () => reject(STARTUP_CANCELLED);
        }),
      ]);
    } catch (error) {
      if (error === STARTUP_CANCELLED || intent) return;
      throw error;
    } finally {
      interruptStartup = undefined;
    }
    if (intent) return;

    if (config.role === 'temporal-probe') {
      roleStartupAbort = new AbortController();
      const acquired = await deps.startRole(config, roleStartupAbort.signal);
      role = acquired;
      observeRoleTermination(acquired);
    }

    if (intent) return;
    state = 'serving';
    diagnostics.emit('initialized', { state });
  }

  return {
    state: () => state,
    run(): Promise<number> {
      for (const signal of SIGNALS) deps.signals.on(signal, onSignal);
      diagnostics.emit('startup', { state });
      try {
        workerConfig = readWorkerConfig(deps.env);
      } catch (error: unknown) {
        fail(classify(error, 'startup-failed'));
        return done;
      }
      startupTimer = timers.setTimeout(() => fail('startup-deadline'), workerConfig.startupTimeoutMs);
      startupSettled = startup(workerConfig).then(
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