/**
 * Trusted native transport for the story-execution fixture (CONSTRUCTION 3.2, RECOVERY 2).
 *
 * discover / verify / submit / observeBound over an injected client-only connection owner.
 * Every RPC is bounded by min(5000ms, remaining decision budget) with an absolute deadline and an
 * abort signal; the timer only aborts and the actual call settlement is always awaited (never
 * Promise.race as settlement). No SDK default retry, no latest-Run lookup, no follow-runs, no
 * pagination. A successful start handle is never binding: only a fresh exact verification is.
 */
import type { Client } from '@temporalio/client';
import { WorkflowExecutionAlreadyStartedError } from '@temporalio/common';
import type { ClientConnectionOwner } from '@offscreen/temporal-runtime/client';
import {
  FIXTURE_QUEUE,
  FIXTURE_WORKFLOW_ID_PREFIX,
  FIXTURE_WORKFLOW_TYPE,
  isNativeNamespaceId,
  isNativeRunId,
  isSha256,
  parseStart,
  type NativeNamespaceId,
  type NativeRunId,
  type StartTuple,
} from '@offscreen/story-execution/contracts';
import {
  decodeExact,
  type BoundObservation,
  type Discovery,
  type DispatchSnapshot,
  type Observation,
  type Verification,
} from '@offscreen/story-execution/server';

export const RPC_CAP_MS = 5000;
export const START_EXECUTION_TIMEOUT = '600s';
const MAX_WORKFLOW_ID_LENGTH = 255;
const STARTED_EVENT = 1;
const STARTED_EVENT_NAME = 'EVENT_TYPE_WORKFLOW_EXECUTION_STARTED';
const ALL_EVENT_FILTER = 1; // HISTORY_EVENT_FILTER_TYPE_ALL_EVENT
const TERMINAL_STATUSES = new Set([
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'TERMINATED',
  'TIMED_OUT',
]);

export interface NativeTransport {
  discover(s: DispatchSnapshot, budgetMs: number): Promise<Observation>;
  verify(s: DispatchSnapshot, budgetMs: number): Promise<Observation>;
  submit(s: DispatchSnapshot, budgetMs: number): Promise<Observation>;
  observeBound(
    s: DispatchSnapshot,
    budgetMs: number,
  ): Promise<BoundObservation>;
  drain(): Promise<void>;
}

export type AdmittedNamespace = Readonly<{
  name: string;
  id: NativeNamespaceId;
}>;

type Rec = Record<string, unknown>;
function rec(value: unknown): Rec | null {
  return typeof value === 'object' && value !== null ? (value as Rec) : null;
}
function errorName(error: unknown): string {
  const name = rec(error)?.name;
  return typeof name === 'string' ? name : '';
}
/** Typed SDK not-found, or the actual service NOT_FOUND (5) of this exact call. Never a namespace error. */
function isNotFound(error: unknown): boolean {
  const name = errorName(error);
  if (name === 'WorkflowNotFoundError') return true;
  return name === 'ServiceError' && rec(error)?.code === 5;
}
function isDuplicate(error: unknown): boolean {
  return (
    error instanceof WorkflowExecutionAlreadyStartedError ||
    errorName(error) === 'WorkflowExecutionAlreadyStartedError'
  );
}

type Settled<T> =
  | { ok: true; value: T; late: boolean }
  | { ok: false; error: unknown; late: boolean };

type Context = Readonly<{
  snapshot: DispatchSnapshot;
  start: StartTuple;
  workflowId: string;
}>;

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

