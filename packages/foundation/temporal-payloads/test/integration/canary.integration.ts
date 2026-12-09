import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Client } from '@temporalio/client';
import { Worker } from '@temporalio/worker';
import { createDataConverter, KeyRing } from '../../dist/index.js';
import { replayWithConverter } from '../../dist/testing.js';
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
  dataConverter: ReturnType<typeof createDataConverter> | undefined,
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

test('E1 canary: zero hits with the codec; negative control shows the canary', async () => {
  const cli = requireNativeSandbox();
  const keyRing = new KeyRing({ current: ring('a') });
  const converter = createDataConverter({ keyRing });
  const protectedRun = await run(cli, converter, 'canary-protected');
  for (const surface of protectedRun.surfaces) {
    assert.ok(!surface.includes(canary));
  }
  const control = await run(cli, undefined, 'canary-control');
  assert.ok(
    control.surfaces.some((surface) => surface.includes(canary)),
    'control must leak, proving the check can fail',
  );
  await replayWithConverter({
    workflowsPath,
    history: protectedRun.history,
    dataConverter: converter,
  });
  const rotated = createDataConverter({
    keyRing: new KeyRing({ current: ring('b'), previous: [keyRing.current] }),
  });
  await replayWithConverter({
    workflowsPath,
    history: protectedRun.history,
    dataConverter: rotated,
  });
  const withoutA = createDataConverter({
    keyRing: new KeyRing({ current: ring('b') }),
  });
  await assert.rejects(
    replayWithConverter({
      workflowsPath,
      history: protectedRun.history,
      dataConverter: withoutA,
    }),
  );
});
