// Specification: retrying a step (SP-40 to SP-46): what retry loads, locks and writes. What a retry
// is, is decided in retry-decision.test, and why an attempt failed in turn-result.test.
// VERIFICATION.md, Integration. Each test makes its own participants and stories.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  call,
  MODEL_FAILURE,
  provision,
  submitting,
  tools,
  UNKNOWN_OUTCOME,
  type Harness,
  type Participant,
} from '../harness.js';
import { snapshot } from './stored-data.js';
import { isRefusal, type Result, type StepState } from '../target.js';

const ALLOWANCE = '50000000';

function admitted<T extends object>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused with ${result.refused}`);
  }
  return result;
}

function lastAttempt(h: Harness): string {
  const id = h.started.at(-1);
  if (id === undefined) {
    assert.fail('no attempt was started');
  }
  return id;
}

/** A story at passage 1 whose continuation (choosing option 0) has been admitted, with its first attempt id. */
async function chosenStory(
  h: Harness,
  owner: Participant,
  mode: 'scripted' | 'live' = 'scripted',
) {
  const { storyId } = await h.startedStory(owner, 1, mode);
  const maximum = await h.maximumFor(owner, storyId);
  admitted(
    await h.play.choose(owner, { storyId, passage: 1, option: 0, maximum }),
  );
  return { storyId, attemptId: lastAttempt(h) };
}

/** The failed continuation's retry as the story view offers it. */
async function retryOffered(h: Harness, owner: Participant, storyId: string) {
  const view = admitted(await h.play.readStory(owner, storyId));
  const continuation: StepState | null = view.continuation;
  if (continuation?.state !== 'failed') {
    assert.fail(
      `the continuation is ${continuation?.state ?? 'absent'}, not failed`,
    );
  }
  return continuation;
}

describe('retrying a step', () => {
  let h: Harness;
  before(async () => {
    h = await provision();
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-40 after a known failure a retry admits a new attempt of the same step with a new operation and publishes passage 2', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await chosenStory(h, owner);
    assert.equal(
      (await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]))).state,
      'failed',
    );
    const offered = await retryOffered(h, owner, storyId);
    assert.equal(offered.retry.attemptId, attemptId);

    const retried = admitted(
      await h.play.retry(owner, {
        storyId,
        attemptId,
        maximum: offered.retry.maximum,
      }),
    );
    assert.equal(retried.replayed, false);
    assert.notEqual(retried.attemptId, attemptId);
    assert.equal(lastAttempt(h), retried.attemptId);
    assert.equal((await h.operationOf(retried.attemptId))?.state, 'open');
    assert.equal((await h.operationOf(attemptId))?.state, 'failed');

    const end = await h.runAttempt(
      retried.attemptId,
      h.storyteller(submitting({ text: 'It worked.' })),
    );
    assert.deepEqual(end, { state: 'published', passage: 2 });
    const passage1 = admitted(await h.play.readPassage(owner, storyId, 1));
    assert.equal(passage1.chosen, 0);
  });

  it('SP-40 a retry is admitted under the admission rules: a lower maximum refuses it', async () => {
    const owner = await h.participant({
      allowance: ALLOWANCE,
    });
    const { storyId, attemptId } = await chosenStory(h, owner, 'live');
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const offered = await retryOffered(h, owner, storyId);
    const attempts = h.started.length;

    assert.deepEqual(
      await h.play.retry(owner, {
        storyId,
        attemptId,
        maximum: (BigInt(offered.retry.maximum) - 1n).toString(),
      }),
      { refused: 'maximum_changed', maximum: offered.retry.maximum },
    );
    assert.equal(h.started.length, attempts);
  });

  it('SP-40 a reader without play capability cannot retry', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await chosenStory(h, owner);
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const offered = await retryOffered(h, owner, storyId);
    const reader = await h.addMember(storyId, owner, ['read']);
    assert.deepEqual(
      await h.play.retry(reader, {
        storyId,
        attemptId,
        maximum: offered.retry.maximum,
      }),
      {
        refused: 'not_found',
      },
    );
  });

  it('SP-40 SP-33 a failed attempt of a story the actor may not play is not found through one they may, also once it was retried', async () => {
    const [owner, other] = [await h.participant(), await h.participant()];
    const mine = await h.startedStory(owner, 1);
    const theirs = await chosenStory(h, other);
    await h.runAttempt(theirs.attemptId, h.storyteller([MODEL_FAILURE]));
    const { maximum } = (await retryOffered(h, other, theirs.storyId)).retry;
    const input = { attemptId: theirs.attemptId, maximum };
    const through = () =>
      h.play.retry(owner, { ...input, storyId: mine.storyId });
    const refusedUnchanged = async () => {
      const before = await snapshot(h);
      assert.deepEqual(await through(), { refused: 'not_found' });
      assert.deepEqual(await snapshot(h), before);
    };
    await refusedUnchanged();
    admitted(await h.play.retry(other, { ...input, storyId: theirs.storyId }));
    await refusedUnchanged();
  });

  it('SP-41 concurrent identical retries admit one new attempt', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await chosenStory(h, owner);
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const offered = await retryOffered(h, owner, storyId);
    const input = { storyId, attemptId, maximum: offered.retry.maximum };
    const results = await Promise.all(
      Array.from({ length: 8 }, () => h.play.retry(owner, input)),
    );
    assert.equal(new Set(results.map((r) => admitted(r).attemptId)).size, 1);
    assert.equal(results.filter((r) => !isRefusal(r) && !r.replayed).length, 1);
  });

  it('SP-42 while an attempt is held because an outcome is unknown a retry is outcome_uncertain', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await chosenStory(h, owner);
    assert.deepEqual(
      await h.runAttempt(attemptId, h.storyteller([UNKNOWN_OUTCOME])),
      { state: 'held' },
    );
    const view = admitted(await h.play.readStory(owner, storyId));
    assert.equal(view.continuation?.state, 'held');
    const attempts = h.started.length;
    assert.deepEqual(
      await h.play.retry(owner, {
        storyId,
        attemptId,
        // A held step shows no next step, so the maximum is the policy's own (SP-32).
        maximum: h.policy.continuation.scripted.cap,
      }),
      { refused: 'outcome_uncertain' },
    );
    assert.equal(h.started.length, attempts);
  });

  it('SP-44 nothing retries a failed step by itself and the story keeps its passage and options', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await chosenStory(h, owner);
    const before = admitted(await h.play.readPassage(owner, storyId, 1));
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const attempts = h.started.length;
    h.clock.advance(24 * 60 * 60 * 1000);
    await h.recover();
    await h.recover();
    assert.equal(h.started.length, attempts);

    const view = admitted(await h.play.readStory(owner, storyId));
    assert.ok(view.passage);
    assert.equal(view.passage.number, 1);
    assert.deepEqual(view.passage.options, before.options);
    assert.equal(view.passage.chosen, 0);
    assert.equal(view.continuation?.state, 'failed');
  });

  it('SP-45 a refused call closes the operation as failed at no charge', async () => {
    const owner = await h.participant({
      allowance: ALLOWANCE,
    });
    const { attemptId } = await chosenStory(h, owner, 'live');
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const operation = await h.operationOf(attemptId);
    assert.ok(operation);
    assert.equal(operation.state, 'failed');
    assert.equal(operation.charged, '0');
  });

  it('SP-36 SP-46 a freeze stops the running step as paused; a retry waits for the unfreeze', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await chosenStory(h, owner);
    const storyteller = h.storyteller(submitting({}));
    const end = await h.runAttempt(attemptId, storyteller, {
      at: 'before_authorize',
      call: 1,
      run: () => owner.freeze(true),
    });
    assert.deepEqual(end, { state: 'failed', reason: 'paused' });
    assert.ok(storyteller.sends.every((n) => n === 0));
    const offered = await retryOffered(h, owner, storyId);
    assert.equal(offered.reason, 'paused');
    const retry = () =>
      h.play.retry(owner, {
        storyId,
        attemptId: offered.retry.attemptId,
        maximum: offered.retry.maximum,
      });
    assert.deepEqual(await retry(), { refused: 'writing_paused' });
    await owner.freeze(false);
    assert.equal(isRefusal(await retry()), false);
  });

  it('SP-46 a work limit that follows other work after a refused proposal is reported as work_limit', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await chosenStory(h, owner);
    const limit = h.policy.continuation.scripted.steps;
    const refused = tools(
      call('submit', {
        passage: { text: 'Too few options.' },
        options: [{ label: 'Only one' }],
        publish: [],
        remove: [],
        atHand: [],
      }),
    );
    const steps = [
      refused,
      ...Array.from({ length: limit + 2 }, () =>
        tools(call('library_list', {})),
      ),
    ];
    assert.equal(
      (await h.runAttempt(attemptId, h.storyteller(steps))).state,
      'failed',
    );
    assert.equal((await retryOffered(h, owner, storyId)).reason, 'work_limit');
  });
});
