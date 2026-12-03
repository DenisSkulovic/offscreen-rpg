// WORKER-06A/06B: native worker executable against @temporalio/testing local server.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { TestWorkflowEnvironment } from '@temporalio/testing';

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKER_MAIN = join(HERE, '../../dist/main.js');
const requireFromWorker = createRequire(join(HERE, '../../package.json'));
const testingPkgPath = requireFromWorker.resolve('@temporalio/testing/package.json');
const testingPkg = JSON.parse(readFileSync(testingPkgPath, 'utf8'));
const requireFromTesting = createRequire(testingPkgPath);
const { temporal } = requireFromTesting('@temporalio/proto');

const READY_DEADLINE_MS = 90_000;
const WORKFLOW_DEADLINE_MS = 120_000;
const EXIT_DEADLINE_MS = 45_000;
const RPC_DEADLINE_MS = 15_000;
const POLL_DEADLINE_MS = 60_000;
const STDERR_CAP = 256_000;
const EVENT_ACTIVITY_COMPLETED = temporal.api.enums.v1.EventType.EVENT_TYPE_ACTIVITY_TASK_COMPLETED;
const EVENT_ACTIVITY_STARTED = temporal.api.enums.v1.EventType.EVENT_TYPE_ACTIVITY_TASK_STARTED;
const EVENT_ACTIVITY_SCHEDULED = temporal.api.enums.v1.EventType.EVENT_TYPE_ACTIVITY_TASK_SCHEDULED;
const EVENT_ACTIVITY_FAILED = temporal.api.enums.v1.EventType.EVENT_TYPE_ACTIVITY_TASK_FAILED;
const EVENT_WORKFLOW_COMPLETED = temporal.api.enums.v1.EventType.EVENT_TYPE_WORKFLOW_EXECUTION_COMPLETED;
const ACTIVITY_STARTED = temporal.api.enums.v1.PendingActivityState.PENDING_ACTIVITY_STATE_STARTED;
const ACTIVITY_SCHEDULED = temporal.api.enums.v1.PendingActivityState.PENDING_ACTIVITY_STATE_SCHEDULED;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function allocateLoopbackPort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const port = addr.port;
  await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  return port;
}

function parseDiagnosticLines(buffer) {
  return buffer
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return undefined;
      }
    })
    .filter(Boolean);
}

function hasDiagnosticEvent(buffer, event) {
  return parseDiagnosticLines(buffer).some((record) => record.event === event);
}

function childAlreadyExited(child) {
  return child.exitCode !== null || child.signalCode !== null;
}

function attachExitPromise(child) {
  if (childAlreadyExited(child)) {
    return Promise.resolve({ code: child.exitCode, signal: child.signalCode });
  }
  return once(child, 'exit').then(([code, signal]) => ({ code, signal }));
}

function rpcDeadline(ms = RPC_DEADLINE_MS) {
  return Date.now() + ms;
}

async function withLocalEnvironment(run) {
  const env = await TestWorkflowEnvironment.createLocal();
  let envTornDown = false;
  const teardownEnv = async () => {
    if (envTornDown) return;
    envTornDown = true;
    await env.teardown();
  };
  let primaryError;
  try {
    return await run(env);
  } catch (err) {
    primaryError = err;
  } finally {
    let teardownError;
    try {
      await teardownEnv();
    } catch (err) {
      teardownError = err;
    }
    if (primaryError && teardownError) {
      throw new AggregateError([primaryError, teardownError], 'test failed with env teardown failure');
    }
    if (teardownError) throw teardownError;
    if (primaryError) throw primaryError;
  }
}

async function waitForChildExit(child, deadlineMs) {
  let timer;
  try {
    const exitPromise = attachExitPromise(child);
    const raced = await Promise.race([
      exitPromise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('child exit deadline exceeded')), deadlineMs);
      }),
    ]);
    return raced;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function waitForReady(healthHost, healthPort, proc, deadlineMs) {
  const url = `http://${healthHost}:${healthPort}/ready`;
  const start = Date.now();
  while (Date.now() - start < deadlineMs) {
    if (childAlreadyExited(proc.child)) {
      throw new Error(`worker exited before ready (code=${proc.child.exitCode} signal=${proc.child.signalCode})`);
    }
    const stderr = proc.getStderr();
    const initialized = hasDiagnosticEvent(stderr, 'initialized');
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      if (res.status === 200 && initialized) {
        if (childAlreadyExited(proc.child)) {
          throw new Error(`worker exited after ready acceptance (code=${proc.child.exitCode} signal=${proc.child.signalCode})`);
        }
        return;
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('worker exited')) throw err;
      // retry
    }
    await delay(200);
  }
  throw new Error(`ready deadline exceeded for ${url}`);
}

