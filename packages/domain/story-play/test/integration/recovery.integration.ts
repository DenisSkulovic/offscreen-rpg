// Specification: the recovery pass, SP-110, SP-112, SP-113 and SP-115: what it loads,
// settles and writes (what it does with an attempt is decided in recovery-decision.test), in process through
// `h.recover(...)` (VERIFICATION.md, Integration). The real workflows are proved in the durable suite.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  provision,
  submitting,
  type Harness,
  type Participant,
} from '../fixtures/harness.js';
import { holdStory } from '../fixtures/story-lock.js';
import { isRefusal, type Result, type StoryView } from '../fixtures/target.js';

function granted<T>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused: ${result.refused}`);
  }
  return result;
}

function lastAttempt(h: Harness): string {
  const id = h.started.at(-1);
  assert.ok(id !== undefined, 'no attempt was started');
  return id;
}

/** A story at passage 1 with a continuation admitted: returns the story and its attempt. */
async function admittedStep(h: Harness, owner: Participant) {
  const { storyId } = await h.startedStory(owner, 1);
  const maximum = await h.maximumFor(owner, storyId);
  granted(
    await h.play.choose(owner, { storyId, passage: 1, option: 0, maximum }),
  );
  return { storyId, attemptId: lastAttempt(h) };
}

async function viewOf(
  h: Harness,
  owner: Participant,
  storyId: string,
): Promise<StoryView> {
  return granted(await h.play.readStory(owner, storyId));
}

describe('the recovery pass', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision();
  });
  afterAll(async () => {
    await h.cleanup();
  });

  it('SP-110 SP-171 SP-173 publishes a sealed attempt whose execution ended, without asking the Storyteller again', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await admittedStep(h, owner);
    const storyteller = h.storyteller(submitting({ text: 'Sealed text.' }));
    const end = await h.runAttempt(attemptId, storyteller, {
      at: 'after_seal',
    });
    assert.equal(end.state, 'interrupted');
    assert.equal((await viewOf(h, owner, storyId)).passage?.number, 1);
    const requests = storyteller.requests.length;
    const sealed = await h.operationOf(attemptId);
    assert.equal(sealed?.state, 'open');

    await h.recover({ executionEnded: true });

    const published = granted(await h.play.readPassage(owner, storyId, 2));
    assert.equal(published.text, 'Sealed text.');
    assert.equal((await viewOf(h, owner, storyId)).continuation, null);
    // SP-171: publishing only closes the operation; it charges nothing more.
    assert.deepEqual(await h.operationOf(attemptId), {
      ...sealed,
      state: 'delivered',
    });
    assert.equal(storyteller.requests.length, requests);
  });

  it('SP-110 SP-112 SP-45 fails an attempt whose execution ended before its first call was sent, at no charge', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await admittedStep(h, owner);
    const storyteller = h.storyteller(submitting({}));
    const died = await h.runAttempt(attemptId, storyteller, {
      at: 'before_send',
      call: 1,
    });
    assert.equal(died.state, 'interrupted');

    await h.recover({ executionEnded: true });

    const view = await viewOf(h, owner, storyId);
    assert.equal(view.continuation?.state, 'failed');
    assert.equal(view.passage?.number, 1);
    const operation = await h.operationOf(attemptId);
    assert.deepEqual([operation?.state, operation?.charged], ['failed', '0']);
    assert.deepEqual(storyteller.sends, [0], 'recovery sent a model call');
  });

  it('SP-110 SP-112 SP-115 settles the call an ended execution left open at its reservation and fails the attempt, without sending', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await admittedStep(h, owner);
    const storyteller = h.storyteller(submitting({}));
    const died = await h.runAttempt(attemptId, storyteller, {
      at: 'after_send',
      call: 1,
    });
    assert.equal(died.state, 'interrupted');
    const sends = [...storyteller.sends];

    await h.recover({ executionEnded: true });

    const view = await viewOf(h, owner, storyId);
    assert.equal(view.continuation?.state, 'failed');
    assert.equal(view.passage?.number, 1);
    assert.deepEqual(
      {
        state: (await h.operationOf(attemptId))?.state,
        charged: (await h.operationOf(attemptId))?.charged,
      },
      { state: 'failed', charged: '100000' },
    );
    assert.deepEqual(storyteller.sends, sends, 'recovery sent a model call');
  });

  it('SP-257 SP-224 two passes that meet over one attempt fail it once and report that end once', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await admittedStep(h, owner);
    const storyteller = h.storyteller(submitting({}));
    const died = await h.runAttempt(attemptId, storyteller, {
      at: 'before_send',
      call: 1,
    });
    assert.equal(died.state, 'interrupted');

    // Both passes have taken the attempt as unfinished when the lock is given up.
    const held = await holdStory(h, storyId);
    const passes = Promise.all([
      h.recover({ executionEnded: true }),
      h.recover({ executionEnded: true }),
    ]);
    await h.waitUntilBlocked(2);
    await held.finish();
    await passes;

    assert.deepEqual(
      h.attemptEnds
        .filter((report) => report.attemptId === attemptId)
        .map(({ outcome }) => outcome),
      ['failed'],
    );
  });

  it('SP-257 SP-224 SP-131 recovery that meets an erasure over one sealed attempt leaves one report of its end', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await admittedStep(h, owner);
    const died = await h.runAttempt(attemptId, h.storyteller(submitting({})), {
      at: 'after_seal',
    });
    assert.equal(died.state, 'interrupted');

    // Erasure asks for the lock first, then the pass that has the attempt as sealed.
    const held = await holdStory(h, storyId);
    const erasing = h.play.eraseStory(storyId);
    await h.waitUntilBlocked();
    const passing = h.recover({ executionEnded: true });
    await h.waitUntilBlocked(2);
    await held.finish();
    await Promise.all([erasing, passing]);

    assert.deepEqual(
      h.attemptEnds
        .filter((report) => report.attemptId === attemptId)
        .map(({ outcome, reason }) => [outcome, reason]),
      [['failed', 'cancelled']],
    );
  });
});
