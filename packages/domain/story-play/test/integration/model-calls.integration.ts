// Specification: the guarded model call (SP-58, SP-69, SP-172, SP-332).
// VERIFICATION.md, Integration; the dispatch rules are financial-integrity.md#required-behavior
// and the ratified generation-step design. Each test makes its own participants and stories.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { turnWordingDigest } from '@offscreen/agents/turn-wording';
import {
  provision,
  submitting,
  CONFLICTING_EFFECT_IDS,
  UNKNOWN_OUTCOME,
  type Harness,
  type Participant,
} from '../fixtures/harness.js';
import { isRefusal, type Result } from '../fixtures/target.js';
import { startWithOpening } from '../fixtures/start-opening.js';

const PROMPT = 'A lighthouse keeper finds a door in the cliff.';

function admitted<T extends object>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused with ${result.refused}`);
  }
  return result;
}

/** Starts an inspected scripted prompt story; the attempt is started but not yet run. */
async function begin(h: Harness, owner: Participant, prompt = PROMPT) {
  const count = h.started.length;
  const started = admitted(
    await startWithOpening(h, owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
      prompt,
      inspect: true,
    }),
  );
  assert.equal(h.started.length, count + 1, 'exactly one attempt was started');
  const attemptId = h.started[count];
  if (attemptId === undefined) {
    assert.fail('no attempt was started');
  }
  return { storyId: started.storyId, attemptId };
}

async function operation(h: Harness, attemptId: string) {
  const found = await h.operationOf(attemptId);
  if (found === null) {
    assert.fail('the attempt has no Usage operation');
  }
  return found;
}

describe('the guarded model call', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision({ deployment: 'development' });
  });
  afterAll(async () => {
    await h.cleanup();
  });

  it('SP-58 each model call is sent once and settled with the supplier evidence, within the operation cap', async () => {
    const owner = await h.participant();
    const { attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({}));
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'published',
      passage: 1,
    });
    assert.equal(storyteller.requests.length, 2);
    assert.deepEqual(storyteller.sends, [1, 1]);
    const found = await operation(h, attemptId);
    assert.equal(found.state, 'delivered');
    // The start admitted it, at the setup's cap.
    assert.equal(found.cap, h.policy.setup.scripted.cap);
    assert.ok(
      BigInt(found.charged) > 0n && BigInt(found.charged) <= BigInt(found.cap),
    );
  });

  it('SP-475 MEX-221 each call of an attempt keeps the identities of its instructions, which no word of the story changes and no erasure removes', async () => {
    const owner = await h.participant();
    const played = async (prompt: string) => {
      const story = await begin(h, owner, prompt);
      await h.runAttempt(story.attemptId, h.storyteller(submitting({})));
      return story;
    };
    const readCalls = (attemptId: string) =>
      h.rows<{ inputs: object; profile: string }>(
        `select c.inputs, s.capture -> 'profile' ->> 'revisionId' as profile
           from model_call c
           join story_attempt a on a.operation_id = c.operation_id
           join story_step s on s.id = a.step_id
          where a.id = $1 order by c.ordinal`,
        [attemptId],
      );

    const story = await played('A sentinel-lighthouse keeps its door shut.');
    const other = await played('A sentinel-miller counts the sacks.');
    const calls = await readCalls(story.attemptId);
    const others = await readCalls(other.attemptId);
    await h.play.eraseStory(story.storyId);
    const left = await readCalls(story.attemptId);

    assert.equal(calls.length, 2);
    assert.deepEqual(others, calls);
    assert.deepEqual(
      left.map(({ inputs }) => inputs),
      calls.map(({ inputs }) => inputs),
    );
    for (const { inputs, profile } of calls) {
      assert.ok('instructions' in inputs);
      const { instructions } = inputs;
      assert.ok(typeof instructions === 'object' && instructions !== null);
      assert.ok('fixed' in instructions);
      assert.match(String(instructions.fixed), /^[0-9a-f]{64}$/);
      assert.deepEqual(instructions, {
        fixed: instructions.fixed,
        profile,
        turn: turnWordingDigest(),
      });
      assert.doesNotMatch(JSON.stringify(inputs), /sentinel/);
    }
  });

  it('SP-58 a call proven unsent is released, and the next try sends it exactly once', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({}));
    assert.deepEqual(
      await h.runAttempt(attemptId, storyteller, {
        at: 'unsent',
        call: 2,
      }),
      {
        state: 'interrupted',
      },
    );
    assert.deepEqual(storyteller.sends, [1, 0]);
    const unsent = await operation(h, attemptId);
    assert.equal(unsent.state, 'open');
    assert.equal(unsent.releases, 1, 'the unsent reservation is released once');
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'published',
      passage: 1,
    });
    assert.deepEqual(storyteller.sends, [1, 1]);
    assert.equal(
      admitted(await h.play.readPassage(owner, storyId, 1)).text,
      'The lamp gutters.',
    );
    const done = await operation(h, attemptId);
    assert.equal(done.releases, 1, 'no second release');
    // One authorization per physical try (SP-58): the try proven unsent was authorized and released.
    assert.equal(done.sendPermits, 3, 'one send permission per physical try');
  });

  it('SP-58 a call reaching its cutoff before it is sent is never sent, however late its replay', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({}));
    const died = await h.runAttempt(attemptId, storyteller, {
      at: 'before_send',
      call: 1,
    });
    assert.equal(died.state, 'interrupted');
    const recorded = await h.rows(
      `select c.state from model_call c
         join story_attempt a on a.operation_id = c.operation_id
        where a.id = $1`,
      [attemptId],
    );
    assert.deepEqual(recorded, [{ state: 'recorded' }]);
    const permitsBefore = (await operation(h, attemptId)).sendPermits;
    h.clock.advance(h.policy.opening.scripted.deadlineMs + 1);
    const end = await h.runAttempt(attemptId, storyteller);
    assert.deepEqual(end, { state: 'failed', reason: 'deadline' });
    assert.deepEqual(
      storyteller.sends,
      [0],
      'the deadline was fixed at the first reservation, not renewed by the replay',
    );
    assert.equal(
      (await operation(h, attemptId)).sendPermits,
      permitsBefore,
      'no new send permission is created',
    );
    const view = admitted(await h.play.readStory(owner, storyId));
    assert.equal(
      view.continuation?.state === 'failed' ? view.continuation.reason : null,
      'deadline',
    );
  });

  it('SP-332 two effect identities for one call do not hold the attempt: the reply is used', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller([
      CONFLICTING_EFFECT_IDS,
      ...submitting({}),
    ]);
    const end = await h.runAttempt(attemptId, storyteller);
    assert.equal(end.state, 'published');
    assert.equal(
      admitted(await h.play.readStory(owner, storyId)).passage?.number,
      1,
    );
  });

  it('SP-58 SP-172 SP-45 a call left open fails its attempt at once, settled at its reservation, and the step may be retried', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller([UNKNOWN_OUTCOME, ...submitting({})]);
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'failed',
      reason: 'model_failure',
    });
    const found = await operation(h, attemptId);
    assert.equal(found.state, 'failed');
    assert.equal(found.charged, '100000', 'the whole reservation counts');
    assert.deepEqual(storyteller.sends, [1], 'nothing is sent again');
    const view = admitted(await h.play.readStory(owner, storyId));
    assert.ok(view.continuation?.state === 'failed' && view.continuation.retry);
    const again = await h.play.retry(owner, {
      storyId,
      ...view.continuation.retry,
    });
    assert.notEqual(admitted(again).attemptId, attemptId);
  });
});
