import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  WorkflowExecutionAlreadyStartedError,
  WorkflowIdConflictPolicy,
  WorkflowIdReusePolicy,
} from '@temporalio/client';
import { assertQualificationNamespaceAdmission } from '../../../../infra/platform/temporal/namespaces.mjs';
import { openTemporalHost } from '../dist/index.js';
import { createProbeActivities, PROBE_MODES, PROBE_RESULT } from './probe-activity.mjs';
import { createTraceSession, EXPORTER_NEGATIVE_CASE, exportCase, REQUIRED_CASES, summarizeTraceReceipt } from './traces.mjs';

export const WORKFLOW_TYPE = 'executionProbeV1';
export const RELEASE_SIGNAL = 'execution-probe-release';
export const RETENTION_SECONDS = 86400;
export const LIMITS = Object.freeze({
  suiteMs: 180_000,
  workflowExecutionTimeoutMs: 60_000,
  checkpointMs: 20_000,
  resultMs: 65_000,
});

const DEFAULT_WORKFLOWS_PATH = fileURLToPath(new URL('./execution-probe.workflow.ts', import.meta.url));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

export function assertProbeMode(mode) {
  if (!PROBE_MODES.includes(mode)) throw new Error('unrecognized-probe-mode');
  return mode;
}

// SDK 1.24 fetchHistory() returns numeric protobuf EventType values.
// The three history predicates also accept exact symbolic fixture names.
const HISTORY_EVENT_TYPES = Object.freeze({
  WORKFLOW_TASK_COMPLETED: 7,
  ACTIVITY_TASK_SCHEDULED: 10,
  ACTIVITY_TASK_COMPLETED: 12,
});

function matches(event, suffix) {
  const type = event?.eventType;
  return (typeof type === 'number' && type === HISTORY_EVENT_TYPES[suffix]) ||
    type === suffix || type === `EVENT_TYPE_${suffix}`;
}

/** Physical observations for exactly one execution (workflow id and run id both required). */
export function scopeProbeObservations(observations, execution) {
  assert(execution?.workflowId && execution?.runId, 'execution identity required');
  return (observations ?? []).filter(
    (item) => item.workflowId === execution.workflowId && item.runId === execution.runId,
  );
}

/** History-derived counts only; never a physical attempt count. */
export function summarizeProbeHistory(history, observations, execution) {
  const events = history?.events ?? [];
  const scheduled = [];
  const completions = [];
  for (const event of events) {
    if (matches(event, 'ACTIVITY_TASK_SCHEDULED')) {
      const attrs = event.activityTaskScheduledEventAttributes ?? {};
      scheduled.push({ eventId: event.eventId, name: attrs.activityType?.name ?? '', activityId: attrs.activityId ?? '' });
    }
    if (matches(event, 'ACTIVITY_TASK_COMPLETED')) {
      const attrs = event.activityTaskCompletedEventAttributes ?? {};
      completions.push({ eventId: event.eventId, scheduledEventId: attrs.scheduledEventId });
    }
  }
  return {
    workflowId: execution.workflowId,
    runId: execution.runId,
    eventCount: events.length,
    scheduled,
    completions,
    workflowTaskCompleted: events.filter((event) => matches(event, 'WORKFLOW_TASK_COMPLETED')).map((event) => event.eventId),
    observations: scopeProbeObservations(observations, execution),
  };
}

function probeScheduled(summary) {
  return summary.scheduled.filter((item) => item.name === 'probeActivity');
}

/**
 * Settled checkpoint: exactly one scheduled probe Activity whose completion (matched by scheduled event id as a string)
 * is followed by a WorkflowTaskCompleted (compared numerically), and no schedule after that completion.
 */
export function probeSettled(summary) {
  const scheduled = probeScheduled(summary);
  if (scheduled.length !== 1) return false;
  const completed = summary.completions.filter((item) => String(item.scheduledEventId) === String(scheduled[0].eventId));
  if (completed.length !== 1) return false;
  const completionId = Number(completed[0].eventId);
  const taskAfter = summary.workflowTaskCompleted.some((eventId) => Number(eventId) > completionId);
  const laterSchedule = summary.scheduled.some((item) => Number(item.eventId) > completionId);
  return taskAfter && !laterSchedule;
}

