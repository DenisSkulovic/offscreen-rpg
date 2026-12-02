import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Context } from '@temporalio/activity';
import {
  WorkflowExecutionAlreadyStartedError,
  WorkflowIdConflictPolicy,
  WorkflowIdReusePolicy,
} from '@temporalio/client';
import { openTemporalHost } from '@offscreen/temporal-runtime';
import { AiSdkPlugin } from '@temporalio/vercel-ai-sdk';
import { assertQualificationNamespaceAdmission } from '../../../../infra/platform/temporal/namespaces.mjs';
import { createCustody, verifyEndpointNamespace } from '../../../foundation/temporal-runtime/verification/qualification.mjs';
import { createTraceSession, exportCase, REQUIRED_CASES, summarizeTraceReceipt } from '../../../foundation/temporal-runtime/verification/traces.mjs';
import { missionWorkflowId } from '../dist/index.js';
import { createFixtureActivities } from '../test/fixtures/tools.mjs';
import { createFixturePlugin } from '../test/fixtures/model.mjs';
import { runRecovery } from './qualification-recovery.mjs';
import { runScenarios } from './qualification-scenarios.mjs';

const LOOPBACK = /^127\.0\.0\.1:(\d{1,5})$/;
const NAMESPACE = /^offscreen-agent-poc-[a-z0-9-]{8,35}$/;
const CREDENTIAL =
  /(^|_)(API_KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL)($|_)|OTEL_EXPORTER_|^(OPENAI|ANTHROPIC|AWS|AZURE|GOOGLE)_/i;

export function validateQualificationEnv(env) {
  if (env.E1_QUALIFY !== '1') return { ok: false, reason: 'opt-in-required' };
  const address = env.POC_TEMPORAL_ADDRESS;
  const addressMatch = typeof address === 'string' ? LOOPBACK.exec(address) : null;
  const port = addressMatch ? Number(addressMatch[1]) : 0;
  if (!addressMatch || port < 1 || port > 65535) {
    return { ok: false, reason: 'loopback-required' };
  }
  if (typeof env.POC_NAMESPACE !== 'string' || !NAMESPACE.test(env.POC_NAMESPACE)) {
    return { ok: false, reason: 'namespace-required' };
  }
  for (const name of Object.keys(env)) {
    if (CREDENTIAL.test(name)) return { ok: false, reason: 'credential-refused' };
  }
  return {
    ok: true,
    address,
    namespace: env.POC_NAMESPACE,
  };
}

