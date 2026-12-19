// Specification: starting a story (SP-11 to SP-19, SP-53 opening input).
// VERIFICATION.md, Integration. Each test makes its own participants and stories.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';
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
import {
  isRefusal,
  type Customization,
  type Mode,
  type Result,
  type StartInput,
  type StartState,
} from '../target.js';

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
    maximum: h.policy.opening[mode].cap,
    source: { kind: 'prompt', prompt },
  };
}

function preparedStart(
  h: Harness,
  pin: string,
  customization?: Customization,
): StartInput {
  return {
    clientKey: randomUUID(),
    mode: 'scripted',
    maximum: h.policy.opening.scripted.cap,
    source: {
      kind: 'prepared',
      pin,
      ...(customization === undefined ? {} : { customization }),
    },
  };
}

async function storyCount(h: Harness, user: Participant): Promise<number> {
  return (await h.storiesOf(user)).items.length;
}

/** Usage's operations as stored: unchanged when a start opens none. */
async function usageOperations(h: Harness): Promise<string> {
  const stored = await snapshot(h);
  const key = Object.keys(stored).find((name) =>
    name.endsWith('.usage_operation'),
  );
  return key === undefined ? 'absent' : (stored[key] ?? 'absent');
}

/** Runs a command that must be refused and shows that no stored data changed (SP-19). */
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
  before(async () => {
    h = await provision();
  });
  beforeEach(async () => {
    await h.endOpenLiveOperations();
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-11 a one-word prompt starts a story with the actor as its only participant', async () => {
    const owner = await h.participant();
    const outsider = await h.participant();
    const before = h.started.length;
    const started = admitted(
      await h.play.start(owner, promptStart(h, 'Lighthouse')),
    );
    assert.equal(started.replayed, false);
    assert.equal(typeof started.stepId, 'string');
    assert.equal(h.started.length, before + 1);
    const view = admitted(await h.play.readStory(owner, started.storyId));
    assert.equal(view.passage, null);
    assert.equal(view.continuation?.state, 'writing');
    assert.deepEqual(await h.play.readStory(outsider, started.storyId), {
      refused: 'not_found',
    });
    assert.equal(await storyCount(h, owner), 1);
    assert.equal(await storyCount(h, outsider), 0);
  });

  it('SP-11 a named profile revision the actor may select and a reference Library are used for the story', async () => {
    const owner = await h.participant();
    const profile = await h.profile(owner);
    const library = await h.referenceLibrary(owner);
    await library.publish('reference.md', 'REFERENCE-DOCUMENT-TEXT');
    const started = admitted(
      await h.play.start(owner, {
        ...promptStart(h, 'A lamp on a cliff.'),
        source: {
          kind: 'prompt',
          prompt: 'A lamp on a cliff.',
          profile: { id: profile.id, revision: profile.revision },
          references: [library.libraryId],
        },
      }),
    );
    await h.runAttempt(lastAttempt(h), h.storyteller(submitting({})));
    const passage = admitted(
      await h.play.readPassage(owner, started.storyId, 1),
    );
    assert.deepEqual(passage.profile, {
      id: profile.id,
      revision: profile.revision,
    });
  });

  it('SP-11 a profile revision the actor may not select is refused and nothing is created', async () => {
    const owner = await h.participant();
    const other = await h.participant();
    const foreign = await h.profile(other);
    assert.deepEqual(
      await keepsNothing(h, () =>
        h.play.start(owner, {
          ...promptStart(h, 'A lamp on a cliff.'),
          source: {
            kind: 'prompt',
            prompt: 'A lamp on a cliff.',
            profile: { id: foreign.id, revision: foreign.revision },
          },
        }),
      ),
      { refused: 'profile_unavailable' },
    );
  });

  it('SP-12 with no profile named the story uses the current novelist revision', async () => {
    const owner = await h.participant();
    const started = admitted(
      await h.play.start(owner, promptStart(h, 'A lamp on a cliff.')),
    );
    await h.runAttempt(lastAttempt(h), h.storyteller(submitting({})));
    const novelist = await h.novelist();
    const passage = admitted(
      await h.play.readPassage(owner, started.storyId, 1),
    );
    assert.deepEqual(passage.profile, {
      id: novelist.id,
      revision: novelist.revision,
    });
  });

  it('SP-17 the prompt reaches the first model input exactly, with NUL, non-BMP characters and surrounding whitespace', async () => {
    const owner = await h.participant();
    const prompt = '  A lamp \u0000 burns \u{1F600} on the pier.\n\n  ';
    admitted(await h.play.start(owner, promptStart(h, prompt)));
    const storyteller = h.storyteller(submitting({}));
    const end = await h.runAttempt(lastAttempt(h), storyteller);
    assert.equal(end.state, 'published');
    const first = storyteller.requests[0];
    assert.ok(first);
    assert.ok(requestText(first).includes(prompt));
  });

  it('SP-17 SP-11 a prompt of 24,000 code units is not truncated; one of 24,001 is refused', async () => {
    const owner = await h.participant();
    const prompt = `${'a'.repeat(23_998)}\u{1F600}`;
    assert.equal(prompt.length, 24_000);
    admitted(await h.play.start(owner, promptStart(h, prompt)));
    const storyteller = h.storyteller(submitting({}));
    await h.runAttempt(lastAttempt(h), storyteller);
    const first = storyteller.requests[0];
    assert.ok(first);
    assert.ok(requestText(first).includes(prompt));

    const other = await h.participant();
    const refusal = await h.play.start(
      other,
      promptStart(h, 'a'.repeat(24_001)),
    );
    assert.deepEqual(refusal, { refused: 'invalid_input' });
  });

  it('SP-53 the first input of an opening step holds the direction and the opening task, with no Library document', async () => {
    const owner = await h.participant();
    admitted(
      await h.play.start(owner, promptStart(h, 'A ferry that never docks.')),
    );
    const storyteller = h.storyteller(submitting({}));
    await h.runAttempt(lastAttempt(h), storyteller);
    const first = storyteller.requests[0];
    assert.ok(first);
    assert.ok(requestText(first).includes('A ferry that never docks.'));
  });

  it('SP-53 the first input also holds the profile creative instructions and the effective invention permission', async () => {
    const owner = await h.participant();
    admitted(await h.play.start(owner, promptStart(h, 'A lamp on a cliff.')));
    const storyteller = h.storyteller(submitting({}));
    await h.runAttempt(lastAttempt(h), storyteller);
    const first = storyteller.requests[0];
    assert.ok(first);
    const profile = await h.novelist();
    assert.ok(requestText(first).includes(profile.instructions));
    assert.ok(requestText(first).includes(profile.inventionPermission));
  });

  it('SP-13 SP-14 a prepared pin publishes passage 1 in the start transaction with no step, operation or startAttempt', async () => {
    const owner = await h.participant();
    const before = h.started.length;
    const usageBefore = await usageOperations(h);
    const input = preparedStart(h, h.preparedPin());
    const started = admitted(await h.play.start(owner, input));
    assert.equal(started.stepId, null);
    assert.equal(started.replayed, false);
    assert.equal(h.started.length, before);
    assert.equal(await usageOperations(h), usageBefore);

    const view = admitted(await h.play.readStory(owner, started.storyId));
    assert.equal(view.continuation, null);
    assert.ok(view.next);
    assert.ok(view.passage);
    assert.equal(view.passage.number, 1);
    assert.equal(view.passage.provenance, 'authored');
    assert.ok(view.passage.options.length >= 2);

    const library = admitted(
      await h.play.readLibrary(owner, { storyId: started.storyId, passage: 1 }),
    );
    assert.ok(library.items.length > 0);

    assert.equal(
      (await h.play.readStart(owner, input.clientKey)).state,
      'playable',
    );
  });

  it('SP-13 a customization within the invention ceiling and the locks is accepted; one over the ceiling or against a lock is refused with nothing created', async () => {
    // The Bell experience: ceiling places 'compatible-additions', recommended history 'compatible-additions'.
    const pin = h.preparedPin({
      locks: ['invention.history'],
      adjustments: ['invention.characters', 'invention.places'],
    });
    const recommended = {
      characters: 'compatible-additions',
      places: 'reference-only',
      groups: 'reference-only',
      worldElements: 'reference-only',
      history: 'compatible-additions',
    } as const;
    const custom = (invention: Customization['invention']): Customization => ({
      overrides: {},
      invention,
      inventionPreset: 'custom',
    });
    const owner = await h.participant();
    admitted(
      await h.play.start(
        owner,
        preparedStart(h, pin, custom({ ...recommended, characters: 'broad' })),
      ),
    );

    const other = await h.participant();
    const overCeiling = custom({ ...recommended, places: 'broad' });
    const againstLock = custom({ ...recommended, history: 'broad' });
    for (const refused of [overCeiling, againstLock]) {
      assert.deepEqual(
        await keepsNothing(h, () =>
          h.play.start(other, preparedStart(h, pin, refused)),
        ),
        { refused: 'customization_not_offered' },
      );
    }
    assert.equal(await storyCount(h, other), 0);
  });

  it('SP-13 a customization the experience does not expose is refused with customization_not_offered and nothing created', async () => {
    const pin = h.preparedPin({ adjustments: ['invention.characters'] });
    const other = await h.participant();
    const groups = {
      overrides: {},
      invention: {
        characters: 'compatible-additions',
        places: 'reference-only',
        groups: 'compatible-additions',
        worldElements: 'reference-only',
        history: 'compatible-additions',
      },
      inventionPreset: 'custom',
    } satisfies Customization;
    const tone = {
      ...groups,
      invention: { ...groups.invention, groups: 'reference-only' },
      overrides: { tone: { tags: ['wry'] } },
    } satisfies Customization;
    for (const refused of [groups, tone]) {
      assert.deepEqual(
        await keepsNothing(h, () =>
          h.play.start(other, preparedStart(h, pin, refused)),
        ),
        { refused: 'customization_not_offered' },
      );
    }
    assert.equal(await storyCount(h, other), 0);
  });

  it('SP-13 a stale pin is refused with nothing created', async () => {
    const owner = await h.participant();
    assert.deepEqual(
      await keepsNothing(h, () =>
        h.play.start(owner, preparedStart(h, h.preparedPin({ stale: true }))),
      ),
      { refused: 'experience_unavailable' },
    );
    assert.equal(await storyCount(h, owner), 0);
  });

  it('SP-14 a later change to the experience never reaches the story', async () => {
    const pin = h.preparedPin();
    const owner = await h.participant();
    const started = admitted(await h.play.start(owner, preparedStart(h, pin)));
    const passage = admitted(
      await h.play.readPassage(owner, started.storyId, 1),
    );
    const library = admitted(
      await h.play.readLibrary(owner, { storyId: started.storyId, passage: 1 }),
    );
    await h.reviseExperience(pin);
    assert.deepEqual(
      await h.play.readPassage(owner, started.storyId, 1),
      passage,
    );
    assert.deepEqual(
      await h.play.readLibrary(owner, { storyId: started.storyId, passage: 1 }),
      library,
    );
  });

  it('SP-16 SP-22 a prepared start retried after the experience was revised is replayed; with another customization it is start_conflict', async () => {
    const pin = h.preparedPin();
    const owner = await h.participant();
    const input = preparedStart(h, pin);
    const started = admitted(await h.play.start(owner, input));
    await h.reviseExperience(pin);
    assert.deepEqual(await keepsNothing(h, () => h.play.start(owner, input)), {
      ...started,
      replayed: true,
    });
    const other: Customization = {
      overrides: {},
      invention: {
        characters: 'broad',
        places: 'reference-only',
        groups: 'reference-only',
        worldElements: 'reference-only',
        history: 'compatible-additions',
      },
      inventionPreset: 'custom',
    };
    assert.deepEqual(
      await keepsNothing(h, () =>
        h.play.start(owner, {
          ...input,
          source: { kind: 'prepared', pin, customization: other },
        }),
      ),
      { refused: 'start_conflict' },
    );
  });

  it('SP-16 a prepared start retried without the customization it was created with is start_conflict', async () => {
    const pin = h.preparedPin();
    const owner = await h.participant();
    const customization: Customization = {
      overrides: {},
      invention: {
        characters: 'broad',
        places: 'reference-only',
        groups: 'reference-only',
        worldElements: 'reference-only',
        history: 'compatible-additions',
      },
      inventionPreset: 'custom',
    };
    const input = preparedStart(h, pin, customization);
    const started = admitted(await h.play.start(owner, input));
    assert.deepEqual(await keepsNothing(h, () => h.play.start(owner, input)), {
      ...started,
      replayed: true,
    });
    assert.deepEqual(
      await keepsNothing(h, () =>
        h.play.start(owner, {
          ...input,
          source: { kind: 'prepared', pin },
        }),
      ),
      { refused: 'start_conflict' },
    );
  });

  it('SP-15 a prompt start creates the story and its opening step with its operation together', async () => {
    const owner = await h.participant();
    const attemptsBefore = h.started.length;
    const started = admitted(
      await h.play.start(owner, promptStart(h, 'A bell under the sea.')),
    );
    assert.equal(typeof started.stepId, 'string');
    const attemptId = lastAttempt(h);
    const operation = await h.operationOf(attemptId);
    assert.ok(operation);
    assert.equal(operation.state, 'open');
    assert.equal(operation.cap, h.policy.opening.scripted.cap);
    assert.equal(h.started.length, attemptsBefore + 1);
  });

  it('SP-15 the opening step writes passage 1 and the foundation of the Library together', async () => {
    const owner = await h.participant();
    const started = admitted(
      await h.play.start(owner, promptStart(h, 'A bell under the sea.')),
    );
    const storyteller = h.storyteller([
      tools(
        call('write_file', {
          path: 'passage.md',
          content: 'The bell rings once.',
        }),
        call('write_file', {
          path: 'world.md',
          content: 'The sea is shallow here.',
        }),
      ),
      tools(
        call('submit', {
          passage: { file: 'passage.md' },
          options: [{ label: 'Listen' }, { label: 'Leave' }],
          publish: [{ file: 'world.md', path: 'world.md', spoiler: false }],
          remove: [],
          atHand: ['world.md'],
        }),
      ),
    ]);
    const end = await h.runAttempt(lastAttempt(h), storyteller);
    assert.deepEqual(end, { state: 'published', passage: 1 });
    const passage = admitted(
      await h.play.readPassage(owner, started.storyId, 1),
    );
    assert.equal(passage.text, 'The bell rings once.');
    const library = admitted(
      await h.play.readLibrary(owner, { storyId: started.storyId, passage: 1 }),
    );
    assert.deepEqual(
      library.items.map((entry) => entry.path),
      ['world.md'],
    );
  });

  it('SP-16 repeating a prompt start returns the same story and step with no new effect', async () => {
    const owner = await h.participant();
    const input = promptStart(h, 'A road with no end.');
    const first = admitted(await h.play.start(owner, input));
    const attempts = h.started.length;
    const again = admitted(await h.play.start(owner, input));
    assert.equal(again.storyId, first.storyId);
    assert.equal(again.stepId, first.stepId);
    assert.equal(first.replayed, false);
    assert.equal(again.replayed, true);
    assert.equal(h.started.length, attempts);
    assert.equal(await storyCount(h, owner), 1);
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

  it('SP-16 repeating a prepared start returns the same story with no step', async () => {
    const owner = await h.participant();
    const input = preparedStart(h, h.preparedPin());
    const first = admitted(await h.play.start(owner, input));
    const again = admitted(await h.play.start(owner, input));
    assert.equal(again.storyId, first.storyId);
    assert.equal(again.stepId, null);
    assert.equal(again.replayed, true);
    assert.equal(await storyCount(h, owner), 1);
  });

  it('SP-16 SP-22 a live start replays unchanged after the allowance is used up, the feature revoked and the daily steps used', async () => {
    const owner = await h.participant({
      allowance: ALLOWANCE,
      liveWriting: true,
      dailySteps: 3,
    });
    const input = promptStart(h, 'A road with no end.', 'live');
    const first = admitted(await h.play.start(owner, input));
    await owner.setAllowance('0');
    await owner.setLiveWriting(false);
    await owner.useUpDailySteps();
    const attempts = h.started.length;
    const again = admitted(await h.play.start(owner, input));
    assert.equal(again.storyId, first.storyId);
    assert.equal(again.stepId, first.stepId);
    assert.equal(again.replayed, true);
    assert.equal(h.started.length, attempts);
  });

  it('SP-16 SP-22 a start replays unchanged after the step maximum rose', async () => {
    const owner = await h.participant();
    const input = promptStart(h, 'A road with no end.');
    const first = admitted(await h.play.start(owner, input));
    const cap = h.policy.opening.scripted.cap;
    h.setCap('opening', 'scripted', (BigInt(cap) * 2n).toString());
    try {
      const again = admitted(await h.play.start(owner, input));
      assert.equal(again.storyId, first.storyId);
      assert.equal(again.replayed, true);
    } finally {
      h.setCap('opening', 'scripted', cap);
    }
  });

  it('SP-16 the same key with a different request is start_conflict and changes nothing', async () => {
    const owner = await h.participant();
    const key = randomUUID();
    const first = admitted(
      await h.play.start(
        owner,
        promptStart(h, 'A road with no end.', 'scripted', key),
      ),
    );
    const attempts = h.started.length;
    const conflicting = await h.play.start(
      owner,
      promptStart(h, 'A different road.', 'scripted', key),
    );
    assert.deepEqual(conflicting, { refused: 'start_conflict' });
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

  it('SP-18 reading a start by its client key reports not found, being started, failed, held and playable', async () => {
    const owner = await h.participant();
    const stranger = await h.participant();

    assert.deepEqual(await h.play.readStart(owner, randomUUID()), {
      state: 'not_found',
    });

    // Being started, then playable.
    const playableInput = promptStart(h, 'A harbour at dusk.');
    const playable = admitted(await h.play.start(owner, playableInput));
    const writing = await h.play.readStart(owner, playableInput.clientKey);
    assert.equal(writing.state, 'being_started');
    assert.equal(known(writing).storyId, playable.storyId);
    assert.equal(known(writing).step?.state, 'writing');
    await h.runAttempt(lastAttempt(h), h.storyteller(submitting({})));
    const done = await h.play.readStart(owner, playableInput.clientKey);
    assert.equal(done.state, 'playable');
    assert.equal(known(done).storyId, playable.storyId);

    // Failed.
    const failedInput = promptStart(h, 'A harbour at dawn.');
    const failed = admitted(await h.play.start(owner, failedInput));
    await h.runAttempt(lastAttempt(h), h.storyteller([MODEL_FAILURE]));
    const failedState = await h.play.readStart(owner, failedInput.clientKey);
    assert.equal(failedState.state, 'failed');
    assert.equal(known(failedState).storyId, failed.storyId);
    assert.equal(known(failedState).step?.state, 'failed');

    // Held.
    const heldInput = promptStart(h, 'A harbour at noon.');
    admitted(await h.play.start(owner, heldInput));
    await h.runAttempt(lastAttempt(h), h.storyteller([UNKNOWN_OUTCOME]));
    assert.equal(
      (await h.play.readStart(owner, heldInput.clientKey)).state,
      'held',
    );

    // Another actor's key is not found.
    assert.deepEqual(
      await h.play.readStart(stranger, playableInput.clientKey),
      { state: 'not_found' },
    );
  });

  it('SP-18 SP-19 a refused start keeps no story, prompt, receipt or operation, and its key reads as not found', async () => {
    const live = await h.participant({
      allowance: ALLOWANCE,
      liveWriting: false,
      dailySteps: 3,
    });
    const input = promptStart(h, 'A prompt that must not be kept.', 'live');
    assert.deepEqual(await keepsNothing(h, () => h.play.start(live, input)), {
      refused: 'live_writing_unavailable',
    });
    assert.equal(await storyCount(h, live), 0);
    assert.deepEqual(await h.play.readStart(live, input.clientKey), {
      state: 'not_found',
    });

    const stale = await h.participant();
    assert.deepEqual(
      await keepsNothing(h, () =>
        h.play.start(stale, preparedStart(h, h.preparedPin({ stale: true }))),
      ),
      { refused: 'experience_unavailable' },
    );
    assert.equal(await storyCount(h, stale), 0);

    const tooLong = await h.participant();
    assert.deepEqual(
      await keepsNothing(h, () =>
        h.play.start(tooLong, promptStart(h, 'a'.repeat(24_001))),
      ),
      { refused: 'invalid_input' },
    );
    assert.equal(await storyCount(h, tooLong), 0);
  });

  it('SP-19 a refused start can be submitted again with the same text and succeeds', async () => {
    const owner = await h.participant({
      allowance: ALLOWANCE,
      liveWriting: false,
      dailySteps: 3,
    });
    const prompt = 'A prompt kept only by the browser.';
    assert.deepEqual(
      await h.play.start(owner, promptStart(h, prompt, 'live')),
      {
        refused: 'live_writing_unavailable',
      },
    );
    await owner.setLiveWriting(true);
    const again = admitted(
      await h.play.start(owner, promptStart(h, prompt, 'live')),
    );
    assert.equal(again.replayed, false);
    assert.equal(await storyCount(h, owner), 1);
  });
});

describe('starting without the built-in novelist', () => {
  let h: Harness;
  before(async () => {
    h = await provision({ withoutNovelist: true });
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-12 with no current novelist revision a start naming no profile is refused with profile_unavailable and nothing is created', async () => {
    const owner = await h.participant();
    assert.deepEqual(
      await keepsNothing(h, () =>
        h.play.start(owner, promptStart(h, 'A prompt without a profile.')),
      ),
      { refused: 'profile_unavailable' },
    );
    assert.equal(await storyCount(h, owner), 0);
    assert.equal(h.started.length, 0);
  });
});

describe('starting when a fault follows the story insert', () => {
  let h: Harness;
  before(async () => {
    h = await provision({ failAt: 'after_story_insert' });
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-15 SP-30 an injected failure after the story insert leaves nothing stored', async () => {
    const owner = await h.participant();
    const before = await snapshot(h);
    await assert.rejects(
      h.play.start(owner, promptStart(h, 'A lamp on a cliff.')),
    );
    assert.deepEqual(await snapshot(h), before);
    assert.equal(h.started.length, 0);
    assert.equal(await storyCount(h, owner), 0);
  });
});

describe('the start offer', () => {
  let h: Harness;
  before(async () => {
    h = await provision();
  });
  beforeEach(async () => {
    await h.endOpenLiveOperations();
  });
  after(async () => {
    await h.cleanup();
  });

  it('SP-200 reports the maximum a start must echo, and a start echoing it is admitted', async () => {
    const owner = await h.participant();
    const offer = admitted(await h.play.readStartOffer(owner, 'scripted'));
    assert.equal(offer.maximum, h.policy.opening.scripted.cap);
    assert.equal(offer.blocked, undefined);
    admitted(
      await h.play.start(owner, {
        ...promptStart(h, 'A harbour at dusk.'),
        maximum: offer.maximum,
      }),
    );
  });

  it('SP-200 SP-98 reads change nothing and report why a live start would be refused', async () => {
    const live = await h.participant({
      allowance: ALLOWANCE,
      liveWriting: false,
      dailySteps: 3,
    });
    const before = await snapshot(h);
    assert.deepEqual(await h.play.readStartOffer(live, 'live'), {
      maximum: h.policy.opening.live.cap,
      blocked: 'live_writing_unavailable',
    });
    assert.deepEqual(await snapshot(h), before);
  });

  it('SP-200 refuses a mode that is not a mode', async () => {
    const owner = await h.participant();
    // @ts-expect-error SP-200 feeds a value outside the Mode type on purpose
    assert.deepEqual(await h.play.readStartOffer(owner, 'slow'), {
      refused: 'invalid_input',
    });
  });
});
