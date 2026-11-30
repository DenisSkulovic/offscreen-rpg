/**
 * Process owner for the private developer API foundation (API-E1-07 T01).
 *
 * `runFoundation(deps)` is one generation: signal latch first, one absolute
 * 15s startup, one lazily acquired owned Temporal connection, namespace
 * verification through an RpcScope, Nest construction, listen on the literal
 * 127.0.0.1:3004 only after bound + verified readiness and no signal, a single
 * serial readiness timer, and one bounded shutdown (absolute 20s). Every
 * side-effecting dependency is an injectable seam; nothing runs at import.
 * Diagnostics are static codes only: no input, environment value or SDK error
 * text is ever logged.
 */
import type { DynamicModule } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Server } from 'node:http';
import {
  createImmediateMissionClient,
  type ImmediateMissionClient,
  type ImmediateMissionClientConfig,
  type MissionNativeClient,
} from '@offscreen/storyteller-developer/client';
import {
  createClientConnection,
  namespaceRefusal,
  type ClientConnectionOptions,
} from '@offscreen/temporal-runtime/client';
import { API_PREFIX, NEST_FACTORY_OPTIONS, foundationAppModule } from './app.module.js';
import { parseFoundationConfig, type FoundationConfig } from './config.js';
import { FoundationState, PROBE_MIN_INTERVAL_MS } from './health/state.js';
import { OperationGate, type OperationPermit } from './http/operation-gate.js';
import { createRpcScope, type ConnectionLike, type Timers } from './http/rpc-scope.js';
import { attachServerBounds, createTransportGate, type ServerBounds } from './http/transport.js';

export const LISTEN_HOST = '127.0.0.1';
export const LISTEN_PORT = 3004;
export const STARTUP_DEADLINE_MS = 15_000;
export const CONNECT_TIMEOUT_MS = 5_000;
export const SHUTDOWN_DEADLINE_MS = 20_000;
/** Grace between closing idle sockets and destroying incomplete ones. */
export const SOCKET_DRAIN_GRACE_MS = 1_000;

export type FoundationSignal = 'SIGINT' | 'SIGTERM';

/** Static diagnostic codes (the only text this module ever emits). */
export type FoundationDiagnostic =
  | 'config-refused'
  | 'startup-timeout'
  | 'startup-failed'
  | 'connect-timeout'
  | 'connect-failed'
  | 'namespace-mismatch'
  | 'namespace-unverified'
  | 'transport-bounds-refused'
  | 'listen-failed'
  | 'operation-stuck'
  | 'signal'
  | 'shutdown-deadline'
  | 'app-close-failed'
  | 'connection-close-failed'
  | 'stopped';

/** Structural subset of the Nest application used by the process owner. */
export interface FoundationApp {
  setGlobalPrefix(prefix: string): unknown;
  use(handler: unknown): unknown;
  getHttpServer(): Server;
  listen(port: number, host: string): Promise<unknown>;
  close(): Promise<void>;
}

/** Subset of the owned connection (client.ts ClientConnectionOwner) used here. */
export interface FoundationConnectionOwner {
  readonly connection: ConnectionLike;
  connect(): Promise<unknown>;
  close(): Promise<void>;
}