function activityContext() {
  const current = Context.current();
  return { info: current.info, cancellationSignal: current.cancellationSignal };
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

function publicObservation(item) {
  return {
    workflowId: item.workflowId ?? null,
    runId: item.runId ?? null,
    activityId: item.activityId ?? null,
    attempt: item.attempt ?? null,
    phase: item.phase ?? null,
    kind: item.kind ?? null,
    workerGeneration: item.workerGeneration ?? null,
    toolName: item.toolName ?? null,
    code: item.code ?? null,
  };
}

/**
 * Keep physical observations for one Workflow execution.
 * Activity identity must be one scheduled in that history. Run identity is required when both sides have it.
 */
export function scopeObservations(observations, execution, activityIds) {
  const ids = activityIds instanceof Set ? activityIds : new Set(activityIds ?? []);
  return (observations ?? []).filter((item) => {
    if (execution?.workflowId && item.workflowId !== execution.workflowId) return false;
    if (execution?.runId && item.runId && item.runId !== execution.runId) return false;
    if (item.activityId && ids.size > 0 && !ids.has(item.activityId)) return false;
    return true;
  });
}

export function summarizeHistory(history, observations, execution) {
  const events = history?.events ?? [];
  const scheduled = [];
  const completions = [];
  for (const event of events) {
    if (matches(event, 'ACTIVITY_TASK_SCHEDULED')) {
      const attrs = event.activityTaskScheduledEventAttributes ?? {};
      scheduled.push({
        eventId: event.eventId,
        name: attrs.activityType?.name ?? '',
        activityId: attrs.activityId ?? '',
      });
    }
    if (matches(event, 'ACTIVITY_TASK_COMPLETED')) {
      const attrs = event.activityTaskCompletedEventAttributes ?? {};
      completions.push({
        eventId: event.eventId,
        scheduledEventId: attrs.scheduledEventId,
      });
    }
  }
  const activityIds = new Set(scheduled.map((item) => item.activityId).filter(Boolean));
  const scoped = scopeObservations(observations, execution, activityIds).map(publicObservation);
  const byId = new Map(scoped.map((item) => [item.activityId, item]));
  return {
    workflowId: execution?.workflowId ?? null,
    runId: execution?.runId ?? null,
    eventCount: events.length,
    scheduled,
    completions,
    completedIds: completions.map((item) => item.scheduledEventId),
    workflowTaskCompleted: events.filter((event) => matches(event, 'WORKFLOW_TASK_COMPLETED')).map((event) => event.eventId),
    counts: {
      invokeModel: scheduled.filter((item) => item.name === 'invokeModel').length,
      runSyntheticTool: scheduled.filter((item) => item.name === 'runSyntheticTool').length,
    },
    observations: scoped,
    observationByActivity: Object.fromEntries(byId),
  };
}

const SECRET = /api[_-]?key|secret|token|password|bearer\s+|sk-[a-z0-9]/i;

export function publicFailure(error) {
  const message = String(error?.message ?? 'qualification-failed');
  if (SECRET.test(message)) return 'redacted-failure';
  return message.slice(0, 300);
}

export const LIMITS = Object.freeze({
  suiteMs: 180_000,
  workflowExecutionTimeoutMs: 30_000,
  checkpointMs: 20_000,
  resultMs: 35_000,
  cleanupMs: 5_000,
});

const ADMISSION_REFUSED = 'admission-refused';
const noop = () => undefined;
const harnessFailures = new WeakSet();

function harnessFailure(message, cause) {
  const error = new Error(message, cause === undefined ? undefined : { cause });
  harnessFailures.add(error);
  return error;
}

/** True for host termination or bounded-wait failures raised by the harness, never an ordinary Workflow outcome. */
export function isHarnessFailure(error) {
  return harnessFailures.has(error);
}

function bounded(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Guarded consumer harness. Requires an in-process admission object (rechecked here), the address and the runner's
 * custody callback and attempt identity (journal wiring: DE-E1-02 T03). Nothing is opened before these checks.
 * `deps` is a test seam for fakes only; it carries no alternate authority or credential path.
 */
export async function createHarness(admission, options = {}, deps = {}) {
  const { address, recordCustody, attemptId } = options ?? {};
  const assertAdmission = deps.assertAdmission ?? assertQualificationNamespaceAdmission;
  const openHost = deps.openHost ?? openTemporalHost;
  const verifyNamespace = deps.verifyNamespace ?? verifyEndpointNamespace;
  const limits = { ...LIMITS, ...(deps.limits ?? {}) };
  if (typeof recordCustody !== 'function' || typeof attemptId !== 'string' || attemptId === '') {
    throw new Error(ADMISSION_REFUSED);
  }
  if (typeof address !== 'string' || address === '') throw new Error(ADMISSION_REFUSED);
  if (assertAdmission(admission) !== admission) throw new Error(ADMISSION_REFUSED);

  const custody = createCustody(recordCustody, 'agent', { namespaceId: admission.id });
  const host = await openHost({ address, namespace: admission.name });
  try {
    await verifyNamespace(host.client, admission);
  } catch (error) {
    try {
      await host.close();
    } catch {
      // the endpoint mismatch is the primary failure
    }
    throw error;
  }
  const taskQueue = `agent-core-e1-${randomUUID()}`;
  const workflowsPath = deps.workflowsPath ?? fileURLToPath(new URL('../test/fixtures/mission.workflow.ts', import.meta.url));
  const suiteDeadline = Date.now() + limits.suiteMs;
  // Telemetry is local and never changes native behavior; only when the runner enabled E1_TRACE.
  const trace = options?.trace === true
    ? createTraceSession({ cases: REQUIRED_CASES.filter((item) => item.suite === 'agent'), clock: deps.clock })
    : null;
  const traceState = { used: new Set(), pending: null, current: null, waited: false };
  const state = {
    generations: [],
    observations: [],
    termination: null,
    failure: null,
    owned: new Map(),
    ambiguous: [],
    extra: [],
    unexpectedRun: false,
    last: null,
  };

  function trackGeneration() {
    const generation = state.generations.length + 1;
    const bucket = [];
    const push = bucket.push.bind(bucket);
    bucket.push = (item) => push(trace ? trace.stamp({ ...item, workerGeneration: generation }) : { ...item, workerGeneration: generation });
    state.generations.push(bucket);
    state.observations = bucket;
    return bucket;
  }

  /**
   * Race an ongoing client await against unexpected termination of the current Worker generation and a deadline.
   * Intentional stop resolves the termination and never fails a wait; replacement binds the new generation.
   */
  async function awaitActive(operation, ms = limits.checkpointMs, label = 'await') {
    if (state.failure) throw state.failure;
    const remaining = suiteDeadline - Date.now();
    if (remaining <= 0) throw harnessFailure('suite-deadline');
    const promise = Promise.resolve(typeof operation === 'function' ? operation() : operation);
    promise.catch(noop);
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(harnessFailure(`${label}-deadline`)), Math.min(ms, remaining));
    });
    const termination = state.termination;
    const failure = termination
      ? termination.then(
          () => new Promise(() => undefined),
          (cause) => {
            throw state.failure ?? harnessFailure('worker-terminated', cause);
          },
        )
      : new Promise(() => undefined);
    try {
      return await Promise.race([promise, timeout, failure]);
    } finally {
      clearTimeout(timer);
    }
  }

  const harness = {
    namespace: admission.name,
    taskQueue,
    workflowsPath,
    awaitActive,
    isHarnessFailure,
    hostFailure: () => state.failure,
    observations: () => state.observations,
    generations: () => state.generations,
    ambiguousStarts: () => [...state.ambiguous],
    async startWorker() {
      if (trace && traceState.current && state.generations.length > 0) {
        return trace.timed(traceState.current, 'worker.start', 'execution.worker.start', () => harness.startWorkerRaw());
      }
      return harness.startWorkerRaw();
    },
    async startWorkerRaw() {
      const generation = state.generations.length + 1;
      if (generation > 1 && assertAdmission(admission) !== admission) throw new Error(ADMISSION_REFUSED);
      const op = custody.intent('worker-start-intent', { queue: taskQueue, generation });
      const bucket = trackGeneration();
      const fixture = createFixturePlugin(bucket, activityContext);
      let running;
      try {
        running = await host.startWorker({
          taskQueue,
          workflowsPath,
          activities: createFixtureActivities(bucket, activityContext),
          plugins: [
            new AiSdkPlugin({
              modelProvider: fixture.modelProvider,
              download: fixture.download,
            }),
          ],
        });
      } catch (error) {
        custody.best('worker-start-result', op, { queue: taskQueue, generation, outcome: 'failed' });
        throw error;
      }
      state.termination = running.termination;
      running.termination.catch((cause) => {
        state.failure ??= harnessFailure('worker-terminated', cause);
      });
      custody.result('worker-start-result', op, { queue: taskQueue, generation, outcome: 'started' });
    },
    async stopWorker() {
      if (trace && traceState.current) {
        return trace.timed(traceState.current, 'worker.stop', 'execution.worker.stop', () => harness.stopWorkerRaw());
      }
      return harness.stopWorkerRaw();
    },
    async stopWorkerRaw() {
      const generation = state.generations.length;
      const op = custody.intent('cleanup-intent', { target: 'worker', queue: taskQueue, generation }, true);
      try {
        await host.stopWorker();
      } catch (error) {
        custody.best('cleanup-result', op, { target: 'worker', queue: taskQueue, generation, outcome: 'failed' });
        throw error;
      }
      custody.result('cleanup-result', op, { target: 'worker', queue: taskQueue, generation, outcome: 'settled' });
    },
    /** Bind the next startMission to one required trace case; unknown names and reuse are refused. */
    bindTraceCase(name) {
      if (!trace) return;
      if (!['researcher-tool', 'fresh-worker'].includes(name) || traceState.used.has(name) || traceState.pending) throw new Error('trace-case-binding');
      traceState.pending = name;
    },
    async startMission(definitionId, input, requestedTools, maxSteps = 3, testControl, missionId = randomUUID()) {
      const raw = {
        version: 1,
        missionId,
        definitionId,
        definitionVersion: 1,
        input,
        requestedTools,
        maxSteps,
      };
      // Explicit binding made at the maintained scenario entrypoint; never inferred from the start arguments.
      const name = trace ? traceState.pending : null;
      traceState.pending = null;
      if (!name) return harness.startRaw(raw, missionWorkflowId(missionId), testControl);
      traceState.used.add(name);
      const started = await trace.timed(name, 'start', 'execution.agent.start', () =>
        harness.startRaw(raw, missionWorkflowId(missionId), testControl),
      );
      trace.bindCase(name, { workflowId: started.workflowId, runId: started.runId });
      if (name === 'fresh-worker') traceState.current = name;
      const handle = new Proxy(started.handle, {
        get(target, key) {
          const value = Reflect.get(target, key, target);
          if (key !== 'result' || typeof value !== 'function') return typeof value === 'function' ? value.bind(target) : value;
          return (...rest) => trace.timed(name, 'result', 'execution.agent.result', () => value.apply(target, rest));
        },
      });
      return { ...started, handle };
    },
    async startRaw(raw, workflowId, testControl) {
      const args = testControl === undefined ? [raw] : [raw, testControl];
      if (state.unexpectedRun) throw new Error('unexpected-acknowledged-run');
      const original = state.owned.get(workflowId);
      const base = { queue: taskQueue, workflowId };
      const op = custody.intent(
        'workflow-start-intent',
        original ? { ...base, kind: 'duplicate', originalRunId: original.runId } : { ...base, kind: 'fresh' },
      );
      // The acknowledgment is journaled inside the native promise continuation, before scenario code sees the handle.
      const pending = host.client.workflow
        .start('mission', {
          taskQueue,
          workflowId,
          args,
          workflowIdReusePolicy: WorkflowIdReusePolicy.REJECT_DUPLICATE,
          workflowIdConflictPolicy: WorkflowIdConflictPolicy.FAIL,
          workflowExecutionTimeout: limits.workflowExecutionTimeoutMs,
        })
        .then(
          (acknowledged) => {
            const ackRunId = acknowledged.firstExecutionRunId;
            if (typeof ackRunId !== 'string' || ackRunId === '') {
              custody.best('workflow-start-result', op, { ...base, outcome: 'uncertain', reason: 'missing-run-id' });
              throw new Error('missing first execution run id');
            }
            const exact = host.client.workflow.getHandle(workflowId, ackRunId, { followRuns: false });
            const owned = { workflowId, runId: ackRunId, handle: exact };
            if (original) {
              // Unexpected acknowledged new run: owned, journaled, never replaces the original handle; no further starts.
              state.extra.push(owned);
              state.unexpectedRun = true;
              custody.result('workflow-start-result', op, {
                ...base, kind: 'duplicate', runId: ackRunId, originalRunId: original.runId, outcome: 'unexpected-acknowledged',
              });
              throw new Error('unexpected-acknowledged-run');
            }
            state.owned.set(workflowId, owned);
            state.last = owned;
            custody.result('workflow-start-result', op, { ...base, runId: ackRunId, outcome: 'acknowledged' });
            return owned;
          },
          (error) => {
            const refused = error instanceof WorkflowExecutionAlreadyStartedError;
            custody.best('workflow-start-result', op, {
              ...base,
              ...(original ? { kind: 'duplicate', originalRunId: original.runId } : {}),
              existingRunId: refused && original ? original.runId : undefined,
              outcome: refused ? 'refused' : 'uncertain',
            });
            throw error;
          },
        );
      pending.catch(noop);
      let started;
      try {
        started = await awaitActive(pending, limits.checkpointMs, 'start');
      } catch (error) {
        // A deadline or host failure leaves the start unacknowledged; never resend, report as a potential residual.
        if (isHarnessFailure(error)) state.ambiguous.push(workflowId);
        throw error;
      }
      const runId = started.runId;
      const handle = started.handle;
      const described = await awaitActive(handle.describe(), limits.checkpointMs, 'describe');
      if (described.workflowId !== workflowId || described.runId !== runId) throw new Error('described identity');
      const missionId = raw && typeof raw === 'object' ? raw.missionId : null;
      return { handle, missionId, workflowId, runId };
    },
    async history(handle) {
      const described = await awaitActive(handle.describe(), limits.checkpointMs, 'describe');
      const events = await awaitActive(handle.fetchHistory(), limits.checkpointMs, 'history');
      const execution = { workflowId: described.workflowId, runId: described.runId };
      return summarizeHistory(events, state.generations.flat(), execution);
    },
    async failureEvidence(error) {
      const evidence = {
        message: publicFailure(error),
        errorName: error?.name ?? 'Error',
      };
      if (isHarnessFailure(error)) evidence.hostFailure = true;
      if (!state.last?.handle) return evidence;
      try {
        const summary = await harness.history(state.last.handle);
        return {
          ...evidence,
          workflowId: summary.workflowId,
          runId: summary.runId,
          historyEventCount: summary.eventCount,
          counts: summary.counts,
          observations: summary.observations,
        };
      } catch {
        return { ...evidence, workflowId: state.last.workflowId };
      }
    },
    /** Known owned exact-run handle only; never a foreign lookup. */
    handle(workflowId) {
      const run = state.owned.get(workflowId);
      if (!run) throw new Error('workflow-not-owned');
      return run.handle;
    },
    async waitFor(predicate, timeoutMs) {
      if (trace && traceState.current && !traceState.waited) {
        traceState.waited = true;
        return trace.timed(traceState.current, 'wait', 'execution.agent.wait', () => harness.waitForRaw(predicate, timeoutMs));
      }
      return harness.waitForRaw(predicate, timeoutMs);
    },
    async waitForRaw(predicate, timeoutMs) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (await awaitActive(Promise.resolve().then(predicate), timeoutMs, 'wait')) return;
        await awaitActive(new Promise((resolve) => setTimeout(resolve, 100)), timeoutMs, 'wait');
      }
      throw harnessFailure('wait-deadline');
    },
    /** Cancel only still-running owned runs (bounded), then close the host; cleanup failure is returned as a throw. */
    async close() {
      const residuals = [];
      for (const run of [...state.owned.values(), ...state.extra]) {
        const cleanup = { target: 'run', queue: taskQueue, workflowId: run.workflowId, runId: run.runId };
        const op = custody.intent('cleanup-intent', cleanup, true);
        try {
          // An acknowledged cancel RPC is not settlement: only a described terminal status within the deadline is.
          const deadline = Date.now() + limits.cleanupMs;
          let cancelled = false;
          for (;;) {
            const remaining = Math.max(1, deadline - Date.now());
            const described = await bounded(run.handle.describe(), remaining, 'cleanup-deadline');
            const name = String(described.status?.name ?? '');
            if (isTerminalStatus(name)) break;
            if (Date.now() >= deadline) throw new Error('cleanup-deadline');
            if (!cancelled) {
              await bounded(run.handle.cancel(), Math.max(1, deadline - Date.now()), 'cleanup-deadline');
              cancelled = true;
            } else {
              await new Promise((resolve) => setTimeout(resolve, 50));
            }
          }
          custody.best('cleanup-result', op, { ...cleanup, outcome: cancelled ? 'cancelled' : 'settled' });
        } catch (error) {
          residuals.push({ workflowId: run.workflowId, runId: run.runId, error: String(error?.message ?? 'cleanup-failed').slice(0, 120) });
          custody.best('cleanup-result', op, { ...cleanup, outcome: 'uncertain' });
        }
      }
      state.residuals = residuals;
      const hostOp = custody.intent('cleanup-intent', { target: 'host', queue: taskQueue }, true);
      try {
        await host.close();
      } catch (error) {
        custody.best('cleanup-result', hostOp, { target: 'host', queue: taskQueue, outcome: 'failed' });
        throw error;
      }
      custody.best('cleanup-result', hostOp, { target: 'host', queue: taskQueue, outcome: 'settled' });
    },
    residuals: () => [...(state.residuals ?? [])],
    trace: () => trace,
    traceBuckets: () => state.generations,
    custodyFailure: () => custody.failed(),
  };
  return harness;
}

