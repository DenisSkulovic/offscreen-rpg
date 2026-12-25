import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, test, vi } from 'vitest';
import { Client } from '@temporalio/client';
import type { TestWorkflowEnvironment } from '@temporalio/testing';
import { bundleWorkflowCode, Worker } from '@temporalio/worker';
import type { WorkflowBundleWithSourceMap } from '@temporalio/worker';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import { ObjectStorageError } from '@offscreen/object-storage';
import type { ObjectStorage } from '@offscreen/object-storage';
import { createDataConverter, KeyRing } from '@offscreen/temporal-payloads';
import * as activities from './fixtures/activities.js';
import {
  observableSurfaces,
  requireCli,
  startServer,
} from './fixtures/harness.js';

/** 600 KiB, far over the claim threshold. */
const BLOB = 'CANARY-BLOB-'.repeat(50_000);
const cli = requireCli();

let env: TestWorkflowEnvironment;
let workflowBundle: WorkflowBundleWithSourceMap;
beforeAll(async () => {
  env = await startServer(cli);
  workflowBundle = await bundleWorkflowCode({
    workflowsPath: fileURLToPath(
      new URL('./fixtures/canary.workflow.ts', import.meta.url),
    ),
  });
});
afterAll(async () => {
  await env.teardown();
});

/** One Worker and its client over a storage of their own, on the task queue `name`. */
async function claimWorld(name: string) {
  const memory = new MemoryObjectStorage();
  const stored = new Set<string>();
  const outage = { reads: false, refused: 0 };
  const storage: ObjectStorage = {
    putIfAbsent: (key, ...rest) => {
      stored.add(key);
      return memory.putIfAbsent(key, ...rest);
    },
    get: (...args) => {
      if (!outage.reads) {
        return memory.get(...args);
      }
      outage.refused += 1;
      return Promise.reject(new ObjectStorageError('unavailable'));
    },
    delete: (...args) => memory.delete(...args),
  };
  const dataConverter = createDataConverter({
    keyRing: new KeyRing({ current: { id: 'a', key: randomBytes(32) } }),
    claimCheck: { storage, namespace: name },
  });
  const worker = await Worker.create({
    connection: env.nativeConnection,
    taskQueue: name,
    workflowBundle,
    activities,
    dataConverter,
  });
  const client = new Client({
    connection: env.connection,
    namespace: env.namespace ?? 'default',
    dataConverter,
  });
  return {
    outage,
    /** Runs `body` with the workflow, started under the name of the queue, while the Worker polls. */
    withWorkflow: <T>(
      body: (
        handle: Awaited<ReturnType<typeof client.workflow.start>>,
      ) => Promise<T>,
    ) =>
      worker.runUntil(
        async () =>
          await body(
            await client.workflow.start('largeWorkflow', {
              args: [BLOB],
              taskQueue: name,
              workflowId: name,
              // A refused task is tried again after this long.
              workflowTaskTimeout: '1s',
            }),
          ),
      ),
    /** Replays `history` as a restarted Worker does. */
    replay: (history: Parameters<typeof Worker.runReplayHistory>[1]) =>
      Worker.runReplayHistory({ workflowBundle, dataConverter }, history),
    /** Every object goes, as a lifecycle rule removes it. */
    expireObjects: async () => {
      assert.ok(stored.size > 0);
      for (const key of stored) {
        await memory.delete(key);
      }
    },
  };
}

test('TP-10 a payload over the threshold round-trips, and Temporal holds only a reference to it', async () => {
  const world = await claimWorld('claim-roundtrip');
  await world.withWorkflow(async (handle) => {
    assert.equal(await handle.result(), BLOB);
  });
  for (const surface of await observableSurfaces(env, cli, 'claim-roundtrip')) {
    assert.ok(!surface.includes('CANARY'));
    assert.ok(surface.byteLength < 64 * 1024);
  }
});

test('TP-13 while the storage cannot be read the task is retried and nothing runs, and the workflow finishes once it can', async () => {
  const { outage, withWorkflow } = await claimWorld('claim-outage');
  outage.reads = true;
  await withWorkflow(async (handle) => {
    await vi.waitUntil(() => outage.refused >= 2, { timeout: 8000 });
    const { status, raw } = await handle.describe();
    assert.equal(status.name, 'RUNNING');
    assert.deepEqual(raw.pendingActivities, []);
    outage.reads = false;
    assert.equal(await handle.result(), BLOB);
  });
});

test('TP-17 TP-33 a history replays while its objects are there, and fails once they are gone', async () => {
  const world = await claimWorld('claim-replay');
  const history = await world.withWorkflow(async (handle) => {
    await handle.result();
    return await handle.fetchHistory();
  });
  await world.replay(history);
  await world.expireObjects();
  await assert.rejects(world.replay(history));
});
