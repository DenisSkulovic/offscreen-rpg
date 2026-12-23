// Specification: durable execution and recovery on the Temporal test server, SP-50, SP-110,
// SP-111 and SP-114 (VERIFICATION.md, Durable). The model transport serves an attempt with the
// script made by the latest `h.storyteller(...)` unless `execute` binds another one.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { provisionDurable } from '../../fixtures/durable-harness.js';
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

describe('a start that failed after commit', () => {
  let h: DurableHarness;
  before(async () => {
    h = await provisionDurable({ startFails: true });
  });
  after(async () => {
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
  before(async () => {
    h = await provisionDurable();
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-110 finishes an attempt after its worker was killed, without a second send', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await admit(h, owner);
    const storyteller = h.storyteller(submitting({ text: 'Survived.' }));
    await h.execute(attemptId, storyteller);
    await h.killWorker();
    await h.restartWorker();
    await h.runRecovery();

    const end = await h.awaitEnd(attemptId);
    assert.deepEqual(end, { state: 'published', passage: 1 });
    assert.ok(
      storyteller.sends.every((sends) => sends === 1),
      'a model call was sent twice',
    );
    assert.equal(
      granted(await h.play.readStory(owner, storyId)).passage?.text,
      'Survived.',
    );
    assert.equal((await h.operationOf(attemptId))?.state, 'delivered');
  });

  it('SP-111 changes nothing when the execution lookup fails, and acts once it answers', async () => {
    const owner = await h.participant();
    const { storyId, attemptId } = await admit(h, owner);
    const storyteller = h.storyteller(submitting({}));
    await h.runAttempt(attemptId, storyteller, {
      at: 'before_send',
      call: 2,
    });
    const before = granted(await h.play.readStory(owner, storyId));
    const operation = await h.operationOf(attemptId);

    h.failLookups(true);
    await h.runRecovery();
    assert.deepEqual(granted(await h.play.readStory(owner, storyId)), before);
    assert.deepEqual(await h.operationOf(attemptId), operation);

    h.failLookups(false);
    h.clock.advance(7 * 24 * 60 * 60 * 1000);
    await h.runRecovery();
    assert.equal(
      granted(await h.play.readStory(owner, storyId)).continuation?.state,
      'failed',
    );
  });

  it('SP-114 ends a recovery pass that exceeds its run timeout, so the next pass runs', async () => {
    const owner = await h.participant();
    const { attemptId } = await admit(h, owner);
    h.storyteller(submitting({ text: 'After the stall.' }));

    h.stallRecovery(true);
    const stalled = Date.now();
    await h.runRecovery();
    assert.ok(
      Date.now() - stalled < h.recoveryRunTimeoutMs * 3,
      'the stalled pass ran on',
    );

    h.stallRecovery(false);
    await h.runRecovery();
    assert.equal((await h.awaitEnd(attemptId)).state, 'published');
  });
});
