// Specification: what Story Play's Workflows meet in the release, on the Temporal test server: the
// payload converter and the pinned builds of the Worker (VERIFICATION.md, Durable).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import proto from '@temporalio/proto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  FIRST_BUILD,
  provisionDurable,
  startTemporal,
  type TemporalHost,
} from '../../fixtures/durable-harness.js';
import { storyAttemptWorkflowId } from '../../../src/worker/index.js';
import { submitting, type DurableHarness } from '../../fixtures/harness.js';
import { isRefusal } from '../../fixtures/target.js';

/** 600 KiB, far over the claim threshold of 128 KiB. */
const LARGE = 'x'.repeat(600_000);

async function admit(h: DurableHarness) {
  const owner = await h.participant();
  const started = await h.play.start(owner, {
    clientKey: randomUUID(),
    mode: 'scripted',
    maximum: h.policy.opening.scripted.cap,
    prompt: 'A lighthouse that answers in letters.',
  });
  assert.ok(!isRefusal(started));
  const attemptId = h.started.at(-1);
  assert.ok(attemptId !== undefined, 'no attempt was started');
  return attemptId;
}

/** Every payload's bytes anywhere in a history. */
function payloadsOf(value: unknown): Uint8Array[] {
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  if ('metadata' in value && 'data' in value) {
    return value.data instanceof Uint8Array ? [value.data] : [];
  }
  return Object.values(value).flatMap(payloadsOf);
}

let temporal: TemporalHost;
let h: DurableHarness;
beforeAll(async () => {
  temporal = await startTemporal({ losesWorkers: true });
  h = await provisionDurable(temporal);
});
afterAll(async () => {
  await h.cleanup();
  await temporal.close();
});

function execution(attemptId: string) {
  return temporal.env.client.workflow.getHandle(
    storyAttemptWorkflowId(attemptId),
  );
}

/** The attempt's real Workflow, its argument padded past the claim threshold with what it ignores. */
async function startPadded(attemptId: string) {
  await temporal.env.client.workflow.start('storyAttemptWorkflow', {
    workflowId: storyAttemptWorkflowId(attemptId),
    taskQueue: h.taskQueue,
    args: [{ attemptId, ignored: LARGE }],
  });
}

const {
  PENDING_ACTIVITY_STATE_SCHEDULED: SCHEDULED,
  PENDING_ACTIVITY_STATE_STARTED: STARTED,
} = proto.temporal.api.enums.v1.PendingActivityState;

/** How many tasks wait for a Worker of the harness's first build. */
async function waitingForFirstBuild() {
  const { versionTaskQueues } =
    await temporal.env.client.workflowService.describeWorkerDeploymentVersion({
      namespace: temporal.env.namespace ?? 'default',
      deploymentVersion: {
        deploymentName: h.taskQueue,
        buildId: FIRST_BUILD,
      },
      reportTaskQueueStats: true,
    });
  return versionTaskQueues.reduce(
    (sum, queue) => sum + Number(queue.stats?.approximateBacklogCount ?? 0),
    0,
  );
}

describe('the payload converter of the Worker', () => {
  it('SP-50 TP-4 TP-15 nothing an attempt hands to Temporal can be read there', async () => {
    const attemptId = await admit(h);
    await h.execute(attemptId, h.storyteller(submitting({ text: 'Sealed.' })));
    await execution(attemptId).result();
    const payloads = payloadsOf(await execution(attemptId).fetchHistory());
    expect(payloads.length).toBeGreaterThan(0);
    expect(
      payloads.filter((data) => Buffer.from(data).includes(attemptId)),
    ).toEqual([]);
  });

  it('SP-50 TP-10 an input too large for the history is kept in object storage, and the attempt runs to its passage', async () => {
    const attemptId = await admit(h);
    h.internals.bind(h.storyteller(submitting({ text: 'Large.' })));
    await startPadded(attemptId);
    await execution(attemptId).result();
    expect((await h.awaitEnd(attemptId)).state).toBe('published');
    const history = await execution(attemptId).fetchHistory();
    const inHistory = payloadsOf(history).reduce(
      (sum, data) => sum + data.byteLength,
      0,
    );
    expect(inHistory).toBeLessThan(64 * 1024);
    expect(temporal.storedPayloads.count()).toBeGreaterThan(0);
  });

  it('SP-50 TP-12 an attempt whose stored input is gone runs no step and sends nothing', async () => {
    const attemptId = await admit(h);
    const storyteller = h.storyteller(submitting({ text: 'Never.' }));
    h.internals.bind(storyteller);
    await h.stopWorker();
    await startPadded(attemptId);
    const stored = temporal.storedPayloads.count();
    await temporal.storedPayloads.expire();
    await h.replaceWorker();
    expect(stored).toBeGreaterThan(0);

    await expect
      .poll(
        async () => {
          const { events } = await execution(attemptId).fetchHistory();
          return events?.some(
            (event) => event.workflowTaskFailedEventAttributes,
          );
        },
        { timeout: 8000 },
      )
      .toBe(true);
    const { events } = await execution(attemptId).fetchHistory();
    expect(
      events?.filter((event) => event.activityTaskScheduledEventAttributes),
    ).toEqual([]);
    expect(storyteller.requests).toEqual([]);
    await execution(attemptId).terminate();
  });
});

describe('a Worker pinned to its build', () => {
  // About 3 s: the lost Worker's attempt is offered again only once its heartbeats have stopped.
  it('SP-50 WRK-45 WRK-46 an attempt whose Worker is lost is not taken over by another build, and one of its own finishes it', async () => {
    const attemptId = await admit(h);
    const first = h.storyteller(submitting({ text: 'Kept.' }));
    await h.executeUntilLost(attemptId, first, 2);
    // Whoever runs the step again would run it to the passage.
    h.internals.bind(first);
    await h.deploy('another-build');

    // Temporal offers the step again once the lost Worker's heartbeats have stopped. It then
    // waits for its build, unless a Worker of another one takes it.
    await expect
      .poll(
        async () => {
          const { status, raw } = await execution(attemptId).describe();
          const step = raw.pendingActivities?.[0];
          return (
            status.name !== 'RUNNING' ||
            ((step?.attempt ?? 0) > 1 &&
              (step?.state === STARTED || (await waitingForFirstBuild()) > 0))
          );
        },
        { timeout: 7000 },
      )
      .toBe(true);
    const offered = await execution(attemptId).describe();
    expect(offered.status.name).toBe('RUNNING');
    expect(offered.raw.pendingActivities?.[0]?.state).toBe(SCHEDULED);
    // The newer build is at work, and the step is still not its own.
    const later = await admit(h);
    await h.execute(later, h.storyteller(submitting({ text: 'Newer.' })));
    expect((await h.awaitEnd(later)).state).toBe('published');
    expect(await waitingForFirstBuild()).toBeGreaterThan(0);
    expect(first.sends).toEqual([1, 0]);

    h.internals.bind(first);
    await h.replaceWorker();
    expect((await h.awaitEnd(attemptId)).state).toBe('published');
    expect(first.sends).toEqual([1, 1]);
  });
});
