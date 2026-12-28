import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { test, vi } from 'vitest';
import { Client } from '@temporalio/client';
import { Worker } from '@temporalio/worker';
import type { DataConverter } from '@temporalio/common';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import { createDataConverter, KeyRing } from '@offscreen/temporal-payloads';
import { must } from '../fixtures/must.js';
import * as activities from './fixtures/activities.js';
import {
  observableSurfaces,
  requireCli,
  startServer,
} from './fixtures/harness.js';

const canary = 'CANARY-9d41c2e07b';
const workflowsPath = fileURLToPath(
  new URL('./fixtures/canary.workflow.ts', import.meta.url),
);
function ring(id: string, key = randomBytes(32)) {
  return { id, key };
}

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
      assert.ok(pending.length === 1, 'activity pending with heartbeat');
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

async function replay(
  history: Awaited<ReturnType<typeof run>>['history'],
  dataConverter: DataConverter,
): Promise<void> {
  await Worker.runReplayHistory({ workflowsPath, dataConverter }, history);
}

test(
  'TP-4 TP-6 TP-8 TP-9 TP-17 no input, heartbeat, result or failure text reaches Temporal in the clear; replay needs the key',
  { timeout: 30_000 },
  async () => {
    const cli = requireCli();
    const claimCheck = {
      storage: new MemoryObjectStorage(),
      namespace: 'native',
    };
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
  },
);

test(
  'TP-7 TP-28 a Workflow started with a readable input is not worked on, and the refusal names no part of it',
  { timeout: 30_000 },
  async () => {
    const env = await startServer(requireCli());
    try {
      const dataConverter = createDataConverter({
        keyRing: new KeyRing({ current: ring('a') }),
        claimCheck: { storage: new MemoryObjectStorage(), namespace: 'native' },
      });
      const worker = await Worker.create({
        connection: env.nativeConnection,
        taskQueue: 'readable',
        workflowsPath,
        activities,
        dataConverter,
      });

      const events = await worker.runUntil(async () => {
        // A program that was built without the converter.
        const handle = await env.client.workflow.start('largeWorkflow', {
          args: [canary],
          taskQueue: 'readable',
          workflowId: 'readable',
        });
        const seen = await vi.waitUntil(
          async () => {
            const history = must((await handle.fetchHistory()).events);
            return history.some(
              (event) =>
                event.workflowTaskFailedEventAttributes ??
                event.workflowTaskCompletedEventAttributes,
            )
              ? history
              : undefined;
          },
          { timeout: 15_000, interval: 100 },
        );
        // One that was not refused has ended already.
        await handle.terminate().catch(() => undefined);
        return seen;
      });

      const failure = must(
        events.find((event) => event.workflowTaskFailedEventAttributes)
          ?.workflowTaskFailedEventAttributes?.failure,
        'a failed Workflow task',
      );
      assert.equal(failure.applicationFailureInfo?.type, 'PayloadDecodeError');
      const [attributes] = await must(dataConverter.payloadCodecs?.[0]).decode([
        must(failure.encodedAttributes),
      ]);
      const said = Buffer.from(must(must(attributes).data)).toString('utf8');
      assert.ok(
        said.includes('Payload decode failed: payload is not encrypted'),
      );
      assert.ok(!said.includes(canary));
      assert.ok(
        !events.some((event) => event.activityTaskScheduledEventAttributes),
      );
    } finally {
      await env.teardown();
    }
  },
);
