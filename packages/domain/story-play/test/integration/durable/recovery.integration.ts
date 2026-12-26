// Specification: durable execution and recovery on the Temporal test server, SP-50 and SP-110
// (VERIFICATION.md, Durable). The model transport serves an attempt with the
// script made by the latest `h.storyteller(...)` unless `execute` binds another one.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Client, type WorkflowClientInterceptor } from '@temporalio/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deferred } from '../../fixtures/deferred.js';
import {
  provisionDurable,
  startTemporal,
  type TemporalHost,
} from '../../fixtures/durable-harness.js';
import {
  STORY_RECOVERY_SCHEDULE_ID,
  storyAttemptWorkflowId,
  StoryWorkflowClient,
} from '../../../src/worker/index.js';
import {
  submitting,
  type DurableHarness,
  type Participant,
} from '../../fixtures/harness.js';
import { isRefusal, type Result } from '../../fixtures/target.js';

function granted<T>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused: ${result.refused}`);
  }
  return result;
}

async function admit(h: DurableHarness, owner: Participant) {
  const started = granted(
    await h.play.start(owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
      maximum: h.policy.opening.scripted.cap,
      prompt: 'A tide table written in ink.',
    }),
  );
  const attemptId = h.started.at(-1);
  assert.ok(attemptId !== undefined, 'no attempt was started');
  return { storyId: started.storyId, attemptId };
}

/** The attempt's Workflow, started on a live Worker that is held just before its first model call. */
async function held(
  h: DurableHarness,
  attemptId: string,
  workflows: StoryWorkflowClient,
) {
  const reached = deferred();
  const gone = deferred();
  const storyteller = h.storyteller(submitting({ text: 'Held.' }));
  h.internals.bind(storyteller, {
    beforeCall: 1,
    reached: () => {
      reached.resolve(undefined);
    },
    gone: gone.promise,
  });
  await workflows.startAttempt(attemptId);
  await reached.promise;
  return {
    storyteller,
    release: () => {
      gone.resolve(undefined);
    },
  };
}

function execution(host: TemporalHost, attemptId: string) {
  return host.env.client.workflow.getHandle(storyAttemptWorkflowId(attemptId));
}

async function eventsOf(host: TemporalHost, attemptId: string) {
  const history = await execution(host, attemptId).fetchHistory();
  return history.events ?? [];
}

const statusOf = async (host: TemporalHost, attemptId: string) =>
  (await execution(host, attemptId).describe()).status.name;

/** A three-hundredth, in whole seconds, of the run timeout that Story Play asks for, so a case can wait for it. */
const hurried: WorkflowClientInterceptor = {
  startWithDetails: (input, next) =>
    next({
      ...input,
      options: {
        ...input.options,
        workflowRunTimeout: {
          seconds:
            input.options.workflowRunTimeout?.seconds?.divide(300) ?? null,
        },
      },
    }),
};

let temporal: TemporalHost;
beforeAll(async () => {
  temporal = await startTemporal({ losesWorkers: true });
});
afterAll(async () => {
  await temporal.close();
});

// The limits are the Workflow's own here: this file's other server shortens the sign of life.
describe('the limits of an execution', () => {
  let real: TemporalHost;
  let h: DurableHarness;
  beforeAll(async () => {
    real = await startTemporal();
    h = await provisionDurable(real);
  });
  afterAll(async () => {
    await h.cleanup();
    await real.close();
  });

  it('SP-261 a cancelled execution waits for the step it is running', async () => {
    const owner = await h.participant();
    const { attemptId } = await admit(h, owner);
    const workflows = new StoryWorkflowClient(real.env.client, h.taskQueue);
    const step = await held(h, attemptId, workflows);

    try {
      await execution(real, attemptId).cancel();
      await expect
        .poll(
          async () =>
            (await eventsOf(real, attemptId)).some(
              (event) => event.activityTaskCancelRequestedEventAttributes,
            ),
          { timeout: 10_000 },
        )
        .toBe(true);
      assert.equal(await statusOf(real, attemptId), 'RUNNING');
      const limits = (await eventsOf(real, attemptId)).flatMap(
        (event) =>
          event.activityTaskScheduledEventAttributes?.heartbeatTimeout?.seconds?.toNumber() ??
          [],
      );
      assert.deepEqual(limits, [30]);
    } finally {
      step.release();
    }
    // It ends as cancelled, or as published if the answer came before the cancellation did.
    await Promise.allSettled([execution(real, attemptId).result()]);
    assert.notEqual(await statusOf(real, attemptId), 'RUNNING');
  }, 20_000);

  // About 3 s: the run timeout of 15.5 minutes, cut to a three-hundredth.
  it('SP-262 an execution that cannot go on ends in time, and recovery ends its attempt', async () => {
    const owner = await h.participant();
    const { attemptId } = await admit(h, owner);
    const client = new Client({
      connection: real.env.connection,
      namespace: real.env.namespace ?? 'default',
      dataConverter: real.dataConverter,
      interceptors: { workflow: [hurried] },
    });
    const workflows = new StoryWorkflowClient(client, h.taskQueue);
    const step = await held(h, attemptId, workflows);

    try {
      await expect
        .poll(() => statusOf(real, attemptId), { timeout: 10_000 })
        .toBe('TIMED_OUT');
      await h.runRecovery();
      assert.deepEqual(await h.awaitEnd(attemptId), {
        state: 'failed',
        reason: 'model_failure',
      });
    } finally {
      step.release();
    }
    // Time for the released call to reach the provider, had anything let it.
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    assert.deepEqual(step.storyteller.sends, [0]);
  }, 30_000);
});

describe('a start that failed after commit', () => {
  let h: DurableHarness;
  beforeAll(async () => {
    h = await provisionDurable(temporal, { startFails: true });
  });
  afterAll(async () => {
    await h.cleanup();
  });

  it('SP-50 SP-110 answers the command, and the recovery workflow starts the attempt to its passage', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await admit(h, owner);
    h.storyteller(submitting({ text: 'Tide.' }));
    const attempts = h.started.filter((id) => id === attemptId).length;

    await h.runRecovery();

    assert.ok(h.started.filter((id) => id === attemptId).length > attempts);
    assert.deepEqual(await h.awaitEnd(attemptId), {
      state: 'published',
      passage: 1,
    });
    assert.equal(
      granted(await h.play.readStory(owner, storyId)).passage?.text,
      'Tide.',
    );
  });
});

describe('durable recovery', () => {
  let h: DurableHarness;
  beforeAll(async () => {
    h = await provisionDurable(temporal);
  });
  afterAll(async () => {
    await h.cleanup();
  });

  // About 2.5 s: Temporal gives a lost Worker's attempt away only once its heartbeats have stopped.
  it('SP-50 SP-57 SP-67 SP-260 an attempt whose Worker is lost in the middle is finished by another one, repeating no call and no write', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await admit(h, owner);
    const storyteller = h.storyteller(submitting({ text: 'Survived.' }));
    await h.executeUntilLost(attemptId, storyteller, 2);
    assert.deepEqual(storyteller.sends, [1, 0]);
    await h.replaceWorker();

    const end = await h.awaitEnd(attemptId);
    assert.deepEqual(end, { state: 'published', passage: 1 });
    assert.deepEqual(storyteller.sends, [1, 1]);
    assert.deepEqual(
      await h.rows(
        `select r.path, r.revision from story_workspace_revision r
           join story_attempt a on a.step_id = r.step_id where a.id = $1`,
        [attemptId],
      ),
      [{ path: 'passage.md', revision: 1 }],
    );
    assert.equal(
      granted(await h.play.readStory(owner, storyId)).passage?.text,
      'Survived.',
    );
    assert.equal((await h.operationOf(attemptId))?.state, 'delivered');
  });

  // About 3 s: the step is held for longer than the file's shortened limit of 2 s.
  it('SP-260 a step that takes longer than the limit is not taken as lost while its Worker gives its sign of life', async () => {
    const owner = await h.participant();
    const { attemptId } = await admit(h, owner);
    const workflows = new StoryWorkflowClient(temporal.env.client, h.taskQueue);
    const step = await held(h, attemptId, workflows);
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    step.release();

    await execution(temporal, attemptId).result();

    const tries = (await eventsOf(temporal, attemptId)).flatMap(
      (event) => event.activityTaskStartedEventAttributes?.attempt ?? [],
    );
    assert.deepEqual(tries, [1]);
  }, 20_000);

  it('SP-110 every Worker keeps one recovery schedule at start, and a later one brings its interval up to date', async () => {
    const client = new StoryWorkflowClient(temporal.env.client, 'recovery');
    await client.keepRecoverySchedule({ intervalMs: 3_600_000 });
    await client.keepRecoverySchedule({ intervalMs: 7_200_000 });
    const { spec, action, policies } = await temporal.env.client.schedule
      .getHandle(STORY_RECOVERY_SCHEDULE_ID)
      .describe();
    assert.deepEqual(
      spec.intervals?.map(({ every }) => every),
      [7_200_000],
    );
    assert.equal(action.workflowType, 'storyRecoveryWorkflow');
    assert.equal(policies.overlap, 'SKIP');
  });
});

it.todo(
  'SP-242 after the loss of a Worker no step with a recorded result runs again',
);
it.todo(
  'SP-244 a file read before the loss of a Worker can be changed after it',
);
it.todo('SP-263 a step whose stored payload is gone is not tried again');

it.todo(
  'SP-243 an answer taken before the loss of a Worker is kept when the time left is short',
);
it.todo(
  'SP-258 SP-259 each step has its longest time and its tries, within what the Worker allows',
);
it.todo(
  'SP-264 a changed order of calls fails the replay of a recorded history',
);
it.todo('SP-265 the history of the largest turn stays below 10 MB');
