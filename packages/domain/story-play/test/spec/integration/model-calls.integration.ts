// Specification: the guarded model call (SP-58, SP-59, SP-65 to SP-69, SP-172, SP-173).
// VERIFICATION.md, Integration; the dispatch rules are financial-integrity.md#required-behavior
// and the ratified generation-step design. Each test makes its own participants and stories.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import {
  call,
  CONFLICTING_EFFECT_IDS,
  DIFFERENT_COMMITTED_RESULT,
  LOST_RESPONSE,
  provision,
  submitting,
  tools,
  UNKNOWN_OUTCOME,
  type Harness,
  type Participant,
} from '../harness.js';
import { isRefusal, type InspectionStep, type Result } from '../target.js';

const PROMPT = 'A lighthouse keeper finds a door in the cliff.';

function admitted<T extends object>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused with ${result.refused}`);
  }
  return result;
}

/** Starts an inspected scripted prompt story; the attempt is started but not yet run. */
async function begin(h: Harness, owner: Participant) {
  const count = h.started.length;
  const started = admitted(
    await h.play.start(owner, {
      clientKey: randomUUID(),
      mode: 'scripted',
      maximum: h.policy.opening.scripted.cap,
      source: { kind: 'prompt', prompt: PROMPT },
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

async function stepsOf(
  h: Harness,
  developer: Participant,
  storyId: string,
): Promise<readonly InspectionStep[]> {
  const inspection = h.inspection(developer);
  if (inspection === null) {
    assert.fail('the development deployment offers inspection');
  }
  const steps = await inspection.listSteps(developer, storyId);
  if (isRefusal(steps)) {
    assert.fail(`inspection refused with ${steps.refused}`);
  }
  return steps;
}

async function firstStep(
  h: Harness,
  developer: Participant,
  storyId: string,
): Promise<InspectionStep> {
  const [step] = await stepsOf(h, developer, storyId);
  if (step === undefined) {
    assert.fail('the story has no step');
  }
  return step;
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
  before(async () => {
    h = await provision({ deployment: 'development' });
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-58 SP-173 each model call is sent once and settled with the supplier evidence, within the operation cap', async () => {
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
    assert.equal(found.cap, h.policy.opening.scripted.cap);
    assert.ok(
      BigInt(found.charged) > 0n && BigInt(found.charged) <= BigInt(found.cap),
    );
  });

  it('SP-58 SP-59 a call is a model_call row of the attempt operation, and Story Play keeps no call table of its own', async () => {
    const owner = await h.participant();
    const { attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({}));
    await h.runAttempt(attemptId, storyteller);
    const calls = await h.rows<{ state: string; ordinal: number }>(
      `select c.state, c.ordinal from model_call c
         join story_attempt a on a.operation_id = c.operation_id
        where a.id = $1 order by c.ordinal`,
      [attemptId],
    );
    assert.equal(calls.length, storyteller.requests.length);
    assert.ok(calls.every((c) => c.state === 'accepted'));
    const [foreign] = await h.rows<{ n: string }>(
      `select count(*)::text as n from model_call c
         join story_attempt a on a.operation_id = c.operation_id
        where a.id = $1 and c.scope_id <> a.story_id`,
      [attemptId],
    );
    assert.equal(
      foreign?.n,
      '0',
      'SP-205: a call is in its attempt story scope',
    );
    const [legacy] = await h.rows<{ name: string | null }>(
      `select to_regclass('story_model_call')::text as name`,
    );
    assert.equal(legacy?.name, null);
  });

  it('SP-58 SP-67 a call proven unsent is released, and the next try sends it exactly once', async () => {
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

  it('SP-59 the exact input of a call is durably recorded before it is sent', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({}));
    await h.runAttempt(attemptId, storyteller, { at: 'before_send', call: 1 });
    assert.deepEqual(storyteller.sends, [0]);
    const step = await firstStep(h, owner, storyId);
    const recorded = step.attempts[0]?.calls[0];
    assert.ok(recorded, 'the call is recorded though nothing was sent');
    assert.ok(recorded.input.includes(PROMPT));
    assert.equal(recorded.output, null);
  });

  it('SP-59 a call whose input cannot be recorded is not sent', async () => {
    const owner = await h.participant();
    const { attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({}));
    await h.runAttempt(attemptId, storyteller, {
      at: 'record_input_fails',
      call: 1,
    });
    assert.ok(storyteller.sends.every((sends) => sends === 0));
    assert.notEqual((await operation(h, attemptId)).state, 'delivered');
  });

  it('SP-65 a call reaching its cutoff before it is sent is never sent, however late its replay', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(submitting({}));
    await h.runAttempt(attemptId, storyteller, { at: 'before_send', call: 1 });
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

  it('SP-66 a result whose committed digest differs from the call is not accepted, and recovery never replaces it', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller([
      DIFFERENT_COMMITTED_RESULT,
      ...submitting({}),
    ]);
    const end = await h.runAttempt(attemptId, storyteller);
    assert.notEqual(end.state, 'published');
    await h.recover({ executionEnded: true });
    assert.deepEqual(storyteller.sends, [1], 'nothing is sent again');
    assert.equal(storyteller.requests.length, 1, 'the turn does not continue');
    assert.equal(
      admitted(await h.play.readStory(owner, storyId)).passage,
      null,
    );
  });

  it('SP-66 SP-172 SP-173 a response lost after the send is never sent again, and recovery resolves it from the record', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller([LOST_RESPONSE, ...submitting({})]);
    const end = await h.runAttempt(attemptId, storyteller);
    assert.notEqual(end.state, 'published');
    assert.equal(storyteller.sends[0], 1);
    await h.recover({ executionEnded: true });
    assert.equal(storyteller.sends[0], 1, 'recovery sends nothing');
    assert.equal(
      storyteller.requests.length,
      1,
      'recovery regenerates nothing',
    );
    const view = admitted(await h.play.readStory(owner, storyId));
    assert.equal(view.passage, null);
  });

  it('SP-68 SP-172 two effect identities for one call hold the attempt, and recovery does not clear the conflict', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller([
      CONFLICTING_EFFECT_IDS,
      ...submitting({}),
    ]);
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'held',
    });
    assert.equal((await operation(h, attemptId)).state, 'open');
    await h.recover({ executionEnded: true });
    const view = admitted(await h.play.readStory(owner, storyId));
    assert.deepEqual(view.continuation, { state: 'held' });
    assert.equal((await operation(h, attemptId)).state, 'open');
    assert.deepEqual(storyteller.sends, [1]);
    assert.deepEqual(
      await h.play.retry(owner, {
        storyId,
        attemptId,
        maximum: h.policy.opening.scripted.cap,
      }),
      { refused: 'outcome_uncertain' },
    );
  });

  it('SP-172 an unknown model outcome is neither failure, zero nor success: it holds the attempt until evidence resolves it', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller([UNKNOWN_OUTCOME, ...submitting({})]);
    assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
      state: 'held',
    });
    const found = await operation(h, attemptId);
    assert.equal(found.state, 'open');
    assert.equal(found.charged, '0', 'nothing is charged blindly');
    const view = admitted(await h.play.readStory(owner, storyId));
    assert.deepEqual(view.continuation, { state: 'held' });
    assert.deepEqual(
      await h.play.retry(owner, {
        storyId,
        attemptId,
        maximum: h.policy.opening.scripted.cap,
      }),
      { refused: 'outcome_uncertain' },
    );
    await h.recover({ executionEnded: true });
    assert.deepEqual(storyteller.sends, [1], 'recovery never sends again');
  });

  it('SP-57 SP-69 a result delivered after the cancellation is not used: its tools are not invoked and its expense is settled', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller([
      tools(
        call('write_file', { path: 'passage.md', content: 'Never written.' }),
      ),
      ...submitting({}),
    ]);
    const end = await h.runAttempt(attemptId, storyteller, {
      at: 'cancel',
      afterCall: 1,
    });
    assert.deepEqual(end, { state: 'failed', reason: 'cancelled' });
    await h.recover({ executionEnded: true });
    assert.equal(storyteller.requests.length, 1, 'the turn does not continue');
    assert.deepEqual(storyteller.sends, [1]);
    const step = await firstStep(h, owner, storyId);
    assert.deepEqual(step.attempts[0]?.toolCalls, [
      { name: 'write_file', state: 'not_invoked' },
    ]);
    assert.deepEqual(step.workspace, []);
    const found = await operation(h, attemptId);
    assert.equal(found.state, 'failed');
    assert.equal(
      found.charged,
      '0',
      'a failed operation costs the participant nothing',
    );
    assert.ok(
      step.attempts.reduce((sum, a) => sum + BigInt(a.expense), 0n) > 0n,
      'the delivered call is settled as expense, not treated as zero',
    );
  });

  it('SP-173 a sealed proposal is never regenerated, and a paid result is not paid for again', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await begin(h, owner);
    const storyteller = h.storyteller(
      submitting({ text: 'Sealed once.', title: 'The door' }),
    );
    assert.equal(
      (await h.runAttempt(attemptId, storyteller, { at: 'after_seal' })).state,
      'interrupted',
    );
    await h.recover({ executionEnded: true });
    const passage = admitted(await h.play.readPassage(owner, storyId, 1));
    assert.equal(passage.text, 'Sealed once.');
    assert.equal(passage.title, 'The door');
    assert.equal(storyteller.requests.length, 2);
    assert.deepEqual(storyteller.sends, [1, 1]);
  });
});
