// WORKER-06A: native worker executable against @temporalio/testing local server.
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
const WORKFLOW_DEADLINE_MS = 60_000;
const EXIT_DEADLINE_MS = 45_000;
const STDERR_CAP = 256_000;
const EVENT_ACTIVITY_COMPLETED = temporal.api.enums.v1.EventType.EVENT_TYPE_ACTIVITY_TASK_COMPLETED;
const EVENT_WORKFLOW_COMPLETED = temporal.api.enums.v1.EventType.EVENT_TYPE_WORKFLOW_EXECUTION_COMPLETED;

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

async function waitForReady(healthHost, healthPort, child, deadlineMs) {
  const url = `http://${healthHost}:${healthPort}/ready`;
  const start = Date.now();
  while (Date.now() - start < deadlineMs) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`worker exited before ready (code=${child.exitCode} signal=${child.signalCode})`);
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      if (res.status === 200) return;
    } catch {
      // retry
    }
    await delay(200);
  }
  throw new Error(`ready deadline exceeded for ${url}`);
}

async function waitForChildExit(child, deadlineMs) {
  const raced = await Promise.race([
    once(child, 'exit').then(([code, signal]) => ({ code, signal })),
    delay(deadlineMs).then(() => ({ timeout: true })),
  ]);
  if (raced.timeout) throw new Error('child exit deadline exceeded');
  return raced;
}

async function fetchHistory(client, namespace, workflowId, runId) {
  const resp = await client.workflowService.getWorkflowExecutionHistory({
    namespace,
    execution: { workflowId, runId },
  });
  const events = [];
  for (const event of resp.history?.events ?? []) {
    events.push(event);
  }
  return events;
}

function historyHas(events, eventType) {
  return events.some((event) => event.eventType === eventType);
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
  const child = spawn(process.execPath, [WORKER_MAIN], {
    env: workerChildEnv(env.address, env.namespace ?? 'default', taskQueue, healthPort),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', (chunk) => {
    stderrLen += chunk.length;
    stderrChunks.push(chunk);
    while (stderrLen > STDERR_CAP && stderrChunks.length > 0) {
      const dropped = stderrChunks.shift();
      stderrLen -= dropped.length;
    }
  });
  child.stdout.on('data', () => {
    // bounded discard; diagnostics are on stderr
  });
  return {
    child,
    getStderr: () => Buffer.concat(stderrChunks).toString('utf8'),
  };
}

async function shutdownChildGracefully(proc) {
  if (proc.child.exitCode !== null || proc.child.signalCode !== null) return;
  proc.child.kill('SIGTERM');
  await waitForChildExit(proc.child, EXIT_DEADLINE_MS);
}

async function forceKillChild(proc) {
  if (proc.child.exitCode !== null || proc.child.signalCode !== null) return;
  proc.child.kill('SIGKILL');
  await waitForChildExit(proc.child, EXIT_DEADLINE_MS);
}

async function reportServerVersion(env) {
  const info = await env.client.workflowService.getSystemInfo({});
  return info.serverVersion ?? `temporalio-testing@${testingPkg.version}`;
}

