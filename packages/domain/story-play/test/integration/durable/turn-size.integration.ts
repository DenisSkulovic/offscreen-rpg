// Specification: the size of the history of the largest turn, on the Temporal test server with the
// converter of the real Worker (SP-265). A short turn tells what each kind of step leaves in the
// history; the largest one has as many steps as the work limits allow. That a turn is replayed
// after the loss of its Worker is proven by the cases of SP-242.
import type { Payload } from '@temporalio/common';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { admit } from '../../fixtures/admit.js';
import {
  provisionDurable,
  startTemporal,
  type TemporalHost,
} from '../../fixtures/durable-harness.js';
import { submitting, type DurableHarness } from '../../fixtures/harness.js';
import { payloadsOf } from '../../fixtures/history-payloads.js';
import { route } from '../../fixtures/writer-route.js';
import { derivePolicy } from '../../../src/steps/admission/step-admission.rules.js';
import { storyAttemptWorkflowId } from '../../../src/worker/index.js';

/** Temporal warns of a larger history, and ends the execution of one five times as large. */
const HISTORY_BYTES = 10_000_000;

let temporal: TemporalHost;
let h: DurableHarness;
beforeAll(async () => {
  temporal = await startTemporal();
  h = await provisionDurable(temporal);
});
afterAll(async () => {
  await h.cleanup();
  await temporal.close();
});

const bytesOf = (payloads: readonly Uint8Array[]) =>
  payloads.reduce((sum, { byteLength }) => sum + byteLength, 0);

/** The largest text that the converter leaves in the history, found by halving. */
async function findLargestInline() {
  const isInline = async (bytes: number) => {
    let payloads: Payload[] = [{ metadata: {}, data: new Uint8Array(bytes) }];
    for (const codec of temporal.dataConverter.payloadCodecs ?? []) {
      payloads = await codec.encode(payloads);
    }
    return bytesOf(payloadsOf(payloads)) >= bytes;
  };
  let inline = 0;
  let stored = 1024 * 1024;
  expect(await isInline(stored)).toBe(false);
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

/** The history of a turn of two model calls, each with one tool call. */
async function runShortTurn() {
  const { attemptId } = await admit(h, await h.participant());
  await h.execute(attemptId, h.storyteller(submitting({})));
  const execution = temporal.env.client.workflow.getHandle(
    storyAttemptWorkflowId(attemptId),
  );
  await execution.result();
  const { historySize = Number.POSITIVE_INFINITY } = await execution.describe();
  const { events } = await execution.fetchHistory();
  return { historySize, events: events ?? [] };
}

// Counted are all payloads, each as large as what stays in the history, and what the events hold
// beside them. Not counted are the failures of repeated tries.
it('SP-265 the history of the largest turn stays below 10 MB, whatever its calls hold', async () => {
  const { steps, toolCalls } = derivePolicy({
    scripted: { ...route(), supplier: 'scripted' },
  }).opening.scripted;
  const { historySize, events } = await runShortTurn();

  const activities = events.flatMap((event) => {
    const asked = event.activityTaskScheduledEventAttributes;
    const completed = events.find(
      (other) =>
        other.activityTaskCompletedEventAttributes?.scheduledEventId?.toString() ===
        event.eventId?.toString(),
    );
    return asked
      ? [
          {
            name: asked.activityType?.name,
            payloads: payloadsOf([event, completed]).length,
          },
        ]
      : [];
  });
  // A step of another kind has to be counted below as well.
  expect(activities.map(({ name }) => name)).toEqual([
    'attemptPrepare',
    'attemptModelStep',
    'attemptToolCall',
    'attemptModelStep',
    'attemptToolCall',
    'attemptFinish',
  ]);
  const payloadsPer = (kind: string) =>
    Math.max(
      ...activities.map(({ name, payloads }) => (name === kind ? payloads : 0)),
    );
  const held = payloadsOf(events);
  const payloads =
    held.length +
    (steps - 2) * payloadsPer('attemptModelStep') +
    (toolCalls - 2) * payloadsPer('attemptToolCall');
  const besidePayloads = (historySize - bytesOf(held)) / activities.length;
  const largest =
    payloads * (await findLargestInline()) +
    (steps + toolCalls + 2) * besidePayloads;
  expect(largest, `${String(payloads)} payloads`).toBeLessThan(HISTORY_BYTES);
});
