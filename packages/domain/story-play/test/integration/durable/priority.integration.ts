// Specification: the order in which waiting work is taken, on the Temporal test server with one place
// for an Activity and more work than it (SP-466, SP-467): the recovery pass first, then the further
// steps of what has begun, then new attempts, shared between those who asked.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, it } from 'vitest';
import { admit } from '../../fixtures/admit.js';
import { deferred } from '../../fixtures/deferred.js';
import {
  provisionDurable,
  startTemporal,
  type TemporalHost,
} from '../../fixtures/durable-harness.js';
import { submitting, type DurableHarness } from '../../fixtures/harness.js';
import {
  createStoryWorkflowClient,
  STORY_RECOVERY_SCHEDULE_ID,
  storyAttemptWorkflowId,
} from '../../../src/worker/index.js';

let temporal: TemporalHost;
let h: DurableHarness;
beforeAll(async () => {
  // Temporal orders within a part of the queue, and the handful of tasks of this case would be
  // spread over the four parts it makes by default (the defect in REQUIREMENTS.md).
  temporal = await startTemporal({ onePartition: true });
  // A step takes long enough for the one before it to have asked for its next one, as a model call
  // does; an instant step would be followed by whatever waits before that next one has arrived.
  h = await provisionDurable(temporal, { activitySlots: 1, activityMs: 250 });
});
afterAll(async () => {
  await h.cleanup();
  await temporal.close();
});

const eventsOf = async (workflowId: string) =>
  (await temporal.env.client.workflow.getHandle(workflowId).fetchHistory())
    .events ?? [];

/** Once the execution waits for a place for its first Activity. */
async function waiting(workflowId: string) {
  const until = Date.now() + 30_000;
  for (;;) {
    const events = await eventsOf(workflowId);
    if (events.some((event) => event.activityTaskScheduledEventAttributes)) {
      return;
    }
    assert.ok(Date.now() < until, `${workflowId} asked for no Activity`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** The rank and key of the start, and of each Activity, as the history records them. */
async function ranksOf(workflowId: string) {
  const events = await eventsOf(workflowId);
  const start = events[0]?.workflowExecutionStartedEventAttributes?.priority;
  return {
    start: [start?.priorityKey, start?.fairnessKey],
    steps: events.flatMap(({ activityTaskScheduledEventAttributes: step }) =>
      step ? [[step.activityType?.name, step.priority?.priorityKey ?? 0]] : [],
    ),
  };
}

/** An admitted attempt of a new story, waiting for the one place. */
async function ask(owner: Awaited<ReturnType<DurableHarness['participant']>>) {
  const { attemptId } = await admit(h, owner);
  return { attemptId, workflowId: storyAttemptWorkflowId(attemptId) };
}

it('SP-466 SP-467 under a backlog the recovery pass goes first, begun attempts before new ones, and one person’s many do not hold up another', async () => {
  const [holder, many, one] = [
    await h.participant(),
    await h.participant(),
    await h.participant(),
  ];
  // One call ends a turn, and the script answers it for each of the five.
  const submit = submitting({ passage: { text: 'In turn.' } }).slice(1);
  const storyteller = h.storyteller(Array(5).fill(submit).flat());
  const held = await ask(holder);
  // Three is the most that one payer may have running (SP-460).
  const crowd = [await ask(many), await ask(many), await ask(many)];
  const single = await ask(one);

  const reached = deferred();
  const release = deferred();
  h.atStep({ part: 'modelStep', nth: 1, when: 'before' }, async () => {
    reached.resolve(undefined);
    await release.promise;
  });
  await h.execute(held.attemptId, storyteller);
  await reached.promise;
  for (const { attemptId, workflowId } of [...crowd, single]) {
    await h.execute(attemptId, storyteller);
    await waiting(workflowId);
  }
  const workflows = createStoryWorkflowClient(temporal.env.client, h.taskQueue);
  await workflows.keepRecoverySchedule({ intervalMs: 3_600_000 });
  const schedule = temporal.env.client.schedule.getHandle(
    STORY_RECOVERY_SCHEDULE_ID,
  );
  await schedule.trigger();
  let pass: string | undefined;
  while (pass === undefined) {
    const [recent] = (await schedule.describe()).info.recentActions;
    pass = recent?.action.workflow.workflowId;
  }
  await waiting(pass);
  const before = h.ran.length;
  release.resolve(undefined);
  for (const { attemptId } of [held, ...crowd, single]) {
    assert.equal((await h.awaitEnd(attemptId)).state, 'published');
  }
  await schedule.delete();

  const names = new Map([
    [held.workflowId, 'holder'],
    ...crowd.map(
      ({ workflowId }, i) => [workflowId, `many${String(i + 1)}`] as const,
    ),
    [single.workflowId, 'one'],
  ]);
  const order = h.ran
    .slice(before)
    .map(({ type, workflowId }) => [names.get(workflowId) ?? 'recovery', type]);
  process.stdout.write(
    `ORDER ${order.map((step) => step.join(':')).join(' ')}\n`,
  );

  assert.deepEqual(order[0], ['recovery', 'recoveryPass']);
  const prepared = order
    .filter(([, type]) => type === 'attemptPrepare')
    .map(([name]) => name);
  assert.ok(prepared.indexOf('one') <= 1, `one waited: ${prepared.join()}`);
  // Without ranks, all four are begun before any of them takes a further step.
  const third = order.findIndex(
    ([name, type]) => type === 'attemptPrepare' && name === prepared[2],
  );
  const finished = order.findIndex(
    ([name, type]) => type === 'attemptFinish' && name !== 'holder',
  );
  assert.ok(finished >= 0 && finished < third, 'a new one went before begun');

  assert.deepEqual(await ranksOf(single.workflowId), {
    start: [3, one.userId],
    steps: [
      ['attemptPrepare', 0],
      ['attemptModelStep', 2],
      ['attemptToolCall', 2],
      ['attemptFinish', 2],
    ],
  });
  assert.deepEqual((await ranksOf(pass)).start[0], 1);
});
