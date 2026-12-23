import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { stub } from '../../../test/fixtures/stub.js';
import { fakeSdk } from '../../../test/fixtures/temporal.js';
import { LogTimestamp, type NativeConnection } from '@temporalio/worker';
import { TemporalWorkerClient } from './temporal-worker.client.js';

/** The runtime installed for a case, and what it reports as unrunnable. */
function install() {
  const sdk = fakeSdk();
  const unrunnable: [unknown, number][] = [];
  sdk.client.installRuntime((unitKind, units) => {
    unrunnable.push([unitKind, units]);
  });
  const installed = sdk.installed();
  assert.ok(installed?.logger);
  const metrics = installed.telemetryOptions?.metrics;
  assert.ok(metrics && 'buffer' in metrics);
  return { installed, logger: installed.logger, metrics, unrunnable };
}

/** What the SDK's logger writes, caught before it reaches stderr. */
function written(t: TestContext) {
  const lines: string[] = [];
  t.mock.method(process.stderr, 'write', (line: string) => {
    lines.push(line);
    return true;
  });
  return lines;
}

test('WRK-18: the SDK takes no signal, and names its metrics without a prefix', () => {
  const { installed, metrics } = install();
  assert.deepEqual(installed.shutdownSignals, []);
  assert.equal(metrics.metricPrefix, '');
});

test('WRK-13: an Activity the SDK could not start is reported from its log record', (t) => {
  written(t);
  const { logger, unrunnable } = install();
  logger.error(
    'Error while processing ActivityTask.start: Failed to parse activity args for activity publish: x',
    { activityType: 'publish', attempt: 1 },
  );
  logger.error('Error while processing ActivityTask.start: unknown', {});
  logger.error('Some other failure', { activityType: 'publish' });
  logger.warn('Error while processing ActivityTask.start', {
    activityType: 'publish',
  });
  assert.deepEqual(unrunnable, [
    ['publish', 1],
    [undefined, 1],
  ]);
});

test('WRK-35: what the SDK logs is written without an error or any content, at info and above', (t) => {
  const lines = written(t);
  const { logger } = install();
  const secret = 'SECRET-TEXT';
  logger.debug('A debug record', { state: 'RUNNING' });
  logger.warn('Activity failed', {
    error: Object.assign(new Error(`params: ${secret}`), { params: [secret] }),
    durationMs: 5,
    activityType: 'publish',
    workflowId: 'story-1',
    details: secret,
  });
  logger.error(`Error while processing ActivityTask.start: ${secret}`, {
    task: secret,
  });
  logger.info('Worker state changed', { state: 'RUNNING' });
  const output = lines.join('');
  assert.doesNotMatch(output, /SECRET-TEXT|A debug record/);
  assert.match(output, /\[WARN\] Activity failed .*publish.*story-1/s);
  assert.match(
    output,
    /\[ERROR\] Error while processing ActivityTask\.start\n/,
  );
  assert.match(output, /\[INFO\] Worker state changed .*RUNNING/);
});

test("WRK-35: Temporal Core's records pass through the same logger, with their own time", (t) => {
  const lines = written(t);
  const { installed, logger } = install();
  assert.deepEqual(installed.telemetryOptions?.logging, {
    forward: {},
    filter: { core: 'WARN', other: 'ERROR' },
  });
  logger.warn('gRPC call retried', {
    sdkComponent: 'core',
    target: 'temporalio_client::retry',
    error: 'Status { code: Unavailable, message: "SECRET-TEXT" }',
    [LogTimestamp]: 978_307_200_000_000_000n,
  });
  logger.info('SECRET-TEXT', { sdkComponent: 'activity' });
  const output = lines.join('');
  assert.match(output, /2001-01-01.*\[WARN\] Temporal Core .*Unavailable/s);
  assert.doesNotMatch(output, /SECRET-TEXT/);
});

test("WRK-13: a failed Workflow task is reported from Temporal Core's count, read once a second", (t) => {
  // Core's buffer is read once a second, on this clock.
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { metrics, unrunnable } = install();
  const failed = { name: 'workflow_task_execution_failed' };
  // Core's attribute name.
  const attempt = Object.fromEntries([['workflow_type', 'attemptWorkflow']]);
  let updates = [
    { metric: failed, value: 1, attributes: attempt },
    { metric: failed, value: 2, attributes: attempt },
    { metric: failed, value: 1, attributes: {} },
    {
      metric: { name: 'workflow_task_queue_poll_succeed' },
      value: 5,
      attributes: {},
    },
  ];
  t.mock.method(metrics.buffer, 'retrieveUpdates', () => {
    const drained = updates;
    updates = [];
    return drained.values();
  });
  t.mock.timers.tick(999);
  assert.deepEqual(unrunnable, []);
  t.mock.timers.tick(1);
  assert.deepEqual(unrunnable, [
    ['attemptWorkflow', 1],
    ['attemptWorkflow', 2],
    [undefined, 1],
  ]);
  t.mock.timers.tick(1_000);
  assert.equal(unrunnable.length, 3);
});

test("WRK-13: reading Core's count does not keep the process alive", (t) => {
  let unreferenced = 0;
  t.mock.method(globalThis, 'setInterval', () => ({
    unref: () => {
      unreferenced += 1;
    },
  }));
  install();
  assert.equal(unreferenced, 1);
});

test('WRK-46: the SDK connects to the given address and creates the Worker it is described', async () => {
  const sdk = fakeSdk();
  await sdk.client.connect('temporal:7233');
  assert.deepEqual(sdk.addresses, [{ address: 'temporal:7233' }]);
  const options = { taskQueue: 'queue' };
  await sdk.client.createWorker(options);
  assert.equal(sdk.options(), options);
});

test('WRK-14 WRK-30: the frontend is asked whether it serves the workflow service, within the bound', async (t) => {
  t.mock.method(Date, 'now', () => 5_000);
  const sdk = fakeSdk();
  const connection = await sdk.client.connect('temporal:7233');
  assert.equal(await sdk.client.isServing(connection, 700), true);
  sdk.setServing(false);
  assert.equal(await sdk.client.isServing(connection, 700), false);
  assert.deepEqual(sdk.deadlines, [700, 700]);
  assert.deepEqual(sdk.checked[0], {
    service: 'temporal.api.workflowservice.v1.WorkflowService',
  });
});

test('WRK-14: an unreachable frontend rejects the question', async () => {
  const client = new TemporalWorkerClient(
    stub<ConstructorParameters<typeof TemporalWorkerClient>[0]>({}),
    stub<ConstructorParameters<typeof TemporalWorkerClient>[1]>({}),
    stub<ConstructorParameters<typeof TemporalWorkerClient>[2]>({}),
  );
  const connection = stub<NativeConnection>({
    withDeadline: () => Promise.reject(new Error('deadline')),
  });
  await assert.rejects(client.isServing(connection, 1), /deadline/);
});