export function physical(summary, phase) {
  return summary.observations.filter((item) => item.phase === phase);
}

/** Asserts exact physical starts with attempt list (actual observations, not history). */
export function assertPhysicalAttempts(summary, attempts) {
  const starts = physical(summary, 'start').map((item) => item.attempt);
  assert(
    starts.length === attempts.length && starts.every((value, index) => value === attempts[index]),
    `physical attempts ${JSON.stringify(starts)} != ${JSON.stringify(attempts)}`,
  );
}

/** Native duplicate refusal for the exact original workflow id; the original run must be unchanged. */
export function assertDuplicateRefusal(error, original, before, after) {
  assert(error instanceof WorkflowExecutionAlreadyStartedError, 'duplicate sdk error');
  assert(error.workflowId === original.workflowId, 'duplicate workflow id');
  assert(before.runId === original.runId && after.runId === original.runId, 'duplicate original run changed');
  assert(after.eventCount === before.eventCount, 'duplicate history changed');
  assert(probeScheduled(after).length === probeScheduled(before).length, 'duplicate schedule');
  assert(physical(after, 'start').length === physical(before, 'start').length, 'duplicate physical start');
}

function deferred(ms, message) {
  let timer;
  const promise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return { promise, clear: () => clearTimeout(timer) };
}

const TERMINAL_STATUSES = new Set(['COMPLETED', 'FAILED', 'CANCELLED', 'TERMINATED', 'TIMED_OUT', 'CONTINUED_AS_NEW']);

