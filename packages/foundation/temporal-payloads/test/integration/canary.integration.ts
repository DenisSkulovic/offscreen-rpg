import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Client } from '@temporalio/client';
import { Worker } from '@temporalio/worker';
import type { DataConverter } from '@temporalio/common';
import { LocalObjectStorage } from '@offscreen/object-storage/testing';
import { createDataConverter, KeyRing } from '../../dist/index.js';
import * as activities from './fixtures/activities.ts';
import {
  observableSurfaces,
  requireNativeSandbox,
  startServer,
} from './fixtures/harness.ts';

const canary = 'CANARY-9d41c2e07b';
const workflowsPath = fileURLToPath(
  new URL('./fixtures/canary.workflow.ts', import.meta.url),
);
const ring = (id: string, key = randomBytes(32)) => ({ id, key });

async function run(
  cli: string,
  dataConverter: DataConverter | undefined,
  workflowId: string,
) {
  const env = await startServer(cli);
  try {
    const namespace = env.namespace ?? 'default';
    const client = dataConverter
      ? new Client({ connection: env.connection, namespace, dataConverter })
      : env.client;
    const worker = await Worker.create({
      connection: env.nativeConnection,
      taskQueue: 'canary',
      workflowsPath,
      activities,
      ...(dataConverter ? { dataConverter } : {}),
    });
    const parked = new Promise<void>((resolve) => {
      activities.gate.parked = resolve;
    });
    return await worker.runUntil(async () => {
      const handle = await client.workflow.start('canaryWorkflow', {
        args: [canary],
        taskQueue: 'canary',
        workflowId,
      });
      await parked;
      const pending = (
        await env.client.workflowService.describeWorkflowExecution({
          namespace,
          execution: { workflowId },
        })
      ).pendingActivities;
      assert.ok(pending?.length === 1, 'activity pending with heartbeat');
      const during = await observableSurfaces(env, cli, workflowId);
      activities.gate.release?.();
      await handle.result();
      const history = await handle.fetchHistory();
      return {
        surfaces: [
          ...during,
          ...(await observableSurfaces(env, cli, workflowId)),
        ],
        history,
      };
    });
  } finally {
    await env.teardown();
  }
}

const replay = (
  history: Awaited<ReturnType<typeof run>>['history'],
  dataConverter: DataConverter,
) => Worker.runReplayHistory({ workflowsPath, dataConverter }, history);

test('TP-4 TP-8 TP-9 TP-17 no input, heartbeat, result or failure text reaches Temporal in the clear; replay needs the key', async () => {
  const cli = requireNativeSandbox();
  const root = await mkdtemp(join(tmpdir(), 'canary-native-'));
  const claimCheck = {
    storage: new LocalObjectStorage(root),
    namespace: 'native',
  };
  try {
    const keyRing = new KeyRing({ current: ring('a') });
    // The Worker bundles the workflows with this converter's failureConverterPath (TP-9).
    const converter = createDataConverter({ keyRing, claimCheck });
    const protectedRun = await run(cli, converter, 'canary-protected');
    for (const surface of protectedRun.surfaces) {
      assert.ok(!surface.includes(canary));
    }
    const control = await run(cli, undefined, 'canary-control');
    assert.ok(
      control.surfaces.some((surface) => surface.includes(canary)),
      'control must leak, proving the check can fail',
    );
    await replay(protectedRun.history, converter);
    const rotated = createDataConverter({
      keyRing: new KeyRing({ current: ring('b'), previous: [keyRing.current] }),
      claimCheck,
    });
    await replay(protectedRun.history, rotated);
    const withoutA = createDataConverter({
      keyRing: new KeyRing({ current: ring('b') }),
      claimCheck,
    });
    await assert.rejects(replay(protectedRun.history, withoutA));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