async function describeExecution(env, workflowId, runId) {
  return env.connection.withDeadline(rpcDeadline(), () =>
    env.client.workflowService.describeWorkflowExecution({
      namespace: env.namespace ?? 'default',
      execution: { workflowId, runId },
    }),
  );
}

async function fetchHistory(env, workflowId, runId) {
  const resp = await env.connection.withDeadline(rpcDeadline(), () =>
    env.client.workflowService.getWorkflowExecutionHistory({
      namespace: env.namespace ?? 'default',
      execution: { workflowId, runId },
    }),
  );
  return [...(resp.history?.events ?? [])];
}

function historyHas(events, eventType) {
  return events.some((event) => event.eventType === eventType);
}

function assertSingleAttemptActivityCompletion(events) {
  assert.ok(historyHas(events, EVENT_ACTIVITY_COMPLETED), 'ActivityTaskCompleted missing');
  assert.ok(!historyHas(events, EVENT_ACTIVITY_FAILED), 'unexpected ActivityTaskFailed');
  const scheduledAttempts = events
    .filter((event) => event.eventType === EVENT_ACTIVITY_SCHEDULED)
    .map((event) => Number(event.activityTaskScheduledEventAttributes?.attempt ?? 0));
  if (scheduledAttempts.length > 0) {
    assert.equal(Math.max(...scheduledAttempts), 1);
    assert.ok(!scheduledAttempts.includes(2), 'unexpected second Activity schedule attempt');
  }
  const startedCount = events.filter((event) => event.eventType === EVENT_ACTIVITY_STARTED).length;
  if (startedCount > 0) {
    assert.equal(startedCount, 1);
  }
}

function pendingActivities(desc) {
  return desc.pendingActivities ?? [];
}

function hasRecordedHeartbeat(activity) {
  const ts = activity.lastHeartbeatTime;
  if (!ts) return false;
  if (typeof ts === 'object' && (ts.seconds != null || ts.nanos != null)) {
    const sec = Number(ts.seconds ?? 0);
    const nano = Number(ts.nanos ?? 0);
    return sec > 0 || nano > 0;
  }
  return false;
}