export function createNativeTransport(
  owner: ClientConnectionOwner,
  admittedNamespace: { name: string; id: NativeNamespaceId },
): NativeTransport {
  if (typeof owner !== 'object' || owner === null) {
    throw new Error('native-transport: owner required');
  }
  const admitted: AdmittedNamespace = Object.freeze({
    name: admittedNamespace?.name,
    id: admittedNamespace?.id,
  });
  if (
    typeof admitted.name !== 'string' ||
    admitted.name === '' ||
    !isNativeNamespaceId(admitted.id)
  ) {
    throw new Error('native-transport: admitted namespace invalid');
  }

  const inflight = new Set<Promise<unknown>>();
  /** Calls whose deadline passed before actual settlement; no new work while > 0. */
  let unsettledPastDeadline = 0;
  const started = new Set<string>(); // reservation IDs already used for a start attempt

  function track<T>(p: Promise<T>): Promise<T> {
    const settled = p.then(
      () => undefined,
      () => undefined,
    );
    inflight.add(settled);
    void settled.then(() => inflight.delete(settled));
    return p;
  }

  /** Validate every caller argument against the immutable admitted namespace/route. Throws before any RPC. */
  function validate(s: DispatchSnapshot, budgetMs: number): Context {
    if (
      typeof budgetMs !== 'number' ||
      !Number.isFinite(budgetMs) ||
      budgetMs <= 0
    ) {
      throw new Error('native-transport: budget must be finite positive');
    }
    const route = s?.route;
    if (
      !Array.isArray(route) ||
      route.length !== 6 ||
      route[0] !== admitted.id ||
      route[1] !== admitted.name ||
      typeof route[2] !== 'string' ||
      route[2].length === 0 ||
      route[2].length > MAX_WORKFLOW_ID_LENGTH ||
      !route[2].startsWith(FIXTURE_WORKFLOW_ID_PREFIX) ||
      route[3] !== FIXTURE_WORKFLOW_TYPE ||
      route[4] !== FIXTURE_QUEUE ||
      !isSha256(route[5])
    ) {
      throw new Error('native-transport: route not admitted');
    }
    const start = decodeExact(s.start, parseStart);
    if (
      start[1] !== s.scope?.operationId ||
      start[2] !== s.scope?.missionId ||
      start[3] !== s.captureSha ||
      start[4] !== route[5]
    ) {
      throw new Error('native-transport: start tuple does not match snapshot');
    }
    return { snapshot: s, start, workflowId: route[2] };
  }

  /** Monotonic decision deadline shared by every RPC of one transport call. */
  function deadlineOf(budgetMs: number): () => number {
    const end = performance.now() + budgetMs;
    return () => end - performance.now();
  }

  async function acquire(remaining: () => number): Promise<Client | null> {
    if (unsettledPastDeadline > 0 || remaining() <= 0) return null;
    try {
      // The owner bounds connect itself; the borrower is tracked until real settlement.
      const client = await track(owner.connect());
      return remaining() > 0 ? client : null;
    } catch {
      return null;
    }
  }

  /** One bounded RPC. Abort only on timer; always await the actual settlement. */
  async function rpc<T>(
    client: Client,
    remaining: () => number,
    fn: () => Promise<T>,
  ): Promise<Settled<T> | null> {
    const ms = Math.min(RPC_CAP_MS, remaining());
    if (unsettledPastDeadline > 0 || !(ms > 0)) return null;
    const controller = new AbortController();
    let expired = false;
    const call = track(
      client.connection.withAbortSignal(controller.signal, () =>
        client.connection.withDeadline(Date.now() + ms, fn),
      ),
    );
    const timer = setTimeout(() => {
      expired = true;
      unsettledPastDeadline += 1;
      controller.abort();
    }, ms);
    try {
      const value = await call;
      return { ok: true, value, late: expired };
    } catch (error) {
      return { ok: false, error, late: expired };
    } finally {
      clearTimeout(timer);
      if (expired) unsettledPastDeadline -= 1;
    }
  }

  function describe(
    client: Client,
    workflowId: string,
    runId: string | undefined,
  ) {
    return client.workflow
      .getHandle(workflowId, runId, { followRuns: false })
      .describe();
  }

  async function discover(
    s: DispatchSnapshot,
    budgetMs: number,
  ): Promise<Observation> {
    const ctx = validate(s, budgetMs);
    const remaining = deadlineOf(budgetMs);
    const unavailable = (): Observation => ({
      snapshot: s,
      kind: 'discover',
      evidence: { kind: 'unavailable' },
    });
    const client = await acquire(remaining);
    if (client === null) return unavailable();
    const settled = await rpc(client, remaining, () =>
      describe(client, ctx.workflowId, undefined),
    );
    if (settled === null) return unavailable();
    let evidence: Discovery;
    if (settled.ok) {
      // Any successful describe is positive (even if late or malformed); sticky commit follows.
      const runId = rec(settled.value)?.runId;
      evidence = {
        kind: 'positive',
        candidateRunId: isNativeRunId(runId) ? runId : null,
      };
    } else if (!settled.late && isNotFound(settled.error)) {
      evidence = { kind: 'absent' };
    } else {
      evidence = { kind: 'unavailable' };
    }
    return { snapshot: s, kind: 'discover', evidence };
  }

  /**
   * Exact-Run read: describe then first history event. Never absent, never a latest Run.
   * Returns running/terminal only when descriptor and original first event match exactly.
   */
  async function readExact(
    ctx: Context,
    runId: NativeRunId,
    budgetMs: number,
  ): Promise<'running' | 'terminal' | 'unavailable' | 'mismatch'> {
    const remaining = deadlineOf(budgetMs);
    const client = await acquire(remaining);
    if (client === null) return 'unavailable';
    const described = await rpc(client, remaining, () =>
      describe(client, ctx.workflowId, runId),
    );
    if (described === null || !described.ok || described.late)
      return 'unavailable';
    const d = rec(described.value);
    if (d === null) return 'mismatch';
    if (
      d.workflowId !== ctx.workflowId ||
      d.runId !== runId ||
      d.type !== FIXTURE_WORKFLOW_TYPE ||
      d.taskQueue !== FIXTURE_QUEUE
    ) {
      return 'mismatch';
    }
    const status = rec(d.status)?.name;
    if (status === 'CONTINUED_AS_NEW') return 'mismatch';
    const kind: 'running' | 'terminal' | null =
      status === 'RUNNING'
        ? 'running'
        : typeof status === 'string' && TERMINAL_STATUSES.has(status)
          ? 'terminal'
          : null;
    if (kind === null) return 'unavailable';

    const history = await rpc(client, remaining, () =>
      client.workflowService.getWorkflowExecutionHistory({
        namespace: admitted.name,
        execution: { workflowId: ctx.workflowId, runId },
        maximumPageSize: 1,
        skipArchival: true,
        waitNewEvent: false,
        historyEventFilterType: ALL_EVENT_FILTER,
      }),
    );
    if (history === null || !history.ok || history.late) return 'unavailable';
    const verdict = checkFirstEvent(history.value, ctx, runId);
    return verdict === 'ok' ? kind : verdict;
  }

  function checkFirstEvent(
    response: unknown,
    ctx: Context,
    runId: NativeRunId,
  ): 'ok' | 'unavailable' | 'mismatch' {
    const r = rec(response);
    if (r === null || r.archived === true) return 'unavailable';
    const raw = r.rawHistory;
    if (
      raw !== undefined &&
      raw !== null &&
      !(Array.isArray(raw) && raw.length === 0)
    ) {
      return 'unavailable';
    }
    const events = rec(r.history)?.events;
    if (!Array.isArray(events) || events.length === 0) return 'unavailable';
    // Batches over one event: only the first is used (no pagination).
    const first = rec(events[0]);
    if (first === null) return 'unavailable';
    if (String(rec(first)?.eventId) !== '1') return 'mismatch';
    if (
      first.eventType !== STARTED_EVENT &&
      first.eventType !== STARTED_EVENT_NAME
    ) {
      return 'mismatch';
    }
    const a = rec(first.workflowExecutionStartedEventAttributes);
    if (a === null) return 'mismatch';
    if (
      rec(a.workflowType)?.name !== FIXTURE_WORKFLOW_TYPE ||
      rec(a.taskQueue)?.name !== FIXTURE_QUEUE
    ) {
      return 'mismatch';
    }
    if (a.firstExecutionRunId !== runId || a.originalExecutionRunId !== runId) {
      return 'mismatch';
    }
    const nonEmpty = (v: unknown): boolean =>
      v !== undefined && v !== null && v !== '';
    if (
      nonEmpty(a.continuedExecutionRunId) ||
      nonEmpty(a.cronSchedule) ||
      nonEmpty(a.parentWorkflowNamespace) ||
      nonEmpty(a.parentWorkflowNamespaceId) ||
      a.parentWorkflowExecution != null ||
      (a.parentInitiatedEventId != null &&
        String(a.parentInitiatedEventId) !== '0') ||
      a.continuedFailure != null ||
      a.lastCompletionResult != null ||
      (a.attempt != null && Number(a.attempt) > 1)
    ) {
      return 'mismatch';
    }
    const retry = rec(a.retryPolicy);
    if (retry !== null && Number(rec(retry)?.maximumAttempts) !== 1)
      return 'mismatch';
    const payloads = rec(a.input)?.payloads;
    if (!Array.isArray(payloads) || payloads.length !== 1) return 'mismatch';
    const p = rec(payloads[0]);
    const metadata = rec(p?.metadata);
    const encoding = metadata?.encoding;
    if (
      metadata === null ||
      Object.keys(metadata).length !== 1 ||
      !(encoding instanceof Uint8Array) ||
      new TextDecoder().decode(encoding) !== 'json/plain'
    ) {
      return 'mismatch';
    }
    const data = p?.data;
    if (
      !(data instanceof Uint8Array) ||
      !bytesEqual(data, ctx.snapshot.start.bytes)
    ) {
      return 'mismatch';
    }
    try {
      const tuple = decodeExact(
        { bytes: data, sha256: ctx.snapshot.start.sha256 },
        parseStart,
      );
      return tuple[1] === ctx.start[1] &&
        tuple[2] === ctx.start[2] &&
        tuple[3] === ctx.start[3] &&
        tuple[4] === ctx.start[4]
        ? 'ok'
        : 'mismatch';
    } catch {
      return 'mismatch';
    }
  }

  async function verify(
    s: DispatchSnapshot,
    budgetMs: number,
  ): Promise<Observation> {
    const ctx = validate(s, budgetMs);
    const candidate = s.candidateRunId;
    if (!s.positiveSeen || candidate === null || !isNativeRunId(candidate)) {
      throw new Error(
        'native-transport: verify requires a positive snapshot with a candidate',
      );
    }
    const result = await readExact(ctx, candidate, budgetMs);
    const evidence: Verification =
      result === 'running' || result === 'terminal'
        ? { kind: result, runId: candidate }
        : result === 'mismatch'
          ? { kind: 'mismatch', candidateRunId: candidate }
          : { kind: 'unavailable' };
    return { snapshot: s, kind: 'verify', evidence };
  }

  async function observeBound(
    s: DispatchSnapshot,
    budgetMs: number,
  ): Promise<BoundObservation> {
    const ctx = validate(s, budgetMs);
    const bound = s.runId;
    if (bound === null || !isNativeRunId(bound)) {
      throw new Error('native-transport: observeBound requires a bound Run');
    }
    const kind = await readExact(ctx, bound, budgetMs);
    return { snapshot: s, kind };
  }

  async function submit(
    s: DispatchSnapshot,
    budgetMs: number,
  ): Promise<Observation> {
    const ctx = validate(s, budgetMs);
    if (s.count < 1 || s.reservationId === null || s.positiveSeen) {
      throw new Error(
        'native-transport: submit requires an unspent reservation snapshot',
      );
    }
    // One start attempt per reservation within this transport; a second call never reaches the SDK.
    if (started.has(s.reservationId)) {
      throw new Error(
        'native-transport: start already attempted for reservation',
      );
    }
    started.add(s.reservationId);
    const remaining = deadlineOf(budgetMs);
    const unavailable = (): Observation => ({
      snapshot: s,
      kind: 'start',
      evidence: { kind: 'unavailable' },
    });
    const client = await acquire(remaining);
    if (client === null) return unavailable();
    const arg = [...ctx.start];
    const settled = await rpc(client, remaining, () =>
      client.workflow.start(FIXTURE_WORKFLOW_TYPE, {
        workflowId: ctx.workflowId,
        taskQueue: FIXTURE_QUEUE,
        args: [arg],
        workflowIdReusePolicy: 'REJECT_DUPLICATE',
        workflowIdConflictPolicy: 'FAIL',
        workflowExecutionTimeout: START_EXECUTION_TIMEOUT,
        retry: { maximumAttempts: 1 },
      }),
    );
    if (settled === null) return unavailable();
    let evidence: Discovery;
    if (settled.ok) {
      // Actual acceptance is positive evidence even when late; it is never binding.
      const runId = rec(settled.value)?.firstExecutionRunId;
      evidence = {
        kind: 'positive',
        candidateRunId: isNativeRunId(runId) ? runId : null,
      };
    } else if (isDuplicate(settled.error)) {
      evidence = { kind: 'positive', candidateRunId: null };
    } else {
      evidence = { kind: 'unavailable' };
    }
    return { snapshot: s, kind: 'start', evidence };
  }

  async function drain(): Promise<void> {
    while (inflight.size > 0) {
      await Promise.all([...inflight]);
    }
  }

  return Object.freeze({ discover, verify, submit, observeBound, drain });
}
