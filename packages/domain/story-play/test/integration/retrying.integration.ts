// Specification: retrying a step (SP-40 to SP-46): what retry loads, locks and writes. What a retry
// is, is decided in retry-step-rules.test, and why an attempt failed in turn-end.test.
// VERIFICATION.md, Integration. Each test makes its own participants and stories.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  MODEL_FAILURE,
  provision,
  submitting,
  type Harness,
  type Participant,
} from '../fixtures/harness.js';
import { snapshot } from '../fixtures/stored-data.js';
import { isRefusal, type Result, type StepState } from '../fixtures/target.js';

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
  admitted(await h.play.choose(owner, { storyId, passage: 1, option: 0 }));
  return { storyId, attemptId: lastAttempt(h) };
}

/** The failed continuation's retry as the story view offers it. */
async function retryOffered(h: Harness, owner: Participant, storyId: string) {
  const view = admitted(await h.play.readStory(owner, storyId));
  const continuation: StepState | null = view.continuation;
  if (continuation?.state !== 'failed' || !continuation.retry) {
    assert.fail(
      `the continuation is ${continuation?.state ?? 'absent'}, or has no retry`,
    );
  }
  const { reason, retry } = continuation;
  return { reason, retry };
}

describe('retrying a step', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision();
  });
  afterAll(async () => {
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

  it('SP-40 SP-33 a failed attempt of a story the actor may not play is not found through one they may, also once it was retried', async () => {
    const [owner, other] = [await h.participant(), await h.participant()];
    const mine = await h.startedStory(owner, 1);
    const theirs = await chosenStory(h, other);
    await h.runAttempt(theirs.attemptId, h.storyteller([MODEL_FAILURE]));
    await retryOffered(h, other, theirs.storyId);
    const input = { attemptId: theirs.attemptId };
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
    await retryOffered(h, owner, storyId);
    const input = { storyId, attemptId };
    const results = await Promise.all(
      Array.from({ length: 8 }, () => h.play.retry(owner, input)),
    );
    assert.equal(new Set(results.map((r) => admitted(r).attemptId)).size, 1);
    assert.equal(results.filter((r) => !isRefusal(r) && !r.replayed).length, 1);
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

  it('SP-276 a freeze while a step runs stops it before its next call, as paused', async () => {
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
    assert.equal((await retryOffered(h, owner, storyId)).reason, 'paused');
  });

  it('SP-462 a limit reached while a step runs neither stops nor tells it, and only the next is refused', async () => {
    const step = async (reached: boolean) => {
      const owner = await h.participant();
      const { storyId, attemptId } = await chosenStory(h, owner);
      const storyteller = h.storyteller(submitting({}));
      const end = await h.runAttempt(
        attemptId,
        storyteller,
        reached
          ? {
              at: 'before_authorize',
              call: 2,
              run: () => owner.setAllowance('1'),
            }
          : undefined,
      );
      assert.deepEqual(end, { state: 'published', passage: 2 });
      return { owner, storyId, attemptId, storyteller };
    };
    const free = await step(false);
    const limited = await step(true);
    // The fixture numbers each story's passages apart; nothing else may differ.
    const shown = ({ storyteller }: typeof free) =>
      JSON.stringify(storyteller.requests).replace(
        /Passage \d+\./g,
        'Passage.',
      );
    assert.equal(free.storyteller.requests.length, 2);
    assert.equal(shown(limited), shown(free));
    const operation = await h.operationOf(limited.attemptId);
    assert.ok(BigInt(operation?.charged ?? 0) > 0n, 'the step is counted');
    assert.deepEqual(
      await h.play.choose(limited.owner, {
        storyId: limited.storyId,
        passage: 2,
        option: 0,
      }),
      { refused: 'allowance_used_up' },
    );
  });

  it('SP-36 a retry is refused as writing_paused while the payer is frozen, and admitted after', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await chosenStory(h, owner);
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const { retry } = await retryOffered(h, owner, storyId);
    await owner.freeze(true);
    assert.deepEqual(await h.play.retry(owner, { storyId, ...retry }), {
      refused: 'writing_paused',
    });
    await owner.freeze(false);
    admitted(await h.play.retry(owner, { storyId, ...retry }));
  });
});