/** Cleanup settlement: an acknowledged cancel RPC is not settlement; only a described terminal status is. */
async function settleOwned(handle, ms) {
  const bound = deferred(ms, 'cleanup-deadline');
  let over = false;
  try {
    const poll = (async () => {
      let cancelled = false;
      while (!over) {
        const status = String((await handle.describe())?.status?.name ?? '');
        if (TERMINAL_STATUSES.has(status)) return cancelled ? 'cancelled' : 'settled';
        if (!cancelled) {
          await handle.cancel();
          cancelled = true;
        } else {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
      throw new Error('cleanup-deadline');
    })();
    poll.catch(() => undefined);
    return await Promise.race([poll, bound.promise]);
  } finally {
    over = true;
    bound.clear();
  }
}

function nativeName(description) {
  return String(description?.status?.name ?? '');
}

/** Compares the actual native namespace response with the in-process admission. */
export async function verifyEndpointNamespace(client, admission) {
  const response = await client.workflowService.describeNamespace({ namespace: admission.name });
  const info = response?.namespaceInfo;
  const seconds = Number(response?.config?.workflowExecutionRetentionTtl?.seconds ?? Number.NaN);
  assert(info?.name === admission.name, 'endpoint-namespace-name-mismatch');
  assert(info?.id === admission.id, 'endpoint-namespace-id-mismatch');
  assert(seconds === RETENTION_SECONDS, 'endpoint-namespace-retention-mismatch');
}

const NAMESPACE_ADMISSION_REFUSED = 'admission-refused';
export const CUSTODY_FAILED = 'custody-journal-failed';

/**
 * Consumer side of the runner's incremental custody journal (IR-H01). `intent` runs before a mutation and throws when
 * the append fails (the operation is then not performed). `result` runs after one and fails the qualification.
 * `best` is for cleanup of already acknowledged owned resources: it never blocks the cleanup and never adopts.
 * Once any append fails, no new intent is accepted.
 */
export function createCustody(recordCustody, consumer, base = {}) {
  let failure = null;
  const append = (event, fields) => {
    const row = { event, consumer, ...base };
    for (const [key, value] of Object.entries(fields ?? {})) if (value !== undefined) row[key] = value;
    try {
      return recordCustody(row);
    } catch {
      failure ??= new Error(CUSTODY_FAILED);
      throw failure;
    }
  };
  return {
    failed: () => failure,
    /** `cleanup` intents for acknowledged owned handles proceed even after a journal failure (never new work). */
    intent(event, fields, cleanup = false) {
      if (failure && !cleanup) throw failure;
      if (!cleanup) return append(event, fields);
      try {
        return append(event, fields);
      } catch {
        return undefined;
      }
    },
    result(event, operationId, fields) {
      return append(event, { ...fields, operationId: Number.isInteger(operationId) ? operationId : undefined });
    },
    best(event, operationId, fields) {
      try {
        append(event, { ...fields, operationId: Number.isInteger(operationId) ? operationId : undefined });
      } catch {
        // recorded as the custody failure; cleanup continues for acknowledged owned handles only
      }
    },
  };
}

/**
 * Guarded consumer entry. Requires an in-process admission object (rechecked here) and the runner's
 * custody callback and attempt identity (journal wiring: DE-E1-02 T03). Nothing is opened before checks.
 * `deps` is a test seam for fakes only; it carries no alternate authority.
 */
export async function runProbeQualification(admission, options = {}, deps = {}) {
  const { address, recordCustody, attemptId } = options ?? {};
  const assertAdmission = deps.assertAdmission ?? assertQualificationNamespaceAdmission;
  const openHost = deps.openHost ?? openTemporalHost;
  const workflowsPath = deps.workflowsPath ?? DEFAULT_WORKFLOWS_PATH;
  const createActivities = deps.createActivities ?? createProbeActivities;
  const limits = { ...LIMITS, ...(deps.limits ?? {}) };
  const verifyNamespace = deps.verifyNamespace ?? verifyEndpointNamespace;
  const onlyNormal = deps.only === 'normal';
  // Telemetry is local-only and never changes native behavior: stamping, boundary timing and finalization.
  const traceOn = options?.trace === true || onlyNormal;
  const trace = traceOn
    ? createTraceSession({
        cases: onlyNormal ? [EXPORTER_NEGATIVE_CASE] : REQUIRED_CASES.filter((item) => item.suite === 'probe'),
        clock: deps.clock,
      })
    : null;
  const normalTrace = onlyNormal ? 'exporter-negative' : 'plain-normal';
  const timed = (name, key, spanName, operation) => (trace ? trace.timed(name, key, spanName, operation) : operation());

  if (typeof recordCustody !== 'function' || typeof attemptId !== 'string' || attemptId === '') {
    throw new Error(NAMESPACE_ADMISSION_REFUSED);
  }
  if (typeof address !== 'string' || address === '') throw new Error(NAMESPACE_ADMISSION_REFUSED);
  const checked = assertAdmission(admission);
  if (checked !== admission) throw new Error(NAMESPACE_ADMISSION_REFUSED);

  const custody = createCustody(recordCustody, 'probe', { namespaceId: admission.id });
  const host = await openHost({ address, namespace: admission.name });
  const queue = `execution-probe-e1-${randomUUID()}`;
  const prefix = `execution-probe-e1-${randomUUID()}`;
  const state = { generations: [], termination: undefined, owned: [], current: null, ambiguous: [] };
  const receipt = { namespace: admission.name, namespaceId: admission.id, queue, cases: [], status: 'failed' };
  const suiteDeadline = Date.now() + limits.suiteMs;

  const observations = () => state.generations.flat();

  /** Race an ongoing client await against the current generation failing and a deadline. */
  async function guard(promise, ms, label) {
    const remaining = suiteDeadline - Date.now();
    assert(remaining > 0, 'suite-deadline');
    const timeout = deferred(Math.min(ms, remaining), `${label}-deadline`);
    const termination = state.termination;
    const failure = termination
      ? termination.then(() => new Promise(() => undefined)) // intentional stop resolves; never an outcome
      : new Promise(() => undefined);
    try {
      return await Promise.race([promise, timeout.promise, failure]);
    } finally {
      timeout.clear();
    }
  }

  async function startWorker() {
    if (state.generations.length > 0) {
      // replacement: recheck the strict admission (target and namespace) before another Worker
      if (assertAdmission(admission) !== admission) throw new Error(NAMESPACE_ADMISSION_REFUSED);
    }
    const generation = state.generations.length + 1;
    const op = custody.intent('worker-start-intent', { queue, generation });
    const bucket = [];
    state.generations.push(bucket);
    let running;
    try {
      running = await host.startWorker({
        taskQueue: queue,
        workflowsPath,
        activities: createActivities((item) => bucket.push(trace ? trace.stamp({ ...item, workerGeneration: generation }) : { ...item, workerGeneration: generation })),
      });
    } catch (error) {
      custody.best('worker-start-result', op, { queue, generation, outcome: 'failed' });
      throw error;
    }
    state.termination = running.termination;
    custody.result('worker-start-result', op, { queue, generation, outcome: 'started' });
  }

  async function stopWorker() {
    const generation = state.generations.length;
    const op = custody.intent('cleanup-intent', { target: 'worker', queue, generation }, true);
    try {
      await host.stopWorker();
    } catch (error) {
      custody.best('cleanup-result', op, { target: 'worker', queue, generation, outcome: 'failed' });
      throw error;
    }
    custody.result('cleanup-result', op, { target: 'worker', queue, generation, outcome: 'settled' });
  }

  function adoptRun(workflowId, runId) {
    const exact = host.client.workflow.getHandle(workflowId, runId, { followRuns: false });
    const run = { workflowId, runId, mode: undefined, handle: exact, settled: false };
    state.owned.push(run);
    return run;
  }

  async function startRun(mode, traceName) {
    assertProbeMode(mode);
    const workflowId = `${prefix}-${state.owned.length + 1}`;
    const base = { queue, workflowId };
    if (state.unexpectedRun) throw new Error('unexpected-acknowledged-run');
    const op = custody.intent('workflow-start-intent', { ...base, kind: 'fresh' });
    // The acknowledgment is journaled inside the native promise continuation, before scenario code sees the handle.
    const pending = host.client.workflow.start(WORKFLOW_TYPE, {
      taskQueue: queue,
      workflowId,
      args: [mode],
      workflowIdReusePolicy: WorkflowIdReusePolicy.REJECT_DUPLICATE,
      workflowIdConflictPolicy: WorkflowIdConflictPolicy.FAIL,
      workflowExecutionTimeout: limits.workflowExecutionTimeoutMs,
    }).then(
      (started) => {
        const runId = started.firstExecutionRunId;
        if (typeof runId !== 'string' || runId === '') {
          custody.best('workflow-start-result', op, { ...base, outcome: 'uncertain', reason: 'missing-run-id' });
          state.ambiguous.push(workflowId);
          throw new Error('missing first execution run id');
        }
        const run = adoptRun(workflowId, runId);
        run.mode = mode;
        custody.result('workflow-start-result', op, { ...base, runId, outcome: 'acknowledged' });
        return run;
      },
      (error) => {
        const refused = error instanceof WorkflowExecutionAlreadyStartedError;
        custody.best('workflow-start-result', op, { ...base, outcome: refused ? 'refused' : 'uncertain' });
        if (!refused) state.ambiguous.push(workflowId);
        throw error;
      },
    );
    pending.catch(() => undefined);
    let run;
    try {
      run = await (traceName
        ? timed(traceName, 'start', 'execution.probe.start', () => guard(pending, limits.checkpointMs, 'start'))
        : guard(pending, limits.checkpointMs, 'start'));
    } catch (error) {
      // Deadline or host failure before acknowledgment: never resend, report as a potential residual.
      if (!state.ambiguous.includes(workflowId) && !(error instanceof WorkflowExecutionAlreadyStartedError)) state.ambiguous.push(workflowId);
      throw error;
    }
    if (trace && traceName) trace.bindCase(traceName, { workflowId: run.workflowId, runId: run.runId });
    const described = await guard(run.handle.describe(), limits.checkpointMs, 'describe');
    assert(described.workflowId === workflowId && described.runId === run.runId, 'described identity');
    return run;
  }

  async function history(run) {
    const described = await guard(run.handle.describe(), limits.checkpointMs, 'describe');
    assert(described.runId === run.runId && described.workflowId === run.workflowId, 'history identity');
    const events = await guard(run.handle.fetchHistory(), limits.checkpointMs, 'history');
    return summarizeProbeHistory(events, observations(), { workflowId: run.workflowId, runId: run.runId });
  }

  async function result(run, traceName) {
    const call = () => guard(run.handle.result(), limits.resultMs, 'result');
    const outcome = await (traceName ? timed(traceName, 'result', 'execution.probe.result', call) : call());
    run.settled = true;
    return outcome;
  }

  async function waitFor(predicate, ms, label) {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      if (await predicate()) return;
      await guard(new Promise((resolve) => setTimeout(resolve, 100)), ms, label);
    }
    throw new Error(`${label}-deadline`);
  }

  async function duplicate(run, mode, traceName, key) {
    const call = () => duplicateNative(run, mode);
    if (!trace || !traceName) return call();
    const startNs = String(BigInt(Date.now()) * 1_000_000n);
    const error = await call();
    // Actual client result mapping: a native refusal is an error outcome; an unexpected acknowledgment is not.
    trace.mark(traceName, key, 'execution.probe.duplicate', startNs, String(BigInt(Date.now()) * 1_000_000n), error ? 'error' : 'ok');
    return error;
  }

  async function duplicateNative(run, mode) {
    const base = { queue, workflowId: run.workflowId };
    const op = custody.intent('workflow-start-intent', { ...base, kind: 'duplicate', originalRunId: run.runId });
    const pending = host.client.workflow.start(WORKFLOW_TYPE, {
      taskQueue: queue,
      workflowId: run.workflowId,
      args: [mode],
      workflowIdReusePolicy: WorkflowIdReusePolicy.REJECT_DUPLICATE,
      workflowIdConflictPolicy: WorkflowIdConflictPolicy.FAIL,
      workflowExecutionTimeout: limits.workflowExecutionTimeoutMs,
    }).then(
      (started) => {
        // Unexpected acknowledged new run: owned exact run, never a replacement of the original handle.
        const newRunId = started.firstExecutionRunId;
        state.unexpectedRun = true;
        if (typeof newRunId === 'string' && newRunId !== '') {
          adoptRun(run.workflowId, newRunId);
          custody.result('workflow-start-result', op, {
            ...base, kind: 'duplicate', runId: newRunId, originalRunId: run.runId, outcome: 'unexpected-acknowledged',
          });
        } else {
          custody.best('workflow-start-result', op, { ...base, kind: 'duplicate', originalRunId: run.runId, outcome: 'uncertain' });
        }
        return started;
      },
      (error) => {
        const refused = error instanceof WorkflowExecutionAlreadyStartedError;
        custody.best('workflow-start-result', op, {
          ...base,
          kind: 'duplicate',
          originalRunId: run.runId,
          existingRunId: refused ? run.runId : undefined,
          outcome: refused ? 'refused' : 'uncertain',
        });
        throw error;
      },
    );
    pending.catch(() => undefined);
    try {
      await guard(pending, limits.checkpointMs, 'duplicate');
      return null;
    } catch (error) {
      return error;
    }
  }

  async function releaseAndSettle(run) {
    await guard(run.handle.signal(RELEASE_SIGNAL), limits.checkpointMs, 'signal');
    return result(run);
  }

  const cases = [];
  async function check(name, body) {
    try {
      cases.push({ name, status: 'pass', ...(await body()) });
    } catch (error) {
      cases.push({ name, status: 'fail', message: String(error?.message ?? 'failed').slice(0, 300) });
      throw error;
    }
  }

  let primary;
  const cleanupErrors = [];
  try {
    await verifyNamespace(host.client, admission);
    await startWorker();

    let normalRun;
    await check('normal', async () => {
      normalRun = await startRun('normal', normalTrace);
      assert((await result(normalRun, normalTrace)) === PROBE_RESULT, 'normal result');
      const summary = await history(normalRun);
      assertPhysicalAttempts(summary, [1]);
      assert(physical(summary, 'completed').length === 1, 'normal terminal');
      assert(probeScheduled(summary).length === 1 && summary.completions.length === 1, 'normal history counts');
      return { workflowId: normalRun.workflowId, runId: normalRun.runId };
    });

    if (!onlyNormal) {
    await check('retry-once', async () => {
      const run = await startRun('retry-once', 'plain-retry');
      assert((await result(run, 'plain-retry')) === PROBE_RESULT, 'retry result');
      const summary = await history(run);
      assertPhysicalAttempts(summary, [1, 2]);
      assert(physical(summary, 'failed').length === 1 && physical(summary, 'completed').length === 1, 'retry observations');
      assert(probeScheduled(summary).length === 1 && summary.completions.length === 1, 'retry history counts');
      const described = await guard(run.handle.describe(), limits.checkpointMs, 'describe');
      assert(described.runId === run.runId, 'retry same run');
      return { workflowId: run.workflowId, runId: run.runId };
    });

    let replacementRun;
    await check('duplicate-active', async () => {
      const run = await startRun('hold-after-activity', 'plain-replacement');
      replacementRun = run;
      await timed('plain-replacement', 'wait', 'execution.probe.wait', () =>
        waitFor(async () => probeSettled(await history(run)), limits.checkpointMs, 'checkpoint'),
      );
      const before = await history(run);
      const error = await duplicate(run, 'hold-after-activity', 'plain-replacement', 'duplicate.active');
      const after = await history(run);
      assertDuplicateRefusal(error, run, before, after);
      assert(nativeName(await guard(run.handle.describe(), limits.checkpointMs, 'describe')) === 'RUNNING', 'original running');
      return { workflowId: run.workflowId, runId: run.runId, historyEventCount: after.eventCount };
    });

    await check('settled-restart', async () => {
      const run = replacementRun;
      assert(run, 'active duplicate run required');
      const settled = await history(run);
      assertPhysicalAttempts(settled, [1]);
      await timed('plain-replacement', 'worker.stop', 'execution.worker.stop', () => stopWorker());
      await timed('plain-replacement', 'worker.start', 'execution.worker.start', () => startWorker());
      await guard(run.handle.signal(RELEASE_SIGNAL), limits.checkpointMs, 'signal');
      assert((await result(run, 'plain-replacement')) === PROBE_RESULT, 'restart result');
      const summary = await history(run);
      const described = await guard(run.handle.describe(), limits.checkpointMs, 'describe');
      assert(described.runId === run.runId, 'restart same run');
      assertPhysicalAttempts(summary, [1]);
      assert(
        scopeProbeObservations(state.generations[1], run).length === 0 &&
          scopeProbeObservations(state.generations[0], run).length === physical(summary, 'start').length + physical(summary, 'completed').length,
        'restart generations',
      );
      assert(probeScheduled(summary).length === 1 && summary.completions.length === 1, 'restart history counts');
      return { workflowId: run.workflowId, runId: run.runId, historyEventCount: summary.eventCount };
    });

    await check('duplicate-closed', async () => {
      const run = replacementRun;
      assert(run, 'completed replacement run required');
      const before = await history(run);
      const error = await duplicate(run, 'normal', 'plain-replacement', 'duplicate.closed');
      const after = await history(run);
      assertDuplicateRefusal(error, run, before, after);
      assert(nativeName(await guard(run.handle.describe(), limits.checkpointMs, 'describe')) === 'COMPLETED', 'original completed');
      return { workflowId: run.workflowId, runId: run.runId, historyEventCount: after.eventCount };
    });
    }
    receipt.status = 'passed';
  } catch (error) {
    primary = error;
    receipt.status = 'failed';
  } finally {
    // Settle only still-open owned handles, bounded; never touch foreign runs. A cancel RPC alone is not settlement.
    for (const run of state.owned) {
      if (run.settled) continue;
      const op = custody.intent('cleanup-intent', { target: 'run', queue, workflowId: run.workflowId, runId: run.runId }, true);
      let outcome;
      try {
        outcome = await settleOwned(run.handle, limits.checkpointMs);
        run.cleaned = true;
      } catch (error) {
        outcome = 'uncertain';
        cleanupErrors.push(String(error?.message ?? 'cleanup-failed').slice(0, 120));
      }
      custody.best('cleanup-result', op, { target: 'run', queue, workflowId: run.workflowId, runId: run.runId, outcome });
    }
    const hostOp = custody.intent('cleanup-intent', { target: 'host', queue }, true);
    try {
      await host.close();
      custody.best('cleanup-result', hostOp, { target: 'host', queue, outcome: 'settled' });
    } catch (error) {
      custody.best('cleanup-result', hostOp, { target: 'host', queue, outcome: 'failed' });
      cleanupErrors.push(String(error?.message ?? 'host-close-failed').slice(0, 120));
      primary ??= error;
      receipt.status = 'failed';
    }
  }
  const unsettled = state.owned.filter((run) => !run.settled && !run.cleaned);
  if (unsettled.length > 0 || state.ambiguous.length > 0 || cleanupErrors.length > 0) {
    // Native status cannot pass with an unresolved acknowledged execution, failed cleanup or uncertain start.
    receipt.status = 'failed';
    primary ??= new Error(state.ambiguous.length > 0 ? 'ambiguous-start' : 'cleanup-unsettled');
  }
  if (cleanupErrors.length > 0) receipt.cleanupFailures = cleanupErrors.slice(0, 8);
  if (state.ambiguous.length > 0) receipt.ambiguousStarts = [...state.ambiguous];
  if (custody.failed()) {
    primary ??= custody.failed();
    receipt.status = 'failed';
  }
  if (trace) {
    // Quiescence: every case assertion done, final Worker stopped, runs settled, host closed (finally above).
    const quiescent = receipt.status === 'passed' && state.owned.every((run) => run.settled);
    let sealed;
    try {
      sealed = trace.finalize({ quiescent, buckets: state.generations });
      const exports = [];
      for (const item of sealed.cases) {
        // At most one bounded request per valid required trace; the exporter negative is never queried.
        exports.push(await exportCase(deps.fetch ?? (options?.trace === true ? globalThis.fetch : undefined), item));
      }
      receipt.trace = { ...summarizeTraceReceipt(sealed, trace), exports };
      if (onlyNormal) {
        const first = exports[0];
        receipt.trace.status = receipt.trace.status === 'local-valid' && first?.status !== 'exported' ? 'export-failed' : receipt.trace.status;
        if (receipt.status === 'passed' && receipt.trace.status !== 'export-failed') {
          primary ??= new Error('exporter-negative-not-observed');
          receipt.status = 'failed';
        }
      }
    } catch (error) {
      receipt.trace = { status: 'adapter-fault', queried: false, reason: String(error?.message ?? 'fault').slice(0, 120) };
    }
  }
  receipt.cases = cases;
  receipt.residuals = state.owned.filter((run) => !run.settled && !run.cleaned).map((run) => ({ workflowId: run.workflowId, runId: run.runId }));
  if (primary) receipt.failure = String(primary?.message ?? 'failed').slice(0, 300);
  return receipt;
}

/**
 * One plain normal case in the same admitted namespace (fresh queue and IDs) with an injected rejecting exporter.
 * `deps.fetch` is a test-only constructor dependency; there is no alternative endpoint. The trace is not queried.
 */
export function runProbeExporterNegative(admission, options = {}, deps = {}) {
  return runProbeQualification(admission, options, { ...deps, only: 'normal' });
}

/** Raw direct execution never reaches a host: the joint runner is the only authorized entry. */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify({ status: 'refused', reason: 'joint-runner-required' }));
  process.exit(1);
}