/** Explicit terminal allowlist (same set as the plain consumer). An unknown or unspecified status is never settlement. */
const TERMINAL_STATUSES = new Set(['COMPLETED', 'FAILED', 'CANCELLED', 'TERMINATED', 'TIMED_OUT', 'CONTINUED_AS_NEW']);
export function isTerminalStatus(name) {
  return TERMINAL_STATUSES.has(String(name ?? ''));
}

/** Native status after cleanup: unsettled acknowledged executions or uncertain starts can never pass. */
export function settledStatus(status, residuals, ambiguous) {
  return residuals.length > 0 || ambiguous.length > 0 ? 'failed' : status;
}

/** Guarded consumer entry: runs every scenario and recovery through the host. Raw env alone never reaches it. */
export async function runAgentQualification(admission, options = {}, deps = {}) {
  const harness = await createHarness(admission, options, deps);
  const receipt = {
    sourceSha: options.sourceSha ?? null,
    namespace: harness.namespace,
    queue: harness.taskQueue,
    cases: [],
    status: 'failed',
  };
  try {
    await harness.startWorker();
    const scenarios = await runScenarios(harness);
    receipt.cases.push(...scenarios.cases);
    if (scenarios.cases.every((item) => item.status === 'pass')) {
      const recovery = await runRecovery(harness, scenarios.completedP1);
      receipt.cases.push(...recovery.cases);
    }
    receipt.status = receipt.cases.every((item) => item.status === 'pass') ? 'pass' : 'failed';
  } catch (error) {
    receipt.status = 'failed';
    receipt.failure = publicFailure(error);
    receipt.evidence = await harness.failureEvidence(error);
  } finally {
    try {
      await harness.close();
    } catch (error) {
      receipt.status = 'failed';
      receipt.cleanupFailure = publicFailure(error);
    }
  }
  if (harness.custodyFailure()) {
    receipt.status = 'failed';
    receipt.custodyFailure = 'custody-journal-failed';
  }
  const hostFailure = harness.hostFailure();
  if (hostFailure) {
    receipt.status = 'failed';
    receipt.hostFailure = publicFailure(hostFailure);
  }
  const residuals = harness.residuals();
  if (residuals.length > 0) receipt.residuals = residuals;
  const ambiguous = harness.ambiguousStarts();
  if (ambiguous.length > 0) receipt.ambiguousStarts = ambiguous;
  // Unsettled acknowledged executions and uncertain starts can never pass natively.
  receipt.status = settledStatus(receipt.status, residuals, ambiguous);
  const trace = harness.trace();
  if (trace) {
    try {
      // Quiescence: all scenarios and recovery done, final Worker stopped and host closed (above).
      const sealed = trace.finalize({ quiescent: receipt.status === 'pass', buckets: harness.traceBuckets() });
      const exports = [];
      for (const item of sealed.cases) exports.push(await exportCase(deps?.fetch ?? globalThis.fetch, item));
      receipt.trace = { ...summarizeTraceReceipt(sealed, trace), exports };
    } catch (error) {
      receipt.trace = { status: 'adapter-fault', queried: false, reason: String(error?.message ?? 'fault').slice(0, 120) };
    }
  }
  receipt.historyEventCount = receipt.cases.reduce(
    (total, item) => total + (item.historyEventCount ?? 0),
    0,
  );
  return receipt;
}

/**
 * Entry for the joint runner (T03). Without an in-process admission and custody callback it refuses before any
 * host or command; a raw CLI invocation therefore always refuses.
 */
export async function main(env = process.env, deps = {}) {
  const checked = validateQualificationEnv(env);
  if (!checked.ok) {
    console.log(JSON.stringify({ status: 'refused', reason: checked.reason }));
    return 1;
  }
  const { admission, recordCustody, attemptId, ...seams } = deps ?? {};
  if (!admission || admission.name !== checked.namespace) {
    console.log(JSON.stringify({ status: 'refused', reason: 'joint-runner-required' }));
    return 1;
  }
  let receipt;
  try {
    receipt = await runAgentQualification(
      admission,
      { address: checked.address, recordCustody, attemptId, sourceSha: env.E1_SOURCE_SHA, trace: env.E1_TRACE === '1' },
      seams,
    );
  } catch {
    console.log(JSON.stringify({ status: 'refused', reason: ADMISSION_REFUSED }));
    return 1;
  }
  console.log(JSON.stringify(receipt));
  return receipt.status === 'pass' ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(await main());
}