async function awaitWorkflowResult(client, workflowId, runId, deadlineMs) {
  const handle = client.workflow.getHandle(workflowId, runId, { followRuns: false });
  let timer;
  try {
    const resultPromise = handle.result();
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('workflow result deadline exceeded')), deadlineMs);
    });
    return await Promise.race([resultPromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function pollUntil(deadlineMs, label, fn) {
  const start = Date.now();
  let last;
  while (Date.now() - start < deadlineMs) {
    last = await fn();
    if (last) return last;
    await delay(250);
  }
  throw new Error(`poll deadline exceeded: ${label}`);
}

async function awaitHoldProbeStartedWithHeartbeat(env, workflowId, runId) {
  return pollUntil(POLL_DEADLINE_MS, 'holdProbe attempt 1 STARTED with heartbeat', async () => {
    const desc = await describeExecution(env, workflowId, runId);
    const started = pendingActivities(desc).filter((a) => a.state === ACTIVITY_STARTED);
    const match = started.find((a) => Number(a.attempt) === 1 && hasRecordedHeartbeat(a));
    return match ?? null;
  });
}

function summarizePendingStates(desc) {
  const pending = pendingActivities(desc);
  let started = 0;
  let scheduled = 0;
  let completed = 0;
  for (const a of pending) {
    if (a.state === ACTIVITY_STARTED) started += 1;
    else if (a.state === ACTIVITY_SCHEDULED) scheduled += 1;
  }
  const status = desc.workflowExecutionInfo?.status;
  if (status === temporal.api.enums.v1.WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_COMPLETED) {
    completed = 1;
  }
  return { started, scheduled, completed, pendingCount: pending.length };
}

function workerChildEnv(address, namespace, taskQueue, healthPort) {
  return {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME,
    USER: process.env.USER,
    TMPDIR: process.env.TMPDIR,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    NODE_ENV: process.env.NODE_ENV,
    WORKER_ROLE: 'temporal-probe',
    TEMPORAL_ADDRESS: address,
    TEMPORAL_NAMESPACE: namespace,
    TEMPORAL_TASK_QUEUE: taskQueue,
    WORKER_HEALTH_HOST: '127.0.0.1',
    WORKER_HEALTH_PORT: String(healthPort),
    WORKER_STARTUP_TIMEOUT_MS: String(READY_DEADLINE_MS),
    WORKER_SHUTDOWN_TIMEOUT_MS: '35000',
  };
}

function createWorkerChild(env, { healthPort, taskQueue }) {
  const stderrChunks = [];
  let stderrLen = 0;
  let child;
  try {
    child = spawn(process.execPath, [WORKER_MAIN], {
      env: workerChildEnv(env.address, env.namespace ?? 'default', taskQueue, healthPort),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (spawnErr) {
    throw spawnErr;
  }
  child.stderr.on('data', (chunk) => {
    stderrLen += chunk.length;
    stderrChunks.push(chunk);
    while (stderrLen > STDERR_CAP && stderrChunks.length > 0) {
      const dropped = stderrChunks.shift();
      stderrLen -= dropped.length;
    }
  });
  child.stdout.on('data', () => {});
  const exitPromise = attachExitPromise(child);
  return {
    child,
    exitPromise,
    getStderr: () => Buffer.concat(stderrChunks).toString('utf8'),
  };
}

async function shutdownChildGracefully(proc) {
  if (childAlreadyExited(proc.child)) return;
  proc.child.kill('SIGTERM');
  await waitForChildExit(proc.child, EXIT_DEADLINE_MS);
}

async function forceKillChild(proc) {
  if (childAlreadyExited(proc.child)) return;
  proc.child.kill('SIGKILL');
  await waitForChildExit(proc.child, EXIT_DEADLINE_MS);
}

async function cleanupOwnedWorker(proc, label) {
  if (!proc) return;
  try {
    if (!childAlreadyExited(proc.child)) {
      await shutdownChildGracefully(proc);
    }
  } catch (cleanupErr) {
    try {
      await forceKillChild(proc);
    } catch (forceErr) {
      throw new AggregateError([cleanupErr, forceErr], `${label} worker cleanup failed`);
    }
    throw cleanupErr;
  }
}

async function reportServerVersion(env) {
  const info = await env.connection.withDeadline(rpcDeadline(), () =>
    env.client.workflowService.getSystemInfo({}),
  );
  return info.serverVersion ?? `temporalio-testing@${testingPkg.version}`;
}

async function runScenarioCleanup(workerProcs, label, primaryError) {
  let cleanupError;
  for (const proc of workerProcs) {
    if (!proc) continue;
    try {
      await cleanupOwnedWorker(proc, label);
    } catch (err) {
      cleanupError = err;
    }
  }
  if (primaryError && cleanupError) {
    throw new AggregateError([primaryError, cleanupError], `${label} failed with cleanup failure`);
  }
  if (cleanupError) throw cleanupError;
  if (primaryError) throw primaryError;
}

describe('native worker process against Temporal testing server', { timeout: 900_000 }, () => {
  test('scenario A — execution and graceful shutdown', async () => {
    await withLocalEnvironment(async (env) => {
      const serverVersion = await reportServerVersion(env);
      console.log(JSON.stringify({ nativeFixture: 'worker-process', serverVersion, testingSdk: testingPkg.version }));
      const taskQueue = `offscreen-worker-probe-${randomUUID()}`;
      const workflowId = `worker-probe-a-${randomUUID()}`;
      const healthPort = await allocateLoopbackPort();
      let workerProc;
      let primaryError;
      const workers = [];
      try {
        workerProc = createWorkerChild(env, { healthPort, taskQueue });
        workers.push(workerProc);
        await waitForReady('127.0.0.1', healthPort, workerProc, READY_DEADLINE_MS);

        const result = await env.client.workflow.execute('workerProbe', {
          taskQueue,
          workflowId,
          workflowExecutionTimeout: '30s',
          args: [],
        });
        assert.equal(result, 'pong');

        const handle = env.client.workflow.getHandle(workflowId, undefined, { followRuns: false });
        const desc = await handle.describe();
        const runId = desc.runId;
        const events = await fetchHistory(env, workflowId, runId);
        assert.ok(historyHas(events, EVENT_ACTIVITY_COMPLETED), 'ActivityTaskCompleted missing');
        assert.ok(historyHas(events, EVENT_WORKFLOW_COMPLETED), 'WorkflowExecutionCompleted missing');

        workerProc.child.kill('SIGTERM');
        const exit = await waitForChildExit(workerProc.child, EXIT_DEADLINE_MS);
        assert.equal(exit.code, 0);
        assert.equal(exit.signal, null);
        const stderr = workerProc.getStderr();
        assert.ok(hasDiagnosticEvent(stderr, 'draining'), 'missing draining diagnostic');
        assert.ok(hasDiagnosticEvent(stderr, 'stopped'), 'missing stopped diagnostic');
      } catch (err) {
        primaryError = err;
        throw err;
      } finally {
        await runScenarioCleanup(workers, 'scenario A', primaryError);
      }
    });
  });

  test('scenario B — SIGKILL then queued-work recovery on replacement', async () => {
    await withLocalEnvironment(async (env) => {
      const taskQueue = `offscreen-worker-probe-${randomUUID()}`;
      const workflowId = `worker-probe-b-${randomUUID()}`;
      const healthPortA = await allocateLoopbackPort();
      const healthPortB = await allocateLoopbackPort();
      let firstWorker;
      let replacementWorker;
      let primaryError;
      const workers = [];
      try {
        firstWorker = createWorkerChild(env, { healthPort: healthPortA, taskQueue });
        workers.push(firstWorker);
        await waitForReady('127.0.0.1', healthPortA, firstWorker, READY_DEADLINE_MS);

        firstWorker.child.kill('SIGKILL');
        const killed = await waitForChildExit(firstWorker.child, EXIT_DEADLINE_MS);
        assert.equal(killed.signal, 'SIGKILL');

        const startHandle = await env.client.workflow.start('workerProbe', {
          taskQueue,
          workflowId,
          workflowExecutionTimeout: '45s',
          args: [],
        });
        const runId = startHandle.firstExecutionRunId;
        assert.ok(runId);

        const pending = await env.client.workflow.getHandle(workflowId, runId, { followRuns: false }).describe();
        assert.notEqual(pending.status.name, 'COMPLETED');
        assert.notEqual(pending.status.name, 'FAILED');
        assert.notEqual(pending.status.name, 'TERMINATED');

        replacementWorker = createWorkerChild(env, { healthPort: healthPortB, taskQueue });
        workers.push(replacementWorker);
        await waitForReady('127.0.0.1', healthPortB, replacementWorker, READY_DEADLINE_MS);

        const result = await awaitWorkflowResult(env.client, workflowId, runId, WORKFLOW_DEADLINE_MS);
        assert.equal(result, 'pong');

        const completed = await env.client.workflow.getHandle(workflowId, runId, { followRuns: false }).describe();
        assert.equal(completed.status.name, 'COMPLETED');
        assert.equal(completed.runId, runId);

        const events = await fetchHistory(env, workflowId, runId);
        assert.ok(historyHas(events, EVENT_ACTIVITY_COMPLETED));

        replacementWorker.child.kill('SIGTERM');
        const exit = await waitForChildExit(replacementWorker.child, EXIT_DEADLINE_MS);
        assert.equal(exit.code, 0);
        assert.equal(exit.signal, null);
      } catch (err) {
        primaryError = err;
        throw err;
      } finally {
        await runScenarioCleanup(workers, 'scenario B', primaryError);
      }
    });
  });

  test('scenario C — interrupted Activity recovery', async () => {
    await withLocalEnvironment(async (env) => {
      const taskQueue = `offscreen-worker-probe-hold-c-${randomUUID()}`;
      const workflowId = `worker-hold-c-${randomUUID()}`;
      const healthPortA = await allocateLoopbackPort();
      const healthPortB = await allocateLoopbackPort();
      let firstWorker;
      let replacementWorker;
      let primaryError;
      const workers = [];
      let heartbeatObserved = false;
      try {
        firstWorker = createWorkerChild(env, { healthPort: healthPortA, taskQueue });
        workers.push(firstWorker);
        await waitForReady('127.0.0.1', healthPortA, firstWorker, READY_DEADLINE_MS);

        const startHandle = await env.client.workflow.start('workerHoldProbe', {
          taskQueue,
          workflowId,
          workflowExecutionTimeout: '90s',
          args: [],
        });
        const runId = startHandle.firstExecutionRunId;
        assert.ok(runId);

        const pendingActivity = await awaitHoldProbeStartedWithHeartbeat(env, workflowId, runId);
        assert.ok(pendingActivity);
        assert.equal(Number(pendingActivity.attempt), 1);
        assert.equal(pendingActivity.state, ACTIVITY_STARTED);
        heartbeatObserved = hasRecordedHeartbeat(pendingActivity);
        assert.ok(heartbeatObserved, 'missing lastHeartbeatTime on attempt 1');

        firstWorker.child.kill('SIGKILL');
        const killed = await waitForChildExit(firstWorker.child, EXIT_DEADLINE_MS);
        assert.equal(killed.signal, 'SIGKILL');

        replacementWorker = createWorkerChild(env, { healthPort: healthPortB, taskQueue });
        workers.push(replacementWorker);
        await waitForReady('127.0.0.1', healthPortB, replacementWorker, READY_DEADLINE_MS);

        const result = await awaitWorkflowResult(env.client, workflowId, runId, WORKFLOW_DEADLINE_MS);
        assert.equal(result, 2);

        const completed = await env.client.workflow.getHandle(workflowId, runId, { followRuns: false }).describe();
        assert.equal(completed.status.name, 'COMPLETED');
        assert.equal(completed.runId, runId);

        const events = await fetchHistory(env, workflowId, runId);
        assert.ok(historyHas(events, EVENT_ACTIVITY_COMPLETED));
        assert.ok(historyHas(events, EVENT_WORKFLOW_COMPLETED));

        console.log(
          JSON.stringify({
            scenario: 'C',
            heartbeatObserved,
            sigkillSignal: killed.signal,
            runId,
            result,
          }),
        );

        await shutdownChildGracefully(replacementWorker);
      } catch (err) {
        primaryError = err;
        throw err;
      } finally {
        await runScenarioCleanup(workers, 'scenario C', primaryError);
      }
    });
  });

  test('scenario D — bounded Activity concurrency', async () => {
    await withLocalEnvironment(async (env) => {
      const taskQueue = `offscreen-worker-probe-hold-d-${randomUUID()}`;
      const healthPort = await allocateLoopbackPort();
      let workerProc;
      let primaryError;
      const workers = [];
      let maxStarted = 0;
      let observedQueued = 0;
      let saturationSample = null;
      try {
        workerProc = createWorkerChild(env, { healthPort, taskQueue });
        workers.push(workerProc);
        await waitForReady('127.0.0.1', healthPort, workerProc, READY_DEADLINE_MS);

        const executions = [];
        for (let i = 0; i < 6; i += 1) {
          const workflowId = `worker-hold-d-${i}-${randomUUID()}`;
          const handle = await env.client.workflow.start('workerHoldProbe', {
            taskQueue,
            workflowId,
            workflowExecutionTimeout: '90s',
            args: [],
          });
          executions.push({ workflowId, runId: handle.firstExecutionRunId });
        }

        await pollUntil(POLL_DEADLINE_MS, 'saturation sample', async () => {
          let totalStarted = 0;
          let totalScheduled = 0;
          let anyCompleted = false;
          for (const ex of executions) {
            const desc = await describeExecution(env, ex.workflowId, ex.runId);
            const summary = summarizePendingStates(desc);
            totalStarted += summary.started;
            totalScheduled += summary.scheduled;
            if (summary.completed) anyCompleted = true;
            maxStarted = Math.max(maxStarted, summary.started, totalStarted);
            assert.ok(summary.started <= 4, `more than four STARTED activities: ${summary.started}`);
          }
          maxStarted = Math.max(maxStarted, totalStarted);
          if (totalStarted === 4 && totalScheduled === 2 && !anyCompleted) {
            observedQueued = totalScheduled;
            saturationSample = { totalStarted, totalScheduled };
            return saturationSample;
          }
          return null;
        });

        assert.equal(saturationSample.totalStarted, 4);
        assert.equal(saturationSample.totalScheduled, 2);

        while (true) {
          let remaining = 0;
          for (const ex of executions) {
            const desc = await describeExecution(env, ex.workflowId, ex.runId);
            const summary = summarizePendingStates(desc);
            assert.ok(summary.started <= 4);
            maxStarted = Math.max(maxStarted, summary.started);
            const statusName = desc.workflowExecutionInfo?.status;
            const completed =
              statusName === temporal.api.enums.v1.WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_COMPLETED;
            if (!completed) remaining += 1;
          }
          if (remaining === 0) break;
          await delay(500);
        }

        for (const ex of executions) {
          const result = await awaitWorkflowResult(env.client, ex.workflowId, ex.runId, WORKFLOW_DEADLINE_MS);
          assert.equal(result, 1);
          const events = await fetchHistory(env, ex.workflowId, ex.runId);
          assert.ok(historyHas(events, EVENT_ACTIVITY_COMPLETED));
        }

        console.log(
          JSON.stringify({
            scenario: 'D',
            maxStarted,
            observedQueued,
            results: executions.map(() => 1),
          }),
        );

        workerProc.child.kill('SIGTERM');
        const exit = await waitForChildExit(workerProc.child, EXIT_DEADLINE_MS);
        assert.equal(exit.code, 0);
        assert.equal(exit.signal, null);
      } catch (err) {
        primaryError = err;
        throw err;
      } finally {
        await runScenarioCleanup(workers, 'scenario D', primaryError);
      }
    });
  });

  test('scenario E — graceful drain during Activity execution', async () => {
    await withLocalEnvironment(async (env) => {
      const taskQueue = `offscreen-worker-probe-hold-e-${randomUUID()}`;
      const workflowId = `worker-hold-e-${randomUUID()}`;
      const healthPortA = await allocateLoopbackPort();
      const healthPortB = await allocateLoopbackPort();
      let workerProc;
      let replacementWorker;
      let primaryError;
      const workers = [];
      const shutdownBudgetMs = 35_000;
      try {
        workerProc = createWorkerChild(env, { healthPort: healthPortA, taskQueue });
        workers.push(workerProc);
        await waitForReady('127.0.0.1', healthPortA, workerProc, READY_DEADLINE_MS);

        await env.client.workflow.start('workerHoldProbe', {
          taskQueue,
          workflowId,
          workflowExecutionTimeout: '90s',
          args: [],
        });
        const handle = env.client.workflow.getHandle(workflowId, undefined, { followRuns: false });
        const initialDesc = await handle.describe();
        const runId = initialDesc.runId;

        const pendingActivity = await awaitHoldProbeStartedWithHeartbeat(env, workflowId, runId);
        assert.ok(pendingActivity);
        assert.equal(Number(pendingActivity.attempt), 1);

        workerProc.child.kill('SIGTERM');

        const readyUrl = `http://127.0.0.1:${healthPortA}/ready`;
        let saw503 = false;
        const drainStart = Date.now();
        while (Date.now() - drainStart < shutdownBudgetMs + 5_000 && !childAlreadyExited(workerProc.child)) {
          try {
            const res = await fetch(readyUrl, { signal: AbortSignal.timeout(2_000) });
            if (res.status === 503) saw503 = true;
          } catch {
            // ignore
          }
          if (hasDiagnosticEvent(workerProc.getStderr(), 'draining')) break;
          await delay(100);
        }
        assert.ok(hasDiagnosticEvent(workerProc.getStderr(), 'draining'), 'missing draining diagnostic');
        if (!childAlreadyExited(workerProc.child)) {
          try {
            const res = await fetch(readyUrl, { signal: AbortSignal.timeout(2_000) });
            if (res.status === 503) saw503 = true;
          } catch {
            // ignore
          }
        }
        assert.ok(saw503, 'ready did not become 503 while draining');

        const exit = await waitForChildExit(workerProc.child, shutdownBudgetMs + 10_000);
        assert.equal(exit.code, 0);
        assert.equal(exit.signal, null);

        const events = await fetchHistory(env, workflowId, runId);
        assertSingleAttemptActivityCompletion(events);

        let result;
        try {
          result = await awaitWorkflowResult(env.client, workflowId, runId, 5_000);
        } catch {
          replacementWorker = createWorkerChild(env, { healthPort: healthPortB, taskQueue });
          workers.push(replacementWorker);
          await waitForReady('127.0.0.1', healthPortB, replacementWorker, READY_DEADLINE_MS);
          result = await awaitWorkflowResult(env.client, workflowId, runId, WORKFLOW_DEADLINE_MS);
        }
        assert.equal(result, 1);

        const completed = await env.client.workflow.getHandle(workflowId, runId, { followRuns: false }).describe();
        assert.equal(completed.status.name, 'COMPLETED');
        assert.equal(completed.runId, runId);

        console.log(
          JSON.stringify({
            scenario: 'E',
            saw503,
            exitCode: exit.code,
            result,
          }),
        );

        if (replacementWorker) await shutdownChildGracefully(replacementWorker);
      } catch (err) {
        primaryError = err;
        throw err;
      } finally {
        await runScenarioCleanup(workers, 'scenario E', primaryError);
      }
    });
  });
});