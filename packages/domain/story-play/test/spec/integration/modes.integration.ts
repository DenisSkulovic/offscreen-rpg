// Specification: execution modes, SP-120 to SP-122 (VERIFICATION.md, Integration).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import {
  provision,
  submitting,
  type Harness,
  type Participant,
} from '../harness.js';
import { isRefusal, type Mode, type Result } from '../target.js';

function granted<T>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused: ${result.refused}`);
  }
  return result;
}

function startPrompt(h: Harness, owner: Participant, mode: Mode) {
  return h.play.start(owner, {
    clientKey: randomUUID(),
    mode,
    maximum: h.policy.opening[mode].cap,
    source: { kind: 'prompt', prompt: 'A map with one road.' },
  });
}

async function modeOf(
  h: Harness,
  owner: Participant,
  storyId: string,
): Promise<Mode> {
  return granted(await h.play.readStory(owner, storyId)).mode;
}

describe('both modes offered in development', () => {
  let h: Harness;
  before(async () => {
    h = await provision({
      deployment: 'development',
      modes: ['live', 'scripted'],
    });
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-120 keeps a scripted story scripted for every later step, each served by the scripted transport', async () => {
    const owner = await h.participant();
    const { storyId } = granted(await startPrompt(h, owner, 'scripted'));
    const storytellers = [];
    for (let passage = 0; passage < 3; passage += 1) {
      const attemptId = h.started.at(-1);
      assert.ok(attemptId !== undefined);
      const storyteller = h.storyteller(
        submitting({ text: `Passage ${String(passage + 1)}.` }),
      );
      storytellers.push(storyteller);
      assert.deepEqual(await h.runAttempt(attemptId, storyteller), {
        state: 'published',
        passage: passage + 1,
      });
      assert.equal(await modeOf(h, owner, storyId), 'scripted');
      if (passage < 2) {
        const maximum = await h.maximumFor(owner, storyId);
        granted(
          await h.play.choose(owner, {
            storyId,
            passage: passage + 1,
            option: 0,
            maximum,
          }),
        );
      }
    }
    for (const storyteller of storytellers) {
      assert.ok(storyteller.requests.length > 0);
    }
  });

  it('SP-120 keeps a live story live for its later steps', async () => {
    const owner = await h.participant({ liveWriting: true });
    const { storyId } = await h.startedStory(owner, 2, 'live');
    assert.equal(await modeOf(h, owner, storyId), 'live');
  });

  it('SP-121 runs the real mechanisms in scripted mode: authorization, Usage admission, execution and delivery', async () => {
    const owner = await h.participant();
    const stranger = await h.participant();
    const { storyId } = granted(await startPrompt(h, owner, 'scripted'));
    const attemptId = h.started.at(-1);
    assert.ok(attemptId !== undefined);

    const open = await h.operationOf(attemptId);
    assert.equal(open?.state, 'open');
    assert.equal(open.cap, h.policy.opening.scripted.cap);
    assert.deepEqual(await h.play.readStory(stranger, storyId), {
      refused: 'not_found',
    });

    await h.runAttempt(attemptId, h.storyteller(submitting({})));
    assert.equal((await h.operationOf(attemptId))?.state, 'delivered');
    assert.equal(
      granted(await h.play.readStory(owner, storyId)).passage?.number,
      1,
    );
  });

  it('SP-34 SP-35 SP-121 does not apply the live-only checks to a scripted story', async () => {
    const owner = await h.participant({ liveWriting: false });
    await owner.useUpDailySteps();
    const { storyId } = granted(await startPrompt(h, owner, 'scripted'));
    const view = granted(await h.play.readStory(owner, storyId));
    assert.equal(view.mode, 'scripted');
    assert.equal(view.passage, null);
    const attemptId = h.started.at(-1);
    assert.ok(attemptId !== undefined);
    await h.runAttempt(attemptId, h.storyteller(submitting({})));
    const after = granted(await h.play.readStory(owner, storyId));
    assert.equal(after.next?.blocked, undefined);
  });

  it('SP-121 applies the account limit to a scripted start', async () => {
    const poor = await h.participant({ allowance: '0' });
    assert.deepEqual(await startPrompt(h, poor, 'scripted'), {
      refused: 'allowance_used_up',
    });
    assert.deepEqual((await h.play.listStories(poor)).items, []);
  });
});

describe('a deployment that offers only live', () => {
  let h: Harness;
  before(async () => {
    h = await provision({ deployment: 'development', modes: ['live'] });
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-122 refuses a scripted start as mode_unavailable and never substitutes live', async () => {
    const owner = await h.participant({ liveWriting: true });
    assert.deepEqual(await startPrompt(h, owner, 'scripted'), {
      refused: 'mode_unavailable',
    });
    assert.deepEqual((await h.play.listStories(owner)).items, []);
    assert.equal(h.started.length, 0);

    const { storyId } = granted(await startPrompt(h, owner, 'live'));
    assert.equal(await modeOf(h, owner, storyId), 'live');
  });
});

describe('the release deployment', () => {
  let h: Harness;
  before(async () => {
    h = await provision({ deployment: 'release', modes: ['live', 'scripted'] });
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-122 refuses a scripted start as mode_unavailable even when the mode is configured', async () => {
    const owner = await h.participant({ liveWriting: true });
    assert.deepEqual(await startPrompt(h, owner, 'scripted'), {
      refused: 'mode_unavailable',
    });
    assert.deepEqual((await h.play.listStories(owner)).items, []);
    assert.equal(h.started.length, 0);
  });
});
