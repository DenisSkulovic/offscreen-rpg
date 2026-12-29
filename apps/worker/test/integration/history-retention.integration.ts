// What a Temporal server reports as its namespace's retention, and what the built Worker of a
// release does with it. Needs TEMPORAL_CLI and DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http2';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Connection } from '@temporalio/client';
import proto from '@temporalio/proto';
import { bundleWorkflowCode } from '@temporalio/worker';
import { beforeAll, afterAll, onTestFinished, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import { attemptWorkflowsPath } from '@offscreen/story-play/worker';
import { failureConverterPath } from '@offscreen/temporal-payloads';
import { HistoryRetentionClient } from '../../src/roles/history-retention.client.js';
import { env, WRITER_ROUTES_LIVE } from '../fixtures/env.js';
import { recordsOf } from '../fixtures/logger.js';
import {
  becomes,
  startTemporal,
  startWorker,
} from '../fixtures/running-worker.js';

const namespace = env.TEMPORAL_NAMESPACE;
let directory: string;
let bundlePath: string;

/** The prebuilt Workflows that a release's Worker is given. */
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'worker-bundle-'));
  bundlePath = join(directory, 'workflows.js');
  const { code } = await bundleWorkflowCode({
    workflowsPath: attemptWorkflowsPath,
    failureConverterPath,
  });
  await writeFile(bundlePath, code);
});

afterAll(() => rm(directory, { recursive: true, force: true }));

/** A server whose namespace keeps its histories for three days. */
async function temporalKeepingThreeDays() {
  const { address } = await startTemporal();
  const connection = await Connection.connect({ address });
  onTestFinished(() => connection.close());
  await connection.workflowService.updateNamespace({
    namespace,
    config: proto.temporal.api.namespace.v1.NamespaceConfig.fromObject({
      workflowExecutionRetentionTtl: { seconds: 259_200 },
    }),
  });
  return { address, connection };
}

/** The built Worker of a staging release over its live route; it is given nothing to write. */
const startRelease = (
  address: string,
  databaseUrl: string,
  retention: string,
  asked: string = namespace,
) =>
  startWorker({
    TEMPORAL_NAMESPACE: asked,
    OFFSCREEN_DEPLOYMENT: 'staging',
    WRITER_ROUTES: WRITER_ROUTES_LIVE,
    MODELS_API_KEY: 'k',
    WORKFLOW_BUNDLE_PATH: bundlePath,
    TEMPORAL_ADDRESS: address,
    DATABASE_URL: databaseUrl,
    TEMPORAL_HISTORY_RETENTION: retention,
    TEMPORAL_PAYLOAD_EXPIRY: '5d',
  });

async function testDatabaseUrl() {
  const database = await createTestDatabase();
  onTestFinished(() => database.close());
  return database.urls.runtime;
}

test('WRK-70 the retention of the namespace is the one that Temporal reports', async () => {
  const { connection } = await temporalKeepingThreeDays();
  const client = new HistoryRetentionClient(connection, namespace, 2_000);

  const seconds = await client.read();

  assert.equal(seconds, 259_200);
}, 30_000);

test('WRK-70 a release whose declared retention is the reported one starts', async () => {
  const { address } = await temporalKeepingThreeDays();

  const worker = await startRelease(address, await testDatabaseUrl(), '3d');

  await becomes(worker.ready, 200, 20);
}, 30_000);

test('WRK-70 a release whose declared retention is not the reported one is refused', async () => {
  const { address } = await temporalKeepingThreeDays();

  const worker = await startRelease(address, await testDatabaseUrl(), '2d');

  await becomes(() => Promise.resolve(worker.isRunning()), false, 20);
  assert.equal(await worker.exited, 1);
  assert.equal(
    worker.printed().stderr,
    'Invalid Worker configuration: TEMPORAL_HISTORY_RETENTION\n',
  );
}, 30_000);

test('WRK-70 WRK-79 a release whose namespace Temporal does not know names Temporal as what failed', async () => {
  const { address } = await startTemporal();

  const worker = await startRelease(
    address,
    await testDatabaseUrl(),
    '3d',
    'not-there',
  );

  assert.equal(await worker.exited, 1);
  const last = recordsOf(
    worker.printed().stdout.split('\n').filter(Boolean),
  ).at(-1);
  assert.equal(last?.msg, 'worker failed');
  assert.equal(last.failed, 'temporal');
  assert.equal(last.code, 'NOT_FOUND');
}, 30_000);

/** A Temporal frontend that takes a call and never answers it. */
async function silentTemporal(): Promise<string> {
  const server = createServer();
  server.on('stream', (stream) => {
    stream.on('error', () => {
      stream.destroy();
    });
  });
  server.on('session', (session) => {
    onTestFinished(() => {
      session.destroy();
    });
  });
  onTestFinished(() => void server.close());
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  return `127.0.0.1:${String(address.port)}`;
}

test('WRK-70 a Temporal that does not answer in time fails the question', async () => {
  const connection = Connection.lazy({ address: await silentTemporal() });
  onTestFinished(() => connection.close());
  const client = new HistoryRetentionClient(connection, namespace, 500);

  const asked = client.read();

  await assert.rejects(asked, { code: 4 });
}, 8_000);
