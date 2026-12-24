import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { test, vi } from 'vitest';
import { Client } from '@temporalio/client';
import { Worker } from '@temporalio/worker';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import {
  ObjectStorageError,
  type ObjectStorage,
} from '@offscreen/object-storage';
import { createDataConverter, KeyRing } from '@offscreen/temporal-payloads';
import * as activities from './fixtures/activities.js';
import {
  observableSurfaces,
  requireCli,
  startServer,
} from './fixtures/harness.js';

const workflowsPath = fileURLToPath(
  new URL('./fixtures/canary.workflow.ts', import.meta.url),
);

test(
  'TP-10 TP-13 TP-17 a 600 KiB payload round-trips with only a reference in history; a storage outage holds the task; a missing object fails replay',
  { timeout: 30_000 },
  async () => {
    const cli = requireCli();
    const memory = new MemoryObjectStorage();
    const stored = new Set<string>();
    let unreadable = false;
    let refused = 0;
    const storage: ObjectStorage = {
      putIfAbsent: (key, ...rest) => {
        stored.add(key);
        return memory.putIfAbsent(key, ...rest);
      },
      get: (...args) => {
        if (!unreadable) {
          return memory.get(...args);
        }
        refused += 1;
        return Promise.reject(new ObjectStorageError('unavailable'));
      },
      delete: (...args) => memory.delete(...args),
    };
    const dataConverter = createDataConverter({
      keyRing: new KeyRing({ current: { id: 'a', key: randomBytes(32) } }),
      claimCheck: { storage, namespace: 'native' },
    });
    const replay = (history: Parameters<typeof Worker.runReplayHistory>[1]) =>
      Worker.runReplayHistory({ workflowsPath, dataConverter }, history);
    const env = await startServer(cli);
    try {
      const client = new Client({
        connection: env.connection,
        namespace: env.namespace ?? 'default',
        dataConverter,
      });
      const blob = 'CANARY-BLOB-'.repeat(50_000);
      const start = (id: string) =>
        client.workflow.start('largeWorkflow', {
          args: [blob],
          taskQueue: 'claim',
          workflowId: id,
        });
      const worker = await Worker.create({
        connection: env.nativeConnection,
        taskQueue: 'claim',
        workflowsPath,
        activities,
        dataConverter,
      });
      const history = await worker.runUntil(async () => {
        const handle = await start('claim-roundtrip');
        assert.equal(await handle.result(), blob);
        for (const surface of await observableSurfaces(
          env,
          cli,
          'claim-roundtrip',
        )) {
          assert.ok(!surface.includes('CANARY'));
          assert.ok(
            surface.byteLength < 64 * 1024,
            'history holds references only',
          );
        }
        return handle.fetchHistory();
      });
      // Worker restart plus replay through the same converter.
      await replay(history);
      const newWorker = () =>
        Worker.create({
          connection: env.nativeConnection,
          taskQueue: 'claim',
          workflowsPath,
          activities,
          dataConverter,
        });
      await (
        await newWorker()
      ).runUntil(async () => {
        assert.equal(await (await start('claim-restart')).result(), blob);
      });

      // Outage: storage unreadable before the activity is scheduled; it must not start until storage returns.
      unreadable = true;
      const outage = await (
        await newWorker()
      ).runUntil(async () => {
        const handle = await start('claim-outage');
        // The task was tried, and tried again, while the storage was away.
        await vi.waitUntil(() => refused >= 2, { timeout: 15_000 });
        const description = await handle.describe();
        assert.equal(description.status.name, 'RUNNING');
        assert.equal(
          description.raw.pendingActivities?.length ?? 0,
          0,
          'no Activity started during the outage',
        );
        unreadable = false;
        assert.equal(await handle.result(), blob);
        return handle;
      });
      assert.ok(outage);

      // Objects aged out by a lifecycle rule make the closed history undecodable.
      assert.ok(stored.size > 0);
      for (const key of stored) {
        await memory.delete(key);
      }
      await assert.rejects(replay(history));
    } finally {
      await env.teardown();
    }
  },
);
