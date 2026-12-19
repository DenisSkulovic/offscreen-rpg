// Specification: retrying a step (SP-40 to SP-46).
// VERIFICATION.md, Integration. Each test makes its own participants and stories.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
  type ScriptedStep,
} from '../harness.js';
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

  it('SP-40 a failed opening step is retried the same way and publishes passage 1', async () => {
    const owner = await h.participant();
    const input = {
      clientKey: randomUUID(),
      mode: 'scripted' as const,
      maximum: h.policy.opening.scripted.cap,
      source: { kind: 'prompt' as const, prompt: 'A lamp on a cliff.' },
    };
    const started = admitted(await h.play.start(owner, input));
    const attemptId = lastAttempt(h);
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const offered = await retryOffered(h, owner, started.storyId);
    const retried = admitted(
      await h.play.retry(owner, {
        storyId: started.storyId,
        attemptId,
        maximum: offered.retry.maximum,
      }),
    );
    const end = await h.runAttempt(
      retried.attemptId,
      h.storyteller(submitting({})),
    );
    assert.deepEqual(end, { state: 'published', passage: 1 });
  });

  it('SP-40 a retry is admitted under the admission rules: a lower maximum and a revoked feature refuse it', async () => {
    const owner = await h.participant({
      allowance: ALLOWANCE,
      liveWriting: true,
      dailySteps: 5,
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
    await owner.setLiveWriting(false);
    assert.deepEqual(
      await h.play.retry(owner, {
        storyId,
        attemptId,
        maximum: offered.retry.maximum,
      }),
      { refused: 'live_writing_unavailable' },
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

  it('SP-41 repeating a retry returns the same new attempt with no new effect, also after it failed too', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await chosenStory(h, owner);
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const offered = await retryOffered(h, owner, storyId);
    const input = { storyId, attemptId, maximum: offered.retry.maximum };
    const first = admitted(await h.play.retry(owner, input));
    const attempts = h.started.length;

    const again = admitted(await h.play.retry(owner, input));
    assert.equal(again.attemptId, first.attemptId);
    assert.equal(again.replayed, true);
    assert.equal(h.started.length, attempts);

    await h.runAttempt(first.attemptId, h.storyteller([MODEL_FAILURE]));
    const afterFailure = admitted(await h.play.retry(owner, input));
    assert.equal(afterFailure.attemptId, first.attemptId);
    assert.equal(afterFailure.replayed, true);
    assert.equal(h.started.length, attempts);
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

  it('SP-40 a published or still running attempt is not_retryable', async () => {
    const owner = await h.participant();
    const running = await chosenStory(h, owner);
    // A running step shows no next step, so the maximum is the policy's own (SP-32).
    const maximum = h.policy.continuation.scripted.cap;
    assert.deepEqual(
      await h.play.retry(owner, {
        storyId: running.storyId,
        attemptId: running.attemptId,
        maximum,
      }),
      { refused: 'not_retryable' },
    );
    await h.runAttempt(running.attemptId, h.storyteller(submitting({})));
    assert.deepEqual(
      await h.play.retry(owner, {
        storyId: running.storyId,
        attemptId: running.attemptId,
        maximum,
      }),
      { refused: 'not_retryable' },
    );
  });

  it('SP-43 a retry continues in the workspace as the failed attempt left it', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await chosenStory(h, owner);
    const first: ScriptedStep[] = [
      tools(
        call('write_file', {
          path: 'draft.md',
          content: 'Half a draft, kept for the retry.',
        }),
      ),
      MODEL_FAILURE,
    ];
    await h.runAttempt(attemptId, h.storyteller(first));
    const offered = await retryOffered(h, owner, storyId);
    const retried = admitted(
      await h.play.retry(owner, {
        storyId,
        attemptId,
        maximum: offered.retry.maximum,
      }),
    );

    const second = h.storyteller([
      tools(call('list_files', {})),
      tools(
        call('submit', {
          passage: { file: 'draft.md' },
          options: [{ label: 'Wait' }, { label: 'Go' }],
          publish: [],
          remove: [],
          atHand: [],
        }),
      ),
    ]);
    const end = await h.runAttempt(retried.attemptId, second);
    assert.deepEqual(end, { state: 'published', passage: 2 });
    assert.equal(
      admitted(await h.play.readPassage(owner, storyId, 2)).text,
      'Half a draft, kept for the retry.',
    );
    const later = second.requests[1];
    assert.ok(later);
    assert.ok(later.messages.some((m) => m.content.includes('draft.md')));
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

  it('SP-45 a known failure closes the operation as failed at no charge and does not count against the daily steps', async () => {
    const owner = await h.participant({
      allowance: ALLOWANCE,
      liveWriting: true,
      // The published live opening uses one; the failed step must not use another.
      dailySteps: 2,
    });
    const { attemptId } = await chosenStory(h, owner, 'live');
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const operation = await h.operationOf(attemptId);
    assert.ok(operation);
    assert.equal(operation.state, 'failed');
    assert.equal(operation.charged, '0');
  });

  it('SP-45 a failed live step leaves room for the retry within the daily limit', async () => {
    const owner = await h.participant({
      allowance: ALLOWANCE,
      liveWriting: true,
      dailySteps: 2,
    });
    const { storyId, attemptId } = await chosenStory(h, owner, 'live');
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const offered = await retryOffered(h, owner, storyId);
    admitted(
      await h.play.retry(owner, {
        storyId,
        attemptId,
        maximum: offered.retry.maximum,
      }),
    );
  });

  it('SP-45 a published step closes its operation as delivered', async () => {
    const owner = await h.participant();
    const { attemptId } = await chosenStory(h, owner);
    assert.equal((await h.operationOf(attemptId))?.state, 'open');
    assert.equal(
      (await h.runAttempt(attemptId, h.storyteller(submitting({})))).state,
      'published',
    );
    assert.equal((await h.operationOf(attemptId))?.state, 'delivered');
  });

  it('SP-46 a model failure is reported in the story view with its retry', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await chosenStory(h, owner);
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const offered = await retryOffered(h, owner, storyId);
    assert.equal(offered.reason, 'model_failure');
    assert.equal(offered.retry.attemptId, attemptId);
    assert.match(offered.retry.maximum, /^[0-9]+$/);
  });

  it('SP-46 a Storyteller that never submits ends at the work limit, reported as work_limit', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await chosenStory(h, owner);
    const limit = h.policy.continuation.scripted.steps;
    const wandering = h.storyteller(
      Array.from({ length: limit + 2 }, () => tools(call('library_list', {}))),
    );
    assert.equal((await h.runAttempt(attemptId, wandering)).state, 'failed');
    assert.equal((await retryOffered(h, owner, storyId)).reason, 'work_limit');
  });

  it('SP-46 a Storyteller that only submits proposals that cannot publish ends reported as invalid_proposal', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await chosenStory(h, owner);
    const limit = h.policy.continuation.scripted.steps;
    const invalid = tools(
      call('submit', {
        passage: { text: 'Too few options.' },
        options: [{ label: 'Only one' }],
        publish: [],
        remove: [],
        atHand: [],
      }),
    );
    const stubborn = h.storyteller(
      Array.from({ length: limit + 2 }, () => invalid),
    );
    assert.equal((await h.runAttempt(attemptId, stubborn)).state, 'failed');
    assert.equal(
      (await retryOffered(h, owner, storyId)).reason,
      'invalid_proposal',
    );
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

  it('SP-46 an attempt that reaches its deadline is reported as deadline', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await chosenStory(h, owner);
    const late = h.storyteller([
      {
        kind: 'advance_clock',
        ms: h.policy.continuation.scripted.deadlineMs + 1,
      },
      ...submitting({}),
    ]);
    assert.equal((await h.runAttempt(attemptId, late)).state, 'failed');
    assert.equal((await retryOffered(h, owner, storyId)).reason, 'deadline');
  });
});