export interface FoundationClock {
  /** Monotonic milliseconds. */
  now(): number;
  /** Wall-clock milliseconds (native deadlines). */
  wallNow(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}

export interface FoundationSignals {
  on(signal: FoundationSignal, handler: () => void): void;
  off(signal: FoundationSignal, handler: () => void): void;
}

export interface FoundationDeps {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly signals: FoundationSignals;
  readonly clock: FoundationClock;
  createConnection(options: ClientConnectionOptions): FoundationConnectionOwner;
  createMissionClient(config: ImmediateMissionClientConfig): ImmediateMissionClient;
  createApp(module: DynamicModule, options: typeof NEST_FACTORY_OPTIONS): Promise<FoundationApp>;
  /** Static code sink. */
  diagnostic(code: FoundationDiagnostic): void;
  /** Called exactly once with the final code (nonzero unless a clean stop). */
  exit(code: number): void;
}

/** Dedicated API connection options (RUNTIME R2): no retries, 1 MiB receive cap, no interceptors. */
export const API_CONNECTION_EXTRAS = Object.freeze({
  interceptors: Object.freeze([]) as unknown as NonNullable<ClientConnectionOptions['interceptors']>,
  channelArgs: Object.freeze({
    'grpc.enable_retries': 0,
    'grpc.max_receive_message_length': 1_048_576,
  }) as NonNullable<ClientConnectionOptions['channelArgs']>,
});

/** Real seams. Constructing this performs no I/O. */
export function productionDeps(): FoundationDeps {
  return {
    env: process.env,
    signals: {
      on: (s, h) => void process.on(s, h),
      off: (s, h) => void process.off(s, h),
    },
    clock: {
      now: () => performance.now(),
      wallNow: () => Date.now(),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    },
    createConnection: (options) => createClientConnection(options) as unknown as FoundationConnectionOwner,
    createMissionClient: createImmediateMissionClient,
    createApp: (module, options) =>
      NestFactory.create(module, { ...options }) as unknown as Promise<FoundationApp>,
    diagnostic: (code) => void process.stderr.write(`foundation: ${code}\n`),
    exit: (code) => process.exit(code),
  };
}

const STOP = Symbol('stop');

/** Run one process generation. Resolves with the exit code after `deps.exit` was called once. */
export function runFoundation(deps: FoundationDeps): Promise<number> {
  const { clock } = deps;
  const timers: Timers = { set: (fn, ms) => clock.setTimer(fn, ms), clear: (h) => clock.clearTimer(h) };

  let stopping = false;
  let exitCode = 0;
  let finalized = false;
  let resolveFinished!: (code: number) => void;
  const finished = new Promise<number>((r) => (resolveFinished = r));
  let resolveStop!: () => void;
  const stopped = new Promise<typeof STOP>((r) => (resolveStop = () => r(STOP)));
  let resolveHard!: () => void;
  const hard = new Promise<typeof STOP>((r) => (resolveHard = () => r(STOP)));

  const state = new FoundationState(() => clock.now());
  const shutdownController = new AbortController();
  const pending = new Set<Promise<unknown>>();

  let owner: FoundationConnectionOwner | undefined;
  let app: FoundationApp | undefined;
  let bounds: ServerBounds | undefined;
  let gate: OperationGate | undefined;
  let startupTimer: unknown;
  let readinessTimer: unknown;
  let hardTimer: unknown;
  let startupDone: Promise<void> = Promise.resolve();

  const diag = (code: FoundationDiagnostic): void => {
    try {
      deps.diagnostic(code);
    } catch {
      // sink failure never alters custody
    }
  };

  const onSignal = (): void => {
    if (stopping) return; // repeated signal: already shutting down, no second sequence
    diag('signal');
    beginShutdown(0);
  };
  const SIGNALS: readonly FoundationSignal[] = ['SIGINT', 'SIGTERM'];
  // Latch first: before parse and before any acquisition.
  for (const s of SIGNALS) deps.signals.on(s, onSignal);

  const finalize = (code: number): void => {
    if (finalized) return;
    finalized = true;
    for (const s of SIGNALS) {
      try {
        deps.signals.off(s, onSignal);
      } catch {
        // ignore
      }
    }
    clearTimer(startupTimer);
    clearTimer(readinessTimer);
    clearTimer(hardTimer);
    state.markStopped();
    const final = exitCode !== 0 ? exitCode : code;
    try {
      deps.exit(final);
    } finally {
      resolveFinished(final);
    }
  };

  function clearTimer(h: unknown): void {
    if (h !== undefined) clock.clearTimer(h);
  }

  /** Record a primary failure (first wins) and begin the single shutdown. */
  function fail(code: FoundationDiagnostic): void {
    if (!stopping) diag(code);
    if (exitCode === 0) exitCode = 1;
    beginShutdown(1);
  }

  function track<T>(p: Promise<T>): Promise<T> {
    const settled = p.then(
      () => undefined,
      () => undefined,
    );
    pending.add(settled);
    void settled.then(() => pending.delete(settled));
    return p;
  }

  function raceStop<T>(p: Promise<T>): Promise<T | typeof STOP> {
    return Promise.race([p, stopped]);
  }

  function beginShutdown(code: number): void {
    if (stopping) return;
    stopping = true;
    if (code !== 0 && exitCode === 0) exitCode = code;
    state.markDraining(); // gate closes (not ready) immediately; monotonic
    clearTimer(startupTimer);
    clearTimer(readinessTimer);
    readinessTimer = undefined;
    resolveStop();
    hardTimer = clock.setTimer(() => {
      // Hard deadline: abort native work, destroy sockets, nonzero, no clean claim, no connection release.
      diag('shutdown-deadline');
      exitCode = 1;
      shutdownController.abort();
      try {
        bounds?.closeAll();
      } catch {
        // ignore
      }
      resolveHard();
      finalize(1);
    }, SHUTDOWN_DEADLINE_MS);
    void teardown();
  }

  const bounded = async (p: Promise<unknown>): Promise<boolean> =>
    (await Promise.race([p.then(() => true as const, () => true as const), hard])) !== STOP;

  async function settlePending(): Promise<boolean> {
    for (let i = 0; i < 4 && pending.size > 0; i += 1) {
      if (!(await bounded(Promise.allSettled([...pending])))) return false;
    }
    return true;
  }

  async function teardown(): Promise<void> {
    try {
      // 1. startup flow and every late acquisition (connect/Nest/listen) must have settled.
      if (!(await bounded(startupDone))) return;
      if (!(await settlePending())) return;
      // 2. already-admitted chains, probes and tracked native promises settle.
      if (gate && !(await bounded(gate.whenIdle()))) return;

      // 3. idle sockets, then app.close() once; incomplete sockets destroyed after a short grace.
      if (app) {
        const server = safe(() => app!.getHttpServer());
        safe(() => server?.closeIdleConnections());
        const closing = app.close().then(
          () => true,
          () => false,
        );
        const graceTimer = clock.setTimer(() => safe(() => bounds?.closeAll()), SOCKET_DRAIN_GRACE_MS);
        const raced = await Promise.race([closing, hard]);
        clearTimer(graceTimer);
        if (raced === STOP) return;
        if (raced === false) {
          diag('app-close-failed');
          if (exitCode === 0) exitCode = 1;
        }
        safe(() => bounds?.closeAll());
      }

      // 4. connection close exactly once, after every borrower settled.
      if (owner) {
        const closed = await Promise.race([
          owner.close().then(
            () => true,
            () => false,
          ),
          hard,
        ]);
        if (closed === STOP) return;
        if (closed === false) {
          diag('connection-close-failed');
          if (exitCode === 0) exitCode = 1;
        }
      }
      if (exitCode === 0) diag('stopped');
      finalize(exitCode);
    } catch {
      diag('startup-failed');
      exitCode = 1;
      finalize(1);
    }
  }

  function safe<T>(fn: () => T): T | undefined {
    try {
      return fn();
    } catch {
      return undefined;
    }
  }

  /** Permit used only for the startup namespace check, before `serving` exists. */
  function startupPermit(): OperationPermit {
    return {
      kind: 'probe',
      released: false,
      track: <T>(p: Promise<T>): Promise<T> => track(p),
      settleWith: (chain) => void track(chain),
      reportStuck: () => fail('operation-stuck'),
    };
  }

  /** describeNamespace through a scope, then exact name/id/state check. */
  async function verifyNamespace(
    permit: OperationPermit,
    client: MissionNativeClient,
    config: FoundationConfig,
    budgetMs: number,
  ): Promise<'ok' | 'mismatch' | 'failed'> {
    const scope = createRpcScope({
      permit,
      connection: owner!.connection,
      shutdownSignal: shutdownController.signal,
      operationBudgetMs: Math.max(1, budgetMs),
      monotonicNow: () => clock.now(),
      wallNow: () => clock.wallNow(),
      timers,
    });
    try {
      const result = await scope.rpc(() => client.workflowService.describeNamespace({ namespace: config.namespace }));
      if (!result.ok) return 'failed';
      const refusal = namespaceRefusal(result.value, { namespace: config.namespace, namespaceId: config.namespaceId });
      if (refusal === null) return 'ok';
      return refusal === 'namespace-unreadable' ? 'failed' : 'mismatch';
    } catch {
      return 'failed';
    } finally {
      scope.dispose();
    }
  }

  function onMismatch(): void {
    state.recordFatalMismatch();
    fail('namespace-mismatch');
  }

  /** Serial readiness timer: one probe at a time, at most one per interval. */
  function scheduleReadiness(client: MissionNativeClient, config: FoundationConfig, delayMs: number): void {
    if (stopping) return;
    readinessTimer = clock.setTimer(() => {
      readinessTimer = undefined;
      void runProbe(client, config);
    }, delayMs);
  }

  async function runProbe(client: MissionNativeClient, config: FoundationConfig): Promise<void> {
    if (stopping) return;
    const permit = gate!.tryAcquireProbe();
    if (permit === undefined) {
      if (!stopping && state.phase === 'serving') scheduleReadiness(client, config, PROBE_MIN_INTERVAL_MS);
      return;
    }
    const startedAt = clock.now();
    state.noteProbeStarted();
    const chain = verifyNamespace(permit, client, config, PROBE_MIN_INTERVAL_MS);
    permit.settleWith(chain);
    const outcome = await chain;
    if (outcome === 'mismatch') {
      onMismatch();
      return;
    }
    if (outcome === 'ok') state.recordProbeSuccess();
    else state.recordProbeFailure();
    if (stopping) return;
    scheduleReadiness(client, config, Math.max(0, PROBE_MIN_INTERVAL_MS - (clock.now() - startedAt)));
  }

  async function startup(): Promise<void> {
    let config: FoundationConfig;
    try {
      config = parseFoundationConfig(deps.env);
    } catch {
      return fail('config-refused');
    }
    if (stopping) return;
    startupTimer = clock.setTimer(() => fail('startup-timeout'), STARTUP_DEADLINE_MS);
    const startedAt = clock.now();
    const remaining = (): number => STARTUP_DEADLINE_MS - (clock.now() - startedAt);

    gate = new OperationGate(state, () => fail('operation-stuck'));

    try {
      owner = deps.createConnection({
        address: config.address,
        namespace: config.namespace,
        connectTimeout: CONNECT_TIMEOUT_MS,
        ...API_CONNECTION_EXTRAS,
      });
    } catch {
      return fail('connect-failed');
    }
    if (stopping) return;

    // Lazy connect + ensureConnected, local 5s cap; the promise stays tracked even if abandoned.
    const connectP = track(owner.connect());
    let connectTimer: unknown;
    const connectTimeout = new Promise<'timeout'>((r) => {
      connectTimer = clock.setTimer(() => r('timeout'), CONNECT_TIMEOUT_MS);
    });
    let client: unknown;
    try {
      const got = await raceStop(Promise.race([connectP, connectTimeout]));
      if (got === STOP) return;
      if (got === 'timeout') return fail('connect-timeout');
      client = got;
    } catch {
      return fail('connect-failed');
    } finally {
      clearTimer(connectTimer);
    }
    if (stopping) return;
    const native = client as MissionNativeClient;

    const verified = await verifyNamespace(startupPermit(), native, config, Math.min(CONNECT_TIMEOUT_MS, remaining()));
    if (stopping) return;
    if (verified === 'mismatch') return onMismatch();
    if (verified !== 'ok') return fail('namespace-unverified');

    const adapter = deps.createMissionClient({
      client: native,
      namespace: config.namespace,
      namespaceId: config.namespaceId,
      queue: config.queue,
      namespaceRefusal,
      onNamespaceMismatch: () => onMismatch(),
    });
    const module = foundationAppModule({
      state,
      gate,
      adapter,
      scopeContext: { connection: owner.connection, shutdownSignal: shutdownController.signal },
    });

    // Nest construction: ownership is recorded at resolution time, so a late app is disposed by teardown, never published.
    const appP = track(
      deps.createApp(module, NEST_FACTORY_OPTIONS).then((created) => {
        app = created;
        return created;
      }),
    );
    try {
      if ((await raceStop(appP)) === STOP) return;
    } catch {
      return fail('startup-failed');
    }
    if (stopping || app === undefined) return;

    try {
      app.setGlobalPrefix(API_PREFIX);
      app.use(createTransportGate());
      bounds = attachServerBounds(app.getHttpServer());
    } catch {
      return fail('transport-bounds-refused');
    }
    if (stopping) return;

    // Listen only after bound + verified readiness and with no signal latched.
    const listenP = track(app.listen(LISTEN_PORT, LISTEN_HOST));
    try {
      if ((await raceStop(listenP)) === STOP) return;
    } catch {
      return fail('listen-failed');
    }
    if (stopping) return;

    // Publish serving only now: bound, listening, namespace verified, no signal.
    state.markServing();
    state.recordProbeSuccess();
    state.noteProbeStarted();
    clearTimer(startupTimer);
    startupTimer = undefined;
    scheduleReadiness(native, config, PROBE_MIN_INTERVAL_MS);
  }

  startupDone = startup().catch(() => fail('startup-failed'));
  return finished;
}
