// Specification: the recovery pass, SP-110, SP-112, SP-113 and SP-115, in process through
// `h.recover(...)` (VERIFICATION.md, Integration). The real workflows are proved in the durable suite.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import {
  provision,
  submitting,
  type Fault,
  type Harness,
  type Participant,
} from '../harness.js';
import { isRefusal, type Result, type StoryView } from '../target.js';
import { snapshot } from './stored-data.js';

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
  before(async () => {
    h = await provision();
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-110 SP-173 publishes a sealed attempt whose execution ended, without asking the Storyteller again', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await admittedStep(h, owner);
    const storyteller = h.storyteller(submitting({ text: 'Sealed text.' }));
    const end = await h.runAttempt(attemptId, storyteller, {
      at: 'after_seal',
    });
    assert.equal(end.state, 'interrupted');
    assert.equal((await viewOf(h, owner, storyId)).passage?.number, 1);
    const requests = storyteller.requests.length;

    await h.recover({ executionEnded: true });

    const published = granted(await h.play.readPassage(owner, storyId, 2));
    assert.equal(published.text, 'Sealed text.');
    assert.equal((await viewOf(h, owner, storyId)).continuation, null);
    assert.equal((await h.operationOf(attemptId))?.state, 'delivered');
    assert.equal(storyteller.requests.length, requests);
  });

  // What the delivered calls cost counts; a call never sent costs nothing (SP-45, USG-7).
  const unsealed: readonly { name: string; fault: Fault; charged: string }[] = [
    {
      name: 'after its calls settled',
      fault: { at: 'before_send', call: 2 },
      charged: '123',
    },
    {
      name: 'before its first call was sent',
      fault: { at: 'before_send', call: 1 },
      charged: '0',
    },
  ];
  for (const { name, fault, charged } of unsealed) {
    it(`SP-110 SP-112 fails an attempt whose execution ended without a seal ${name}, closing its operation as failed`, async () => {
      const owner = await h.participant();
      const { storyId, attemptId } = await admittedStep(h, owner);
      const storyteller = h.storyteller(submitting({}));
      assert.equal(
        (await h.runAttempt(attemptId, storyteller, fault)).state,
        'interrupted',
      );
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
        { state: 'failed', charged },
      );
      assert.deepEqual(storyteller.sends, sends, 'recovery sent a model call');
    });
  }

  it('SP-110 SP-112 SP-115 holds an attempt with an unknown call, changing nothing and sending nothing', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await admittedStep(h, owner);
    const storyteller = h.storyteller(submitting({}));
    assert.equal(
      (
        await h.runAttempt(attemptId, storyteller, {
          at: 'after_send',
          call: 1,
        })
      ).state,
      'interrupted',
    );
    const sends = [...storyteller.sends];

    await h.recover({ executionEnded: true });
    assert.deepEqual(
      await viewOf(h, owner, storyId).then((v) => v.continuation),
      { state: 'held' },
    );
    const operation = await h.operationOf(attemptId);
    assert.equal(operation?.state, 'open');
    const stored = await snapshot(h);

    // The finance facts are still unknown, so a second pass changes nothing.
    await h.recover({ executionEnded: true });
    assert.deepEqual(await snapshot(h), stored);
    assert.deepEqual(await h.operationOf(attemptId), operation);
    assert.deepEqual(storyteller.sends, sends, 'recovery sent a model call');
  });

  it('SP-111 SP-112 leaves an attempt alone while the engine says its execution runs or cannot say', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await admittedStep(h, owner);
    const storyteller = h.storyteller(submitting({}));
    await h.runAttempt(attemptId, storyteller, { at: 'before_send', call: 2 });
    const stored = await snapshot(h);

    await h.recover({ executionEnded: false });
    await h.recover({ executionEnded: 'unknown' });

    assert.deepEqual(await snapshot(h), stored);
    assert.equal(
      (await viewOf(h, owner, storyId)).continuation?.state,
      'writing',
    );
  });

  for (const outcome of ['settled', 'released'] as const) {
    it(`SP-110 SP-112 SP-115 resolves a held attempt once the finance evidence says the call was ${outcome}, without sending`, async () => {
      const owner = await h.participant();
      const { storyId, attemptId } = await admittedStep(h, owner);
      const storyteller = h.storyteller(submitting({}));
      await h.runAttempt(attemptId, storyteller, { at: 'after_send', call: 1 });
      await h.recover({ executionEnded: true });
      assert.deepEqual((await viewOf(h, owner, storyId)).continuation, {
        state: 'held',
      });
      const sends = [...storyteller.sends];

      await h.deliverEvidence(attemptId, 1, outcome);
      await h.recover({ executionEnded: true });

      const view = await viewOf(h, owner, storyId);
      assert.equal(view.continuation?.state, 'failed');
      assert.equal(view.passage?.number, 1);
      assert.deepEqual(
        {
          state: (await h.operationOf(attemptId))?.state,
          charged: (await h.operationOf(attemptId))?.charged,
        },
        { state: 'failed', charged: outcome === 'settled' ? '123' : '0' },
      );
      assert.deepEqual(storyteller.sends, sends, 'recovery sent a model call');
    });
  }
});

describe('an attempt that was never started', () => {
  let h: Harness;
  before(async () => {
    h = await provision({ startFails: true });
  });
  after(async () => {
    await h.cleanup();
  });

  async function unstarted(owner: Participant) {
    const started = granted(
      await h.play.start(owner, {
        clientKey: randomUUID(),
        mode: 'scripted',
        maximum: h.policy.opening.scripted.cap,
        prompt: 'A door that is never opened.',
      }),
    );
    return { storyId: started.storyId, attemptId: lastAttempt(h) };
  }

  it('SP-50 SP-110 answers the command although the start failed, and a pass starts the attempt', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await unstarted(owner);
    assert.deepEqual((await viewOf(h, owner, storyId)).continuation, {
      state: 'writing',
      activity: 'orienting',
    });
    const attempts = h.started.filter((id) => id === attemptId).length;

    await h.recover();

    assert.ok(
      h.started.filter((id) => id === attemptId).length > attempts,
      'recovery did not start it',
    );
    assert.equal((await h.operationOf(attemptId))?.state, 'open');
  });

  it('SP-113 fails an attempt never started by its deadline only when the engine reports no execution', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await unstarted(owner);
    h.clock.advance(7 * 24 * 60 * 60 * 1000);

    await h.recover({ executionEnded: false });
    await h.recover({ executionEnded: 'unknown' });
    assert.equal(
      (await viewOf(h, owner, storyId)).continuation?.state,
      'writing',
    );
    assert.equal((await h.operationOf(attemptId))?.state, 'open');

    await h.recover({ executionEnded: true });
    assert.equal(
      (await viewOf(h, owner, storyId)).continuation?.state,
      'failed',
    );
    assert.deepEqual(
      {
        state: (await h.operationOf(attemptId))?.state,
        charged: (await h.operationOf(attemptId))?.charged,
      },
      { state: 'failed', charged: '0' },
    );
  });
});
