// Specification: progress notices, SP-100, SP-101 and SP-180 (VERIFICATION.md, Integration).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  provision,
  submitting,
  type Harness,
  type Participant,
} from '../fixtures/harness.js';
import { isRefusal, type Result } from '../fixtures/target.js';

function granted<T>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused: ${result.refused}`);
  }
  return result;
}

async function nextWithin<T>(
  iterator: AsyncIterator<T>,
  ms = 5000,
): Promise<IteratorResult<T>> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`no notice within ${String(ms)} ms`));
    }, ms);
  });
  try {
    return await Promise.race([iterator.next(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Chooses option 0 of the story's passage 1, which commits a change the story view shows. */
async function chooseFirst(h: Harness, actor: Participant, storyId: string) {
  const maximum = await h.maximumFor(actor, storyId);
  return granted(
    await h.play.choose(actor, { storyId, passage: 1, option: 0, maximum }),
  );
}

describe('progress subscriptions', () => {
  let h: Harness;
  before(async () => {
    h = await provision();
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-100 delivers a notice that names the story and nothing else, after a committed change', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const controller = new AbortController();
    const iterator = granted(
      await h.play.subscribe(owner, storyId, controller.signal),
    )[Symbol.asyncIterator]();

    await chooseFirst(h, owner, storyId);
    const notice = await nextWithin(iterator);
    if (notice.done) {
      assert.fail('the subscription closed instead of delivering a notice');
    }
    assert.deepEqual(notice.value, { storyId });
    // The browser then reads the story.
    const view = granted(await h.play.readStory(owner, storyId));
    assert.equal(view.continuation?.state, 'writing');

    controller.abort();
    assert.equal((await nextWithin(iterator)).done, true);
  });

  it('SP-100 SP-180 attempts a notice after the commit that publishes a passage', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const { stepId } = await chooseFirst(h, owner, storyId);
    assert.ok(stepId.length > 0);
    const afterChoice = h.notices.filter((id) => id === storyId).length;
    assert.ok(afterChoice >= 1, 'no notice after the choice');

    const attemptId = h.started.at(-1);
    assert.ok(attemptId !== undefined);
    await h.runAttempt(attemptId, h.storyteller(submitting({})));
    assert.ok(
      h.notices.filter((id) => id === storyId).length > afterChoice,
      'no notice after publication',
    );
  });

  it('SP-101 refuses a subscription by an actor who cannot read the story, as not found', async () => {
    const owner = await h.participant();
    const stranger = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const controller = new AbortController();
    assert.deepEqual(
      await h.play.subscribe(stranger, storyId, controller.signal),
      { refused: 'not_found' },
    );
    controller.abort();
  });

  it('SP-101 closes the subscription of a member who loses read capability', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const member = await h.addMember(storyId, owner, ['read']);
    const controller = new AbortController();
    const iterator = granted(
      await h.play.subscribe(member, storyId, controller.signal),
    )[Symbol.asyncIterator]();

    await h.removeMember(storyId, owner, member);
    await chooseFirst(h, owner, storyId);

    // Any notice already queued names only the story; the stream then ends.
    let ended = false;
    for (let reads = 0; reads < 5 && !ended; reads += 1) {
      const result = await nextWithin(iterator);
      if (result.done) {
        ended = true;
      } else {
        assert.deepEqual(result.value, { storyId });
      }
    }
    assert.equal(
      ended,
      true,
      'the subscription of a removed member stays open',
    );
    controller.abort();
  });
});

describe('a failing notice sink', () => {
  let h: Harness;
  before(async () => {
    h = await provision({ notifyFails: true });
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-180 does not fail the command or the attempt, and the next read shows the change', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 1);
    const chosen = await chooseFirst(h, owner, storyId);
    assert.ok(chosen.stepId.length > 0);

    const attemptId = h.started.at(-1);
    assert.ok(attemptId !== undefined);
    const end = await h.runAttempt(
      attemptId,
      h.storyteller(submitting({ text: 'Two.' })),
    );
    assert.deepEqual(end, { state: 'published', passage: 2 });
    const view = granted(await h.play.readStory(owner, storyId));
    assert.equal(view.passage?.number, 2);
    assert.equal(view.passage.text, 'Two.');
  });
});
