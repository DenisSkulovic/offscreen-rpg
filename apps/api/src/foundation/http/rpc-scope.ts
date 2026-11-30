import type { MonotonicNow } from '../health/state.js';
import { defaultMonotonicNow } from '../health/state.js';
import type { OperationPermit } from './operation-gate.js';

/** Minimal Connection surface (subset of @temporalio/client Connection). Injectable for offline tests. */
export interface ConnectionLike {
  withAbortSignal<T>(abortSignal: AbortSignal, fn: () => Promise<T>): Promise<T>;
  withDeadline<T>(deadline: number | Date, fn: () => Promise<T>): Promise<T>;
}

export const OPERATION_BUDGET_MS = 12_000;
export const RPC_CAP_MS = 5_000;
export const ABORT_GRACE_MS = 1_000;

export type WallNow = () => number;
export const defaultWallNow: WallNow = () => Date.now();

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}
export const defaultTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export type RpcRefusalReason =
  | 'budget-exhausted' // no native call was made
  | 'aborted-before-call' // no native call was made
  | 'operation-deadline'
  | 'shutdown'
  | 'rpc-timeout'
  | 'disconnected';

export type RpcResult<T> =
  | Readonly<{ ok: true; value: T }>
  /** Native call failed on its own; the error is for server-side classification only. */
  | Readonly<{ ok: false; kind: 'native-error'; error: unknown }>
  /** Local classified refusal. `dispatched` true: native call was made and its outcome is uncertain. */
  | Readonly<{ ok: false; kind: 'refused'; reason: RpcRefusalReason; dispatched: boolean; stuck: boolean }>;

export interface RpcScopeOptions {
  permit: OperationPermit;
  connection: ConnectionLike;
  /** Process abort-at-deadline signal (shutdown hard deadline). */
  shutdownSignal?: AbortSignal;
  /** Request/socket observation. Ignored for a submit once dispatched; never used for probes. */
  disconnectSignal?: AbortSignal;
  /** Absolute operation budget; defaults to 12000 (requests). Probe/startup pass their own explicit budget. */
  operationBudgetMs?: number;
  rpcCapMs?: number;
  abortGraceMs?: number;
  monotonicNow?: MonotonicNow;
  wallNow?: WallNow;
  timers?: Timers;
}

export interface RpcCallOptions {
  /** This RPC is the externally effective submit dispatch: socket disconnect must not abort it. */
  dispatches?: boolean;
}

export interface RpcScope {
  /** Absolute monotonic deadline of the admitted chain. */
  readonly deadlineAt: number;
  rpc<T>(fn: () => Promise<T>, options?: RpcCallOptions): Promise<RpcResult<T>>;
  /** Clear the operation timer and listeners. Call when the admitted chain ends. Never closes the connection. */
  dispose(): void;
}

export function createRpcScope(opts: RpcScopeOptions): RpcScope {
  const { permit, connection } = opts;
  const monotonicNow = opts.monotonicNow ?? defaultMonotonicNow;
  const wallNow = opts.wallNow ?? defaultWallNow;
  const timers = opts.timers ?? defaultTimers;
  const rpcCap = opts.rpcCapMs ?? RPC_CAP_MS;
  const grace = opts.abortGraceMs ?? ABORT_GRACE_MS;
  const budget = opts.operationBudgetMs ?? OPERATION_BUDGET_MS;

  const deadlineAt = monotonicNow() + budget;
  const operationController = new AbortController();
  const operationTimer = timers.set(() => operationController.abort(), budget);
  let disposed = false;
  let dispatched = false;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    timers.clear(operationTimer);
  };

  const refused = (reason: RpcRefusalReason, wasDispatched: boolean, stuck = false): RpcResult<never> => ({
    ok: false,
    kind: 'refused',
    reason,
    dispatched: wasDispatched,
    stuck,
  });

  async function rpc<T>(fn: () => Promise<T>, call: RpcCallOptions = {}): Promise<RpcResult<T>> {
    const remainingMs = deadlineAt - monotonicNow();
    if (disposed || remainingMs <= 0) return refused('budget-exhausted', false);

    const includeDisconnect =
      opts.disconnectSignal !== undefined && permit.kind !== 'probe' && !(permit.kind === 'submit' && (dispatched || call.dispatches));

    const rpcBudgetMs = Math.min(rpcCap, remainingMs); // computed once; native deadline and local timer share it
    const nativeDeadline = wallNow() + rpcBudgetMs;

    const rpcController = new AbortController();
    const candidates: Array<{ reason: RpcRefusalReason; signal: AbortSignal | undefined }> = [
      { reason: 'shutdown', signal: opts.shutdownSignal },
      { reason: 'operation-deadline', signal: operationController.signal },
      { reason: 'rpc-timeout', signal: rpcController.signal },
      { reason: 'disconnected', signal: opts.disconnectSignal },
    ];
    const sources = candidates.filter(
      (s): s is { reason: RpcRefusalReason; signal: AbortSignal } =>
        s.signal !== undefined && (s.reason !== 'disconnected' || includeDisconnect),
    );
    const classify = (): RpcRefusalReason => sources.find((s) => s.signal.aborted)?.reason ?? 'operation-deadline';

    if (sources.some((s) => s.signal.aborted)) return refused('aborted-before-call', false);

    const composed = AbortSignal.any(sources.map((s) => s.signal));
    if (call.dispatches) dispatched = true;

    let rpcTimer: unknown;
    let onAbort: (() => void) | undefined;
    const cleanup = () => {
      if (rpcTimer !== undefined) timers.clear(rpcTimer);
      rpcTimer = undefined;
      if (onAbort) composed.removeEventListener('abort', onAbort);
      onAbort = undefined;
    };

    // Actual native promise, captured synchronously; one abort scope around one deadline scope.
    let actual: Promise<T>;
    try {
      actual = connection.withAbortSignal(composed, () => connection.withDeadline(nativeDeadline, fn));
    } catch (error) {
      actual = Promise.reject(error);
    }
    permit.track(actual); // attaches rejection observer (then(done, done)) before any race
    const settled: Promise<void> = actual.then(
      () => undefined,
      () => undefined,
    );

    const aborted = new Promise<'aborted'>((resolve) => {
      onAbort = () => resolve('aborted');
      composed.addEventListener('abort', onAbort, { once: true });
      rpcTimer = timers.set(() => rpcController.abort(), rpcBudgetMs);
    });

    const outcome = await Promise.race([
      actual.then(
        (value) => ({ tag: 'value' as const, value }),
        (error: unknown) => ({ tag: 'error' as const, error }),
      ),
      aborted.then(() => ({ tag: 'aborted' as const })),
    ]);

    if (outcome.tag === 'value') {
      cleanup();
      return { ok: true, value: outcome.value };
    }
    if (outcome.tag === 'error') {
      cleanup();
      if (composed.aborted) return refused(classify(), true);
      return { ok: false, kind: 'native-error', error: outcome.error };
    }

    // Abort won: classified local refusal. Wait <= grace for actual settlement; never release/cancel/retry.
    const reason = classify();
    let graceTimer: unknown;
    const settledInGrace = await Promise.race([
      settled.then(() => true),
      new Promise<boolean>((resolve) => {
        graceTimer = timers.set(() => resolve(false), grace);
      }),
    ]);
    timers.clear(graceTimer);
    cleanup();
    if (!settledInGrace) {
      permit.reportStuck(); // permit and tracked promise stay until actual settlement
      return refused(reason, true, true);
    }
    return refused(reason, true);
  }

  return { deadlineAt, rpc, dispose };
}
