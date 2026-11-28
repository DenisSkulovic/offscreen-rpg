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

function eventName(event) {
  return String(event?.eventType ?? '');
}

function matches(event, suffix) {
  const name = eventName(event);
  return name === suffix || name.endsWith(`_${suffix}`) || name.endsWith(suffix);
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

  if (typeof recordCustody !== 'function' || typeof attemptId !== 'string' || attemptId === '') {
    throw new Error(NAMESPACE_ADMISSION_REFUSED);
  }
  if (typeof address !== 'string' || address === '') throw new Error(NAMESPACE_ADMISSION_REFUSED);
  const checked = assertAdmission(admission);
  if (checked !== admission) throw new Error(NAMESPACE_ADMISSION_REFUSED);

  const host = await openHost({ address, namespace: admission.name });
  const queue = `execution-probe-e1-${randomUUID()}`;
  const prefix = `execution-probe-e1-${randomUUID()}`;
  const state = { generations: [], termination: undefined, owned: [], current: null };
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
    const bucket = [];
    state.generations.push(bucket);
    const running = await host.startWorker({
      taskQueue: queue,
      workflowsPath,
      activities: createActivities((item) => bucket.push({ ...item, workerGeneration: state.generations.length })),
    });
    state.termination = running.termination;
  }

  async function stopWorker() {
    await host.stopWorker();
  }

  async function startRun(mode) {
    assertProbeMode(mode);
    const workflowId = `${prefix}-${state.owned.length + 1}`;
    const handle = await guard(
      host.client.workflow.start(WORKFLOW_TYPE, {
        taskQueue: queue,
        workflowId,
        args: [mode],
        workflowIdReusePolicy: WorkflowIdReusePolicy.REJECT_DUPLICATE,
        workflowIdConflictPolicy: WorkflowIdConflictPolicy.FAIL,
        workflowExecutionTimeout: limits.workflowExecutionTimeoutMs,
      }),
      limits.checkpointMs,
      'start',
    );
    const runId = handle.firstExecutionRunId;
    assert(typeof runId === 'string' && runId !== '', 'missing first execution run id');
    const exact = host.client.workflow.getHandle(workflowId, runId, { followRuns: false });
    const run = { workflowId, runId, mode, handle: exact, settled: false };
    state.owned.push(run);
    const described = await guard(exact.describe(), limits.checkpointMs, 'describe');
    assert(described.workflowId === workflowId && described.runId === runId, 'described identity');
    return run;
  }

  async function history(run) {
    const described = await guard(run.handle.describe(), limits.checkpointMs, 'describe');
    assert(described.runId === run.runId && described.workflowId === run.workflowId, 'history identity');
    const events = await guard(run.handle.fetchHistory(), limits.checkpointMs, 'history');
    return summarizeProbeHistory(events, observations(), { workflowId: run.workflowId, runId: run.runId });
  }

  async function result(run) {
    const outcome = await guard(run.handle.result(), limits.resultMs, 'result');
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

  async function duplicate(run, mode) {
    try {
      await guard(
        host.client.workflow.start(WORKFLOW_TYPE, {
          taskQueue: queue,
          workflowId: run.workflowId,
          args: [mode],
          workflowIdReusePolicy: WorkflowIdReusePolicy.REJECT_DUPLICATE,
          workflowIdConflictPolicy: WorkflowIdConflictPolicy.FAIL,
          workflowExecutionTimeout: limits.workflowExecutionTimeoutMs,
        }),
        limits.checkpointMs,
        'duplicate',
      );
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
  try {
    await verifyNamespace(host.client, admission);
    await startWorker();

    let normalRun;
    await check('normal', async () => {
      normalRun = await startRun('normal');
      assert((await result(normalRun)) === PROBE_RESULT, 'normal result');
      const summary = await history(normalRun);
      assertPhysicalAttempts(summary, [1]);
      assert(physical(summary, 'completed').length === 1, 'normal terminal');
      assert(probeScheduled(summary).length === 1 && summary.completions.length === 1, 'normal history counts');
      return { workflowId: normalRun.workflowId, runId: normalRun.runId };
    });

    await check('retry-once', async () => {
      const run = await startRun('retry-once');
      assert((await result(run)) === PROBE_RESULT, 'retry result');
      const summary = await history(run);
      assertPhysicalAttempts(summary, [1, 2]);
      assert(physical(summary, 'failed').length === 1 && physical(summary, 'completed').length === 1, 'retry observations');
      assert(probeScheduled(summary).length === 1 && summary.completions.length === 1, 'retry history counts');
      const described = await guard(run.handle.describe(), limits.checkpointMs, 'describe');
      assert(described.runId === run.runId, 'retry same run');
      return { workflowId: run.workflowId, runId: run.runId };
    });

    await check('duplicate-active', async () => {
      const run = await startRun('hold-after-activity');
      await waitFor(async () => probeSettled(await history(run)), limits.checkpointMs, 'checkpoint');
      const before = await history(run);
      const error = await duplicate(run, 'hold-after-activity');
      const after = await history(run);
      assertDuplicateRefusal(error, run, before, after);
      assert(nativeName(await guard(run.handle.describe(), limits.checkpointMs, 'describe')) === 'RUNNING', 'original running');
      await releaseAndSettle(run);
      return { workflowId: run.workflowId, runId: run.runId, historyEventCount: after.eventCount };
    });

    await check('settled-restart', async () => {
      const run = await startRun('hold-after-activity');
      await waitFor(async () => probeSettled(await history(run)), limits.checkpointMs, 'checkpoint');
      const settled = await history(run);
      assertPhysicalAttempts(settled, [1]);
      await stopWorker();
      await startWorker();
      await guard(run.handle.signal(RELEASE_SIGNAL), limits.checkpointMs, 'signal');
      assert((await result(run)) === PROBE_RESULT, 'restart result');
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
      assert(normalRun, 'completed run required');
      const before = await history(normalRun);
      const error = await duplicate(normalRun, 'normal');
      const after = await history(normalRun);
      assertDuplicateRefusal(error, normalRun, before, after);
      assert(nativeName(await guard(normalRun.handle.describe(), limits.checkpointMs, 'describe')) === 'COMPLETED', 'original completed');
      return { workflowId: normalRun.workflowId, runId: normalRun.runId, historyEventCount: after.eventCount };
    });
    receipt.status = 'passed';
  } catch (error) {
    primary = error;
    receipt.status = 'failed';
  } finally {
    // Cancel only still-open owned handles, bounded; never touch foreign runs.
    for (const run of state.owned) {
      if (run.settled) continue;
      try {
        await Promise.race([run.handle.cancel(), deferred(limits.checkpointMs, 'cancel-deadline').promise]);
      } catch {
        // residual reported below
      }
    }
    try {
      await host.close();
    } catch (error) {
      primary ??= error;
      receipt.status = 'failed';
    }
  }
  receipt.cases = cases;
  receipt.residuals = state.owned.filter((run) => !run.settled).map((run) => ({ workflowId: run.workflowId, runId: run.runId }));
  if (primary) receipt.failure = String(primary?.message ?? 'failed').slice(0, 300);
  return receipt;
}

/** Raw direct execution never reaches a host: the joint runner is the only authorized entry. */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify({ status: 'refused', reason: 'joint-runner-required' }));
  process.exit(1);
}
