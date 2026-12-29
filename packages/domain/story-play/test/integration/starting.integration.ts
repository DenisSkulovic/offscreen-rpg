// Specification: starting a story (SP-11 to SP-18, SP-30, SP-53 opening input): what start loads, locks and
// writes. What a start is refused with is decided in start-story-rules.test and attempt-admission.test.
// VERIFICATION.md, Integration. Each test makes its own participants and stories.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  provision,
  settingUp,
  submitting,
  type Harness,
  type Participant,
} from '../fixtures/harness.js';
import { startWithOpening } from '../fixtures/start-opening.js';
import { snapshot } from '../fixtures/stored-data.js';
import {
  isRefusal,
  type Mode,
  type Result,
  type StartInput,
  type StartState,
} from '../fixtures/target.js';

const ALLOWANCE = '50000000';

function admitted<T extends object>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused with ${result.refused}`);
  }
  return result;
}

function known(state: StartState): Exclude<StartState, { state: 'not_found' }> {
  if (state.state === 'not_found') {
    assert.fail('the start was not found');
  }
  return state;
}

function lastAttempt(h: Harness): string {
  const id = h.started.at(-1);
  if (id === undefined) {
    assert.fail('no attempt was started');
  }
  return id;
}

function promptStart(
  h: Harness,
  prompt: string,
  mode: Mode = 'scripted',
  clientKey = randomUUID(),
): StartInput {
  return {
    clientKey,
    mode,
    maximum: h.policy.setup[mode].cap,
    prompt,
  };
}

async function storyCount(h: Harness, user: Participant): Promise<number> {
  return (await h.storiesOf(user)).items.length;
}

/** Runs a command that must be refused and shows that no stored data changed (SP-30). */
async function keepsNothing<T>(h: Harness, run: () => Promise<T>): Promise<T> {
  const before = await snapshot(h);
  const result = await run();
  assert.deepEqual(await snapshot(h), before);
  return result;
}

function requestText(request: {
  system: string;
  messages: readonly { content: string }[];
}): string {
  return [request.system, ...request.messages.map((m) => m.content)].join('\n');
}

describe('starting a story', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await provision();
  });
  afterAll(async () => {
    await h.cleanup();
  });

  it('SP-17 the prompt reaches the first model input exactly, with NUL, non-BMP characters and surrounding whitespace', async () => {
    const owner = await h.participant();
    const prompt = '  A lamp \u0000 burns \u{1F600} on the pier.\n\n  ';
    admitted(await h.play.start(owner, promptStart(h, prompt)));
    const storyteller = h.storyteller(settingUp({ 'notes.md': 'Fog.' }));
    await h.runAttempt(lastAttempt(h), storyteller);
    const first = storyteller.requests[0];
    assert.ok(first);
    assert.ok(requestText(first).includes(prompt));
  });

  it('SP-12 a profile revision the actor may not select is refused and nothing is created', async () => {
    const owner = await h.participant();
    const other = await h.participant();
    const foreign = await h.profile(other);
    assert.deepEqual(
      await keepsNothing(h, () =>
        h.play.start(owner, {
          ...promptStart(h, 'A lamp on a cliff.'),
          prompt: 'A lamp on a cliff.',
          profile: { id: foreign.id, revision: foreign.revision },
        }),
      ),
      { refused: 'profile_unavailable' },
    );
  });

  it('SP-11 SP-52 SP-53 a storyteller prompt replaces the profile’s instructions in the setup, the opening and the continuation', async () => {
    const owner = await h.participant();
    const profile = await h.profile(owner);
    const storytellerPrompt = 'Speak like a pirate.\n  Always.';
    const started = admitted(
      await h.play.start(owner, {
        ...promptStart(h, 'A lamp on a cliff.'),
        profile: { id: profile.id, revision: profile.revision },
        storytellerPrompt,
      }),
    );
    const setup = h.storyteller(settingUp({ 'notes.md': 'Fog.' }));
    await h.runAttempt(lastAttempt(h), setup);
    admitted(
      await h.play.beginStory(owner, {
        storyId: started.storyId,
        setup: 1,
        revision: 1,
        maximum: h.policy.opening.scripted.cap,
      }),
    );
    const opening = h.storyteller(submitting({}));
    assert.equal(
      (await h.runAttempt(lastAttempt(h), opening)).state,
      'published',
    );
    admitted(
      await h.play.choose(owner, {
        storyId: started.storyId,
        passage: 1,
        option: 0,
        maximum: await h.maximumFor(owner, started.storyId),
      }),
    );
    const continuation = h.storyteller(submitting({}));
    assert.equal(
      (await h.runAttempt(lastAttempt(h), continuation)).state,
      'published',
    );
    for (const storyteller of [setup, opening, continuation]) {
      const first = storyteller.requests[0];
      assert.ok(first);
      assert.ok(first.system.includes(storytellerPrompt));
      assert.ok(!requestText(first).includes(profile.instructions));
    }
  });

  it('SP-16 SP-22 a prompt start with the default profile replays after the default changes', async () => {
    const owner = await h.participant();
    const input = promptStart(h, 'A road with no end.');
    const first = admitted(await h.play.start(owner, input));
    const before = await h.novelist();
    await h.reviseNovelist();
    assert.notEqual((await h.novelist()).revision, before.revision);
    const attempts = h.started.length;
    const again = admitted(await h.play.start(owner, input));
    assert.equal(again.storyId, first.storyId);
    assert.equal(again.stepId, first.stepId);
    assert.equal(again.replayed, true);
    assert.equal(h.started.length, attempts);
  });

  it('SP-16 SP-22 a live start replays unchanged after the allowance is used up and the step maximum rose', async () => {
    const owner = await h.participant({
      allowance: ALLOWANCE,
    });
    const input = promptStart(h, 'A road with no end.', 'live');
    const first = admitted(await h.play.start(owner, input));
    await owner.setAllowance('0');
    const attempts = h.started.length;
    const cap = h.policy.setup.live.cap;
    h.setCap('setup', 'live', (BigInt(cap) * 2n).toString());
    try {
      const again = admitted(await h.play.start(owner, input));
      assert.equal(again.storyId, first.storyId);
      assert.equal(again.stepId, first.stepId);
      assert.equal(again.replayed, true);
    } finally {
      h.setCap('setup', 'live', cap);
    }
    assert.equal(h.started.length, attempts);
  });

  it('SP-16 SP-358 the start of a story begun without a setup, sent again, gives its opening step', async () => {
    const owner = await h.participant();
    const input = promptStart(h, 'A road with no end.');
    const first = admitted(await startWithOpening(h, owner, input));
    const attempts = h.started.length;
    const again = admitted(await h.play.start(owner, input));
    assert.deepEqual(again, { ...first, replayed: true });
    assert.equal(h.started.length, attempts);
    assert.deepEqual(
      await h.rows('select id, kind from story_step where story_id = $1', [
        first.storyId,
      ]),
      [{ id: first.stepId, kind: 'opening' }],
    );
  });

  it('SP-16 the same key with another prompt or another mode is start_conflict and changes nothing', async () => {
    const owner = await h.participant();
    const key = randomUUID();
    const first = admitted(
      await h.play.start(
        owner,
        promptStart(h, 'A road with no end.', 'scripted', key),
      ),
    );
    const attempts = h.started.length;
    for (const other of [
      promptStart(h, 'A different road.', 'scripted', key),
      promptStart(h, 'A road with no end.', 'live', key),
    ]) {
      assert.deepEqual(await h.play.start(owner, other), {
        refused: 'start_conflict',
      });
    }
    assert.equal(h.started.length, attempts);
    assert.equal(await storyCount(h, owner), 1);
    const state = await h.play.readStart(owner, key);
    assert.equal(known(state).storyId, first.storyId);
  });

  it('SP-16 concurrent identical starts make one story and one step', async () => {
    const owner = await h.participant();
    const input = promptStart(h, 'A road with no end.');
    const before = h.started.length;
    const results = await Promise.all(
      Array.from({ length: 8 }, () => h.play.start(owner, input)),
    );
    const stories = new Set(results.map((r) => admitted(r).storyId));
    const steps = new Set(results.map((r) => admitted(r).stepId));
    assert.equal(stories.size, 1);
    assert.equal(steps.size, 1);
    assert.equal(results.filter((r) => !isRefusal(r) && !r.replayed).length, 1);
    assert.equal(h.started.length, before + 1);
    assert.equal(await storyCount(h, owner), 1);
  });

  it('SP-18 SP-30 a refused start keeps no story, prompt, receipt or operation, and its key reads as not found', async () => {
    const live = await h.participant({ allowance: '0' });
    const input = promptStart(h, 'A prompt that must not be kept.', 'live');
    assert.deepEqual(await keepsNothing(h, () => h.play.start(live, input)), {
      refused: 'allowance_used_up',
    });
    assert.equal(await storyCount(h, live), 0);
    assert.deepEqual(await h.play.readStart(live, input.clientKey), {
      state: 'not_found',
    });

    const tooLong = await h.participant();
    assert.deepEqual(
      await keepsNothing(h, () =>
        h.play.start(tooLong, promptStart(h, 'a'.repeat(24_001))),
      ),
      { refused: 'invalid_request' },
    );
    assert.equal(await storyCount(h, tooLong), 0);
  });
});
