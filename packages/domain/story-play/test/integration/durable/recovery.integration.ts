// Specification: durable execution and recovery on the Temporal test server, SP-50 and SP-110
// (VERIFICATION.md, Durable). The model transport serves an attempt with the
// script made by the latest `h.storyteller(...)` unless `execute` binds another one.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  provisionDurable,
  startTemporal,
  type TemporalHost,
} from '../../fixtures/durable-harness.js';
import {
  STORY_RECOVERY_SCHEDULE_ID,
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

let temporal: TemporalHost;
beforeAll(async () => {
  temporal = await startTemporal({ losesWorkers: true });
});
afterAll(async () => {
  await temporal.close();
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
  it('SP-50 SP-57 SP-67 an attempt whose Worker is lost in the middle is finished by another one, repeating no call and no write', async () => {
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
it.todo('SP-260 a step whose Worker gives no sign of life is run elsewhere');
it.todo('SP-261 a cancelled execution waits for the step it is running');
it.todo(
  'SP-262 an execution that cannot go on ends in time, and recovery ends its attempt',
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