describe('native worker process against Temporal testing server', { timeout: 600_000 }, () => {
  test('scenario A — execution and graceful shutdown', async () => {
    const env = await TestWorkflowEnvironment.createLocal();
    const serverVersion = await reportServerVersion(env);
    console.log(JSON.stringify({ nativeFixture: 'worker-process', serverVersion, testingSdk: testingPkg.version }));
    const taskQueue = `offscreen-worker-probe-${randomUUID()}`;
    const workflowId = `worker-probe-a-${randomUUID()}`;
    const healthPort = await allocateLoopbackPort();
    let workerProc;
    try {
      workerProc = createWorkerChild(env, { healthPort, taskQueue });
      await waitForReady('127.0.0.1', healthPort, workerProc.child, READY_DEADLINE_MS);

      const result = await env.client.workflow.execute('workerProbe', {
        taskQueue,
        workflowId,
        workflowExecutionTimeout: '30s',
        args: [],
      });
      assert.equal(result, 'pong');

      const handle = env.client.workflow.getHandle(workflowId);
      const desc = await handle.describe();
      const runId = desc.runId;
      const events = await fetchHistory(env.client, env.namespace ?? 'default', workflowId, runId);
      assert.ok(historyHas(events, EVENT_ACTIVITY_COMPLETED), 'ActivityTaskCompleted missing');
      assert.ok(historyHas(events, EVENT_WORKFLOW_COMPLETED), 'WorkflowExecutionCompleted missing');

      workerProc.child.kill('SIGTERM');
      const exit = await waitForChildExit(workerProc.child, EXIT_DEADLINE_MS);
      assert.equal(exit.code, 0);
      assert.equal(exit.signal, null);
      const stderr = workerProc.getStderr();
      assert.ok(hasDiagnosticEvent(stderr, 'draining'), 'missing draining diagnostic');
      assert.ok(hasDiagnosticEvent(stderr, 'stopped'), 'missing stopped diagnostic');
    } finally {
      if (workerProc) {
        try {
          await shutdownChildGracefully(workerProc);
        } catch (cleanupErr) {
          console.error('scenario A worker cleanup failed', cleanupErr);
        }
      }
      try {
        await env.teardown();
      } catch (teardownErr) {
        console.error('scenario A env teardown failed', teardownErr);
        throw teardownErr;
      }
    }
  });

  test('scenario B — SIGKILL then queued-work recovery on replacement', async () => {
    const env = await TestWorkflowEnvironment.createLocal();
    const taskQueue = `offscreen-worker-probe-${randomUUID()}`;
    const workflowId = `worker-probe-b-${randomUUID()}`;
    const healthPortA = await allocateLoopbackPort();
    const healthPortB = await allocateLoopbackPort();
    let firstWorker;
    let replacementWorker;
    try {
      firstWorker = createWorkerChild(env, { healthPort: healthPortA, taskQueue });
      await waitForReady('127.0.0.1', healthPortA, firstWorker.child, READY_DEADLINE_MS);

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

      const pending = await env.client.workflow.getHandle(workflowId, runId).describe();
      assert.notEqual(pending.status.name, 'COMPLETED');
      assert.notEqual(pending.status.name, 'FAILED');
      assert.notEqual(pending.status.name, 'TERMINATED');

      replacementWorker = createWorkerChild(env, { healthPort: healthPortB, taskQueue });
      await waitForReady('127.0.0.1', healthPortB, replacementWorker.child, READY_DEADLINE_MS);

      const result = await Promise.race([
        env.client.workflow.getHandle(workflowId, runId).result(),
        delay(WORKFLOW_DEADLINE_MS).then(() => {
          throw new Error('workflow result deadline exceeded');
        }),
      ]);
      assert.equal(result, 'pong');

      const completed = await env.client.workflow.getHandle(workflowId, runId).describe();
      assert.equal(completed.status.name, 'COMPLETED');
      assert.equal(completed.runId, runId);

      const events = await fetchHistory(env.client, env.namespace ?? 'default', workflowId, runId);
      assert.ok(historyHas(events, EVENT_ACTIVITY_COMPLETED));

      replacementWorker.child.kill('SIGTERM');
      const exit = await waitForChildExit(replacementWorker.child, EXIT_DEADLINE_MS);
      assert.equal(exit.code, 0);
      assert.equal(exit.signal, null);
    } finally {
      for (const proc of [firstWorker, replacementWorker]) {
        if (!proc) continue;
        try {
          if (proc.child.exitCode === null && proc.child.signalCode === null) {
            await forceKillChild(proc);
          }
        } catch (cleanupErr) {
          console.error('scenario B worker cleanup failed', cleanupErr);
        }
      }
      try {
        await env.teardown();
      } catch (teardownErr) {
        console.error('scenario B env teardown failed', teardownErr);
        throw teardownErr;
      }
    }
  });
});