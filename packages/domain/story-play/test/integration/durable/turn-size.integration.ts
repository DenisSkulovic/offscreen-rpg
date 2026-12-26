// Specification: the history of the largest turn, on the Temporal test server with the converter of
// the real Worker (SP-265). The turn is as long as the work limits allow, each of its calls carries
// as much as stays in the history, and a Worker is lost near its end, so the next one replays it.
import assert from 'node:assert/strict';
import type { Payload } from '@temporalio/common';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { admit } from '../../fixtures/admit.js';
import {
  provisionDurable,
  startTemporal,
  type TemporalHost,
} from '../../fixtures/durable-harness.js';
import {
  call,
  submitting,
  tools,
  type DurableHarness,
  type ScriptedStep,
} from '../../fixtures/harness.js';
import { route } from '../../fixtures/writer-route.js';
import { derivePolicy } from '../../../src/steps/admission/step-admission.rules.js';
import { storyAttemptWorkflowId } from '../../../src/worker/index.js';

/** Temporal warns of a larger history, and may end the execution of one five times as large. */
const HISTORY_BYTES = 10_000_000;
/** More than any payload that stays in the history. */
const LARGE = 1024 * 1024;
/** The longest path of these files, below what a read of one may take (SP-230). */
const PATH_BYTES = 14_000;
/** What a tool call carries beside the files read, and what a file read adds to its path. */
const BESIDE_FILES = 2_000;
const BESIDE_PATH = 150;

const POLICY = derivePolicy({
  scripted: {
    ...route(),
    supplier: 'scripted',
    capMicrousd: { opening: '40000000', continuation: '40000000' },
  },
});
const { steps: STEPS, toolCalls: CALLS } = POLICY.opening.scripted;

let temporal: TemporalHost;
let h: DurableHarness;
beforeAll(async () => {
  temporal = await startTemporal({ losesWorkers: true });
  h = await provisionDurable(temporal, { policy: POLICY });
});
afterAll(async () => {
  await h.cleanup();
  await temporal.close();
});

const sizeOf = ({ data }: Payload) => data?.byteLength ?? 0;

/** The largest text that stays in the history, found by halving. */
async function findLargestInline(): Promise<number> {
  const isInline = async (bytes: number) => {
    let payloads: Payload[] = [
      { metadata: {}, data: new Uint8Array(bytes).fill(65) },
    ];
    for (const codec of temporal.dataConverter.payloadCodecs ?? []) {
      payloads = await codec.encode(payloads);
    }
    return payloads.every((payload) => sizeOf(payload) >= bytes);
  };
  let inline = 0;
  let stored = LARGE;
  assert.equal(await isInline(stored), false);
  while (stored - inline > 1) {
    const middle = Math.floor((inline + stored) / 2);
    if (await isInline(middle)) {
      inline = middle;
    } else {
      stored = middle;
    }
  }
  return inline;
}

/**
 * Every step and every call the limits allow. Files with long paths are read first, so that each
 * later call carries their list both ways; the first of the two submissions is refused.
 */
function largestTurn(largestInline: number): ScriptedStep[] {
  const listed = largestInline - BESIDE_FILES;
  const files = Math.ceil(listed / PATH_BYTES);
  const folders = Math.floor((listed / files - BESIDE_PATH) / 'folder/'.length);
  const paths = Array.from(
    { length: files },
    (_, i) => `${'folder/'.repeat(folders)}${String(i)}.md`,
  );
  const [write, submit] = submitting({});
  assert.ok(write?.kind === 'tools' && submit !== undefined);
  const calls = [
    ...write.calls,
    ...paths.map((path) => call('write_file', { path, content: 'x' })),
    ...paths.map((path) => call('read_file', { path })),
  ];
  while (calls.length < CALLS - 2) {
    calls.push(call('read_file', { path: 'passage.md' }));
  }
  const steps: ScriptedStep[] = [];
  for (let left = STEPS - 2; left > 0; left -= 1) {
    steps.push(tools(...calls.splice(0, Math.ceil(calls.length / left))));
  }
  const refused = submitting({ passage: { file: 'missing.md' } }).slice(1);
  return [...steps, ...refused, submit];
}

/** All events; one answer with all of them can be larger than the client takes. */
async function readEvents(workflowId: string) {
  const events = [];
  let nextPageToken: Uint8Array = new Uint8Array();
  do {
    const page =
      await temporal.env.client.workflowService.getWorkflowExecutionHistory({
        namespace: temporal.env.namespace ?? 'default',
        execution: { workflowId },
        maximumPageSize: 20,
        nextPageToken,
      });
    events.push(...(page.history?.events ?? []));
    nextPageToken = page.nextPageToken;
  } while (nextPageToken.length > 0);
  return events;
}

// About 10 s: the turn has 122 Activities, and the loss of its Worker has to be noticed.
it('SP-265 the largest turn is replayed after a lost Worker, and its history stays below 10 MB whatever its calls hold', async () => {
  const largestInline = await findLargestInline();
  const { attemptId } = await admit(h, await h.participant());
  await h.executeUntilLost(
    attemptId,
    h.storyteller(largestTurn(largestInline)),
    { part: 'toolCall', nth: CALLS - 10, when: 'before' },
  );
  await h.replaceWorker();
  assert.deepEqual(await h.awaitEnd(attemptId), {
    state: 'published',
    passage: 1,
  });

  const workflowId = storyAttemptWorkflowId(attemptId);
  const execution = temporal.env.client.workflow.getHandle(workflowId);
  await execution.result();
  const { historySize = Number.POSITIVE_INFINITY } = await execution.describe();
  const events = await readEvents(workflowId);
  const asked = events.flatMap(
    (event) => event.activityTaskScheduledEventAttributes ?? [],
  );
  const count = (name: string) =>
    asked.filter(({ activityType }) => activityType?.name === name).length;
  assert.equal(count('attemptModelStep'), STEPS);
  assert.equal(count('attemptToolCall'), CALLS);

  const payloads = events.flatMap((event) => [
    ...(event.workflowExecutionStartedEventAttributes?.input?.payloads ?? []),
    ...(event.activityTaskScheduledEventAttributes?.input?.payloads ?? []),
    ...(event.activityTaskCompletedEventAttributes?.result?.payloads ?? []),
  ]);
  // Another mix can fill the payloads that this turn leaves small, up to the size that stays. Left
  // out are the failures of repeated tries: only that of the lost Worker is in the measured size.
  const unused = payloads.reduce(
    (sum, payload) => sum + largestInline - sizeOf(payload),
    0,
  );
  expect(historySize).toBeLessThan(HISTORY_BYTES);
  expect(historySize + unused).toBeLessThan(HISTORY_BYTES);
}, 30_000);
