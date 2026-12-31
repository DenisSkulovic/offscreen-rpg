import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { createLibraryServices } from '@offscreen/library';
import {
  call,
  MODEL_FAILURE,
  provision,
  settingUp,
  submitting,
  tools,
  type Harness,
  type Participant,
} from '../fixtures/harness.js';
import { partsOf } from '../fixtures/parts.js';
import {
  createAttemptServices,
  createSharedServices,
} from '../../src/story-play.module.js';
import { isRefusal } from '../fixtures/target.js';
import { granted } from '../fixtures/admit.js';
import { holdStory } from '../fixtures/story-lock.js';

let h: Harness;
beforeAll(async () => {
  h = await provision();
});
afterAll(async () => {
  await h.cleanup();
});

async function startStory(): Promise<string> {
  const { storyId } = await h.startedStory(await h.participant(), 1);
  return storyId;
}

function openingAttempt(): string {
  const id = h.started.at(-1);
  assert.ok(id !== undefined);
  return id;
}

/** The story as a start of the two stages will leave it: its one step is setup 1. */
async function turnIntoSetup(storyId: string, number = 1): Promise<void> {
  await h.exec(
    `update story_step set kind = 'setup', setup_number = $2 where story_id = $1`,
    [storyId, number],
  );
}

/** A new configuration revision with this Story Prompt, as a save would append it. */
async function changePrompt(storyId: string, prompt: string): Promise<void> {
  await h.exec(
    `insert into story_configuration
       (story_id, revision, profile_id, profile_revision_id, direction, storyteller_prompt)
     select story_id, 2, profile_id, profile_revision_id, $2, storyteller_prompt
     from story_configuration where story_id = $1 and revision = 1`,
    [storyId, JSON.stringify(prompt)],
  );
  await h.exec(
    'update story set current_configuration_revision = 2 where id = $1',
    [storyId],
  );
}

/** A step of the story as the database takes it, with what its first step was written with. */
async function insertStep(
  storyId: string,
  step: {
    readonly kind: string;
    readonly base: number;
    readonly number: number | null;
  },
): Promise<void> {
  await h.exec(
    `insert into story_step (id, story_id, base, kind, setup_number, configuration_revision, capture)
     select $1, story_id, $2, $3, $4, configuration_revision, capture
     from story_step where story_id = $5 order by created_at limit 1`,
    [randomUUID(), step.base, step.kind, step.number, storyId],
  );
}

const setupStep = (storyId: string, number: number) =>
  insertStep(storyId, { kind: 'setup', base: 0, number });

async function insertSetup(
  storyId: string,
  number: number,
  atHand = '[]',
): Promise<void> {
  await h.exec(
    `insert into story_setup (story_id, "number", library_edition, at_hand)
     values ($1, $2, 1, $3)`,
    [storyId, number, atHand],
  );
}

describe('the setup', () => {
  it('SP-376 the database takes any number of setup steps beside the one opening', async () => {
    const storyId = await startStory();

    await setupStep(storyId, 1);
    await setupStep(storyId, 2);
    await insertSetup(storyId, 1);
    await insertSetup(storyId, 2);
  });

  it('SP-376 the database refuses a second opening, a repeated setup number and a setup of another story', async () => {
    const [storyId, other] = [await startStory(), await startStory()];
    await setupStep(storyId, 1);
    await setupStep(other, 2);

    await assert.rejects(
      insertStep(storyId, { kind: 'opening', base: 0, number: null }),
      /story_step_story_id_base_key/,
    );
    await assert.rejects(
      setupStep(storyId, 1),
      /story_step_story_id_setup_number_key/,
    );
    await assert.rejects(insertSetup(storyId, 2), /story_setup_step_fkey/);
    await insertSetup(storyId, 1);
    await assert.rejects(insertSetup(storyId, 1), /story_setup_pkey/);
  });

  it('SP-376 the database refuses a passage on a setup step', async () => {
    const storyId = await startStory();
    await setupStep(storyId, 1);

    await assert.rejects(
      h.exec(
        `update story_step set published_passage = 1
        where story_id = $1 and kind = 'setup'`,
        [storyId],
      ),
      /story_step_setup_passage_check/,
    );
  });
  it('SP-376 the database numbers setup steps alone, from 1, before every passage', async () => {
    const storyId = await startStory();
    for (const [step, constraint] of [
      [{ kind: 'setup', base: 0, number: null }, /setup_number_check/],
      [{ kind: 'setup', base: 0, number: 0 }, /setup_number_check/],
      [{ kind: 'setup', base: 1, number: 1 }, /kind_base_check/],
      [{ kind: 'continuation', base: 1, number: 1 }, /setup_number_check/],
      [{ kind: 'continuation', base: 0, number: null }, /kind_base_check/],
      [{ kind: 'opening', base: 2, number: null }, /kind_base_check/],
    ] as const) {
      await assert.rejects(insertStep(storyId, step), constraint);
    }
  });

  it('SP-377 an erasure empties the documents at hand of every setup, and nothing else changes them', async () => {
    const storyId = await startStory();
    for (const number of [1, 2]) {
      await setupStep(storyId, number);
      await insertSetup(storyId, number, '["people/ferryman.md"]');
    }
    const refusal = /only as an erasure/;
    const emptying =
      "update story_setup set at_hand = '[]' where story_id = $1";
    const change =
      'update story_setup set at_hand = \'["again.md"]\' where story_id = $1';
    await assert.rejects(h.exec(emptying, [storyId]), refusal);
    await assert.rejects(h.exec(change, [storyId]), refusal);

    await h.play.eraseStory(storyId);

    assert.deepEqual(
      await h.rows(
        'select at_hand from story_setup where story_id = $1 order by "number"',
        [storyId],
      ),
      [{ at_hand: [] }, { at_hand: [] }],
    );
    await assert.rejects(h.exec(change, [storyId]), refusal);
  });

  it('SP-358 SP-15 SP-18 a start admits the first setup step and no opening step, and waits after it', async () => {
    const owner = await h.participant();
    const input = {
      clientKey: randomUUID(),
      mode: 'scripted' as const,
      prompt: 'A lighthouse keeper finds a door.',
    };
    const started = await h.play.start(owner, input);
    assert.ok(!isRefusal(started));
    const { storyId } = started;
    const steps = () =>
      h.rows(
        'select kind, setup_number from story_step where story_id = $1 order by setup_number',
        [storyId],
      );
    assert.deepEqual(await steps(), [{ kind: 'setup', setup_number: 1 }]);
    assert.equal(
      (await h.play.readStart(owner, input.clientKey)).state,
      'being_set_up',
    );
    const lastOperation = async () =>
      await h.operationOf(h.started.at(-1) ?? '');
    assert.equal((await lastOperation())?.cap, h.policy.setup.scripted.cap);

    await h.runAttempt(
      openingAttempt(),
      h.storyteller(settingUp({ 'notes.md': 'The tide table.' })),
    );
    await h.recover({ executionEnded: true });

    assert.equal(
      (await h.play.readStart(owner, input.clientKey)).state,
      'set_up',
    );
    assert.deepEqual(await steps(), [{ kind: 'setup', setup_number: 1 }]);
    const begun = await h.play.beginStory(owner, {
      storyId,
      setup: 1,
      revision: 1,
    });
    assert.ok(!isRefusal(begun));
    assert.equal((await lastOperation())?.cap, h.policy.opening.scripted.cap);
    assert.deepEqual(await h.play.start(owner, input), {
      storyId,
      stepId: started.stepId,
      replayed: true,
    });
  });
  it('SP-363 a published setup finishes its step in every read, in a repeated publication and in recovery', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 0);
    const attemptId = openingAttempt();
    await h.runAttempt(attemptId, h.storyteller(submitting({})), {
      at: 'after_seal',
    });
    await turnIntoSetup(storyId);
    await insertSetup(storyId, 1);

    const view = await h.play.readStory(owner, storyId);
    assert.ok(!isRefusal(view));
    assert.equal(view.continuation, null);

    await h.recover({ executionEnded: true });

    assert.deepEqual(
      await h.rows('select 1 from story_passage where story_id = $1', [
        storyId,
      ]),
      [],
    );
  });
  /** A story with setup 1 published and setup 2, which was stored first, failed and unfinished. */
  async function twoSetups() {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 0);
    const attemptId = openingAttempt();
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    await turnIntoSetup(storyId, 2);
    await setupStep(storyId, 1);
    await insertSetup(storyId, 1);
    return { owner, storyId, attemptId };
  }

  it('SP-363 the view shows the latest setup step, not one before it', async () => {
    const { owner, storyId, attemptId } = await twoSetups();

    const view = await h.play.readStory(owner, storyId);

    assert.ok(!isRefusal(view));
    assert.equal(view.continuation?.state, 'failed');
    assert.equal(view.continuation.retry?.attemptId, attemptId);
  });

  it('SP-140 the inspection lists setup steps in the order of their numbers', async () => {
    const { owner, storyId } = await twoSetups();
    await h.exec(
      'update story_setting set inspect = true where story_id = $1',
      [storyId],
    );
    const inspection = h.inspection(owner);
    assert.ok(inspection);

    const steps = await inspection.listSteps(owner, storyId);

    assert.ok(!isRefusal(steps));
    const numbered = await h.rows<{ id: string }>(
      'select id from story_step where story_id = $1 order by setup_number',
      [storyId],
    );
    assert.deepEqual(
      steps.map((step) => step.stepId),
      numbered.map(({ id }) => id),
    );
  });

  it('SP-370 an old retry of a setup is refused once it could replace what came later', async () => {
    const owner = await h.participant();
    const admitRetry = async (change?: (storyId: string) => Promise<void>) => {
      const { storyId } = await h.startedStory(owner, 0);
      const attemptId = openingAttempt();
      await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
      await turnIntoSetup(storyId);
      await change?.(storyId);
      const retry = () => h.play.retry(owner, { storyId, attemptId });
      return { storyId, retry };
    };
    const outOfDate = { refused: 'out_of_date' };

    const later = await admitRetry((storyId) => setupStep(storyId, 2));
    assert.deepEqual(await later.retry(), outOfDate);
    const begun = await admitRetry((storyId) =>
      insertStep(storyId, { kind: 'opening', base: 0, number: null }),
    );
    assert.deepEqual(await begun.retry(), outOfDate);
    const changed = await admitRetry((storyId) =>
      changePrompt(storyId, 'Another beginning.'),
    );
    assert.deepEqual(await changed.retry(), outOfDate);

    const saved = await admitRetry((storyId) =>
      changePrompt(storyId, 'A lighthouse keeper finds a door.'),
    );
    const first = await saved.retry();
    assert.ok(!isRefusal(first));
    await setupStep(saved.storyId, 2);
    assert.deepEqual(await saved.retry(), { ...first, replayed: true });
  });
});

/** A story whose one step is setup 1, admitted and not yet written. */
async function setupToWrite() {
  const owner = await h.participant();
  const { storyId } = await h.startedStory(owner, 0);
  await turnIntoSetup(storyId);
  return { owner, storyId, attemptId: openingAttempt() };
}

/** The next setup step of the story, admitted as the command for another setup will. */
async function anotherSetup(
  owner: Participant,
  storyId: string,
): Promise<string> {
  const shared = createSharedServices(h.internals.config);
  const { admission } = createAttemptServices(h.internals.config, shared, []);
  const admitted = await shared.spending.inTransaction(
    async (funding) =>
      await admission.openSetup(funding, owner, {
        storyId,
      }),
  );
  assert.ok(!('refused' in admitted));
  return admitted.attemptId;
}

/** The paths that the story's Library holds now. */
async function libraryPaths(
  owner: Participant,
  storyId: string,
): Promise<string[]> {
  const content = createDocumentCollectionServices();
  const { reading } = createLibraryServices(content);
  const { access } = partsOf(h.internals.config);
  return await h.db.transaction(async (tx) => {
    const { libraryId, manager } = await access.readStoryLibrary(
      tx,
      storyId,
      owner.userId,
    );
    const current = await content.managed.readCurrentEdition(
      tx,
      manager,
      libraryId,
    );
    assert.equal(current.kind, 'ok');
    const live = await reading.listLive(tx, {
      collectionId: libraryId,
      edition: current.edition,
    });
    return [...live.keys()].sort();
  });
}

const setups = (storyId: string) =>
  h.rows(
    `select "number", at_hand from story_setup
     where story_id = $1 order by "number"`,
    [storyId],
  );

describe('writing a setup', () => {
  const first = { 'people/keeper.md': 'Ada.', 'places/lamp.md': 'A lamp.' };

  it('SP-359 SP-361 SP-363 ends with its documents, those at hand and a current setup, and no passage', async () => {
    const { owner, storyId, attemptId } = await setupToWrite();
    const storyteller = h.storyteller(settingUp(first, ['people/keeper.md']));

    const end = await h.runAttempt(attemptId, storyteller);

    assert.deepEqual(end, { state: 'published', setup: 1 });
    assert.deepEqual(await libraryPaths(owner, storyId), Object.keys(first));
    assert.deepEqual(await setups(storyId), [
      { number: 1, at_hand: ['people/keeper.md'] },
    ]);
    assert.deepEqual(
      await h.rows('select 1 from story_passage where story_id = $1', [
        storyId,
      ]),
      [],
    );
    assert.equal((await h.operationOf(attemptId))?.state, 'delivered');
    assert.match(
      storyteller.requests[0]?.messages[0]?.content ?? '',
      /<setup-task>/,
    );
    const again = await partsOf(h.internals.config).publication.publish(
      attemptId,
      `execution-${attemptId}`,
    );
    assert.deepEqual(again, {
      state: 'published',
      setup: 1,
      foundEnded: true,
    });
    assert.equal(h.started.at(-1), attemptId);
  });

  it('SP-360 SP-361 a second setup sees an empty Library and leaves nothing of the first', async () => {
    const { owner, storyId, attemptId } = await setupToWrite();
    await h.runAttempt(attemptId, h.storyteller(settingUp(first)));
    const storyteller = h.storyteller([
      tools(call('library_list', {})),
      ...settingUp({ 'people/pilot.md': 'Bram.' }),
    ]);

    const end = await h.runAttempt(
      await anotherSetup(owner, storyId),
      storyteller,
    );

    assert.deepEqual(end, { state: 'published', setup: 2 });
    const listed = storyteller.requests[1]?.messages.at(-1)?.content ?? '';
    assert.doesNotMatch(listed, /keeper|lamp/);
    assert.deepEqual(await libraryPaths(owner, storyId), ['people/pilot.md']);
  });

  it('SP-361 a setup that fails, or whose publication does not commit, leaves the earlier one current', async () => {
    const { owner, storyId, attemptId } = await setupToWrite();
    await h.runAttempt(attemptId, h.storyteller(settingUp(first)));
    const current = async () => ({
      paths: await libraryPaths(owner, storyId),
      setups: await setups(storyId),
    });
    const earlier = await current();

    const failed = await h.runAttempt(
      await anotherSetup(owner, storyId),
      h.storyteller([MODEL_FAILURE]),
    );
    assert.equal(failed.state, 'failed');
    assert.deepEqual(await current(), earlier);

    const next = await anotherSetup(owner, storyId);
    const storyteller = h.storyteller(settingUp({ 'new.md': 'New.' }));
    const lost = await h.runAttempt(next, storyteller, {
      at: 'before_publish_commit',
    });
    assert.equal(lost.state, 'interrupted');
    assert.deepEqual(await current(), earlier);

    const resumed = await h.runAttempt(next, storyteller);
    assert.deepEqual(resumed, { state: 'published', setup: 3 });
    assert.deepEqual(await libraryPaths(owner, storyId), ['new.md']);
  });

  it('SP-362 SP-380 a refused setup is corrected by the Storyteller and published', async () => {
    const { storyId, attemptId } = await setupToWrite();
    const storyteller = h.storyteller([
      tools(call('submit', { publish: [], atHand: ['gone.md'] })),
      ...settingUp(first),
    ]);

    const end = await h.runAttempt(attemptId, storyteller);

    assert.deepEqual(end, { state: 'published', setup: 1 });
    const refused = storyteller.requests[1]?.messages.at(-1)?.content ?? '';
    assert.match(refused, /publish: .*64/);
    assert.match(refused, /atHand\.0: there will be no document/);
    assert.deepEqual(await setups(storyId), [{ number: 1, at_hand: [] }]);
  });
});

/** The story as its first passage will find it: the step just admitted is the opening. */
async function turnIntoOpening(attemptId: string): Promise<void> {
  await h.exec(
    `update story_step set kind = 'opening', setup_number = null
     where id = (select step_id from story_attempt where id = $1)`,
    [attemptId],
  );
}

/** A story whose setup 1 holds these documents. */
async function firstSetup(documents: Readonly<Record<string, string>>) {
  const { owner, storyId, attemptId } = await setupToWrite();
  await h.runAttempt(attemptId, h.storyteller(settingUp(documents)));
  return { owner, storyId };
}

/** The setup that takes the place of the current one, keeping its first document at hand. */
async function replaceSetup(
  owner: Participant,
  storyId: string,
  documents: Readonly<Record<string, string>>,
): Promise<void> {
  await h.runAttempt(
    await anotherSetup(owner, storyId),
    h.storyteller(settingUp(documents, Object.keys(documents).slice(0, 1))),
  );
}

/** The documents of the story's Library as of a passage. */
async function entries(owner: Participant, storyId: string, passage: number) {
  const listed = await h.play.readLibrary(owner, { storyId, passage });
  assert.ok(!isRefusal(listed), JSON.stringify(listed));
  return listed.items;
}

function entryAt<T extends { readonly path: string }>(
  items: readonly T[],
  path: string,
): T {
  const found = items.find((item) => item.path === path);
  assert.ok(found, path);
  return found;
}

/** Writes the first passage after the setup, with whatever the Storyteller does before it. */
async function writeOpening(owner: Participant, storyId: string) {
  const attemptId = await anotherSetup(owner, storyId);
  await turnIntoOpening(attemptId);
  const storyteller = h.storyteller([
    tools(call('library_list', {})),
    tools(call('library_history', { path: 'keeper.md' })),
    tools(
      call('submit', {
        passage: { text: 'The lamp is lit.' },
        title: 'The lamp',
        options: [{ label: 'Climb' }, { label: 'Wait' }],
        publish: [],
        remove: [],
        atHand: [],
      }),
    ),
  ]);
  const end = await h.runAttempt(attemptId, storyteller);
  assert.deepEqual(end, { state: 'published', passage: 1 });
  return storyteller.requests;
}

describe('passage 0', () => {
  const earlier = { 'keeper.md': 'Ada.', 'lamp.md': 'A lamp.' };
  const later = { 'keeper.md': 'Bram.' };
  const nothing = { refused: 'not_found' };

  it('SP-371 SP-372 the opening after a setup is given its Library and documents at hand, and passage 0 reads them', async () => {
    const { owner, storyId } = await firstSetup(earlier);
    await replaceSetup(owner, storyId, later);

    const listed = await entries(owner, storyId, 0);
    assert.deepEqual(
      listed.map(({ path, atHand }) => [path, atHand]),
      [['keeper.md', true]],
    );
    const requests = await writeOpening(owner, storyId);

    const told = requests[0]?.messages[0]?.content ?? '';
    assert.match(told, /chosen with the setup/);
    assert.match(told, /Bram\./);
    const found = requests[1]?.messages.at(-1)?.content ?? '';
    assert.match(found, /keeper\.md/);
    assert.doesNotMatch(found, /lamp\.md/);
    // SP-372: the first setup had a document at this path too.
    const history = requests[2]?.messages.at(-1)?.content ?? '';
    assert.equal(history.match(/"version"/g)?.length, 1, history);
  });

  it('SP-372 of the setups only the newest version is read, also when an earlier one is named', async () => {
    const { owner, storyId } = await firstSetup(earlier);
    const before = await entries(owner, storyId, 0);
    await replaceSetup(owner, storyId, later);
    const was = entryAt(before, 'keeper.md');
    const gone = entryAt(before, 'lamp.md');
    await writeOpening(owner, storyId);

    for (const passage of [0, 1]) {
      const keeper = entryAt(
        await entries(owner, storyId, passage),
        'keeper.md',
      );
      const { documentId } = keeper;
      assert.deepEqual(
        await h.play.readLibraryHistory(owner, {
          storyId,
          passage,
          documentId,
        }),
        [{ versionId: keeper.versionId, passage: 0 }],
      );
      const at = { storyId, passage, documentId: gone.documentId };
      for (const answer of [
        await h.play.readLibraryDocument(owner, {
          ...at,
          documentId: was.documentId,
          versionId: was.versionId,
        }),
        await h.play.readLibraryDocument(owner, at),
        await h.play.readLibraryDocument(owner, {
          ...at,
          versionId: gone.versionId,
        }),
        await h.play.readLibraryHistory(owner, at),
      ]) {
        assert.deepEqual(answer, nothing);
      }
    }
  });

  it('SP-375 the inspection of each setup shows what it published, also after it was replaced', async () => {
    const { owner, storyId } = await firstSetup(earlier);
    await replaceSetup(owner, storyId, later);
    await h.exec(
      'update story_setting set inspect = true where story_id = $1',
      [storyId],
    );
    const inspection = h.inspection(owner);
    assert.ok(inspection);

    const steps = await inspection.listSteps(owner, storyId);

    assert.ok(!isRefusal(steps));
    const shown = steps.map(({ attempts }) =>
      (attempts[0]?.published ?? []).map(({ path }) => path),
    );
    assert.deepEqual(shown, [Object.keys(earlier), Object.keys(later)]);
    const [first, second] = steps.map(
      ({ attempts }) => attempts[0]?.published[0]?.version ?? 0,
    );
    assert.ok(first !== undefined && second !== undefined && first < second);
  });
});

const PROMPT = 'A lighthouse keeper finds a door.';
const OTHER = 'A ferryman loses a river.';
const notFound = { refused: 'not_found' };
const outOfDate = { refused: 'out_of_date' };
const beingWritten = { refused: 'being_written' };
const decisionOpen = { refused: 'decision_open' };

/** The setup step of the story with this number. */
async function setupStepId(storyId: string, number: number): Promise<string> {
  const [step] = await h.rows<{ id: string }>(
    'select id from story_step where story_id = $1 and setup_number = $2',
    [storyId, number],
  );
  assert.ok(step);
  return step.id;
}

/** The revision that a page read now would show. */
async function shownRevision(storyId: string): Promise<number> {
  const [story] = await h.rows<{ revision: number }>(
    'select current_configuration_revision as revision from story where id = $1',
    [storyId],
  );
  assert.ok(story);
  return story.revision;
}

/**
 * The four commands before the story begins, as one participant sends them. A paid one names the
 * revision that is current when it is sent, unless a page that shows another one sends it.
 */
function beforeTheBeginning(owner: Participant, storyId: string) {
  return {
    another: async (number: number, revision?: number) =>
      await h.play.requestSetup(owner, {
        storyId,
        stepId: await setupStepId(storyId, number),
        revision: revision ?? (await shownRevision(storyId)),
      }),
    change: (revision: number, prompt: string) =>
      h.play.changePrompt(owner, { storyId, revision, prompt }),
    keep: (setup: number, revision: number) =>
      h.play.keepSetup(owner, { storyId, setup, revision }),
    begin: async (setup: number, revision?: number) =>
      await h.play.beginStory(owner, {
        storyId,
        setup,
        revision: revision ?? (await shownRevision(storyId)),
      }),
  };
}

/** A story whose setup 1 is published and waits for its participant. */
async function readyStory(
  documents: Readonly<Record<string, string>> = { 'keeper.md': 'Ada.' },
) {
  const owner = await h.participant();
  const { storyId } = await h.startedStory(owner, 0);
  await turnIntoSetup(storyId);
  await h.runAttempt(
    openingAttempt(),
    h.storyteller(settingUp(documents, Object.keys(documents))),
  );
  return { owner, storyId, ...beforeTheBeginning(owner, storyId) };
}

/** Everything that a command before the beginning could write or charge. */
async function stored(storyId: string) {
  const [row] = await h.rows<{
    steps: number;
    attempts: number;
    operations: number;
    revisions: number;
    kept: (number | null)[] | null;
  }>(
    `select
       (select count(*)::int from story_step where story_id = $1) as steps,
       (select count(*)::int from story_attempt where story_id = $1) as attempts,
       (select count(*)::int from usage_operation o
          join story_attempt a on a.operation_id = o.id
          where a.story_id = $1) as operations,
       (select count(*)::int from story_configuration
          where story_id = $1) as revisions,
       (select json_agg(kept_for_revision order by "number") from story_setup
          where story_id = $1) as kept`,
    [storyId],
  );
  assert.ok(row);
  return { ...row, started: h.started.length };
}

async function changesNothing(
  storyId: string,
  command: () => Promise<unknown>,
  answer: object,
): Promise<void> {
  const before = await stored(storyId);
  assert.deepEqual(await command(), answer);
  assert.deepEqual(await stored(storyId), before);
}

/** Sends both while the story is held, so that neither is decided before the other was sent. */
async function atOnce<A, B>(
  storyId: string,
  first: () => Promise<A>,
  second: () => Promise<B>,
): Promise<[A, B]> {
  const held = await holdStory(h, storyId);
  const sent = Promise.all([first(), second()]);
  await h.waitUntilBlocked(2);
  await held.finish();
  return await sent;
}

describe('the commands before the story begins', () => {
  it('SP-364 another setup names the latest setup step and is written with the current prompt', async () => {
    const { storyId, another, change } = await readyStory();
    granted(await change(1, OTHER));

    const answer = granted(await another(1));

    assert.equal(answer.replayed, false);
    assert.equal(answer.stepId, await setupStepId(storyId, 2));
    const [step] = await h.rows(
      `select s.configuration_revision, a.id from story_step s
       join story_attempt a on a.step_id = s.id where s.id = $1`,
      [answer.stepId],
    );
    assert.deepEqual(step, {
      configuration_revision: 2,
      id: h.started.at(-1),
    });
  });

  it('SP-365 the Story Prompt can be changed until the story begins, which starts and costs nothing', async () => {
    const { storyId, change, begin } = await readyStory();
    const before = await stored(storyId);

    assert.deepEqual(await change(1, OTHER), { revision: 2 });

    assert.deepEqual(await stored(storyId), { ...before, revisions: 2 });
    for (const prompt of ['x'.repeat(24_001), '\ud800']) {
      await changesNothing(storyId, () => change(2, prompt), {
        refused: 'invalid_request',
      });
    }
    granted(await change(2, PROMPT));
    granted(await begin(1));
    await changesNothing(storyId, () => change(3, OTHER), outOfDate);
  });

  it('SP-366 a decision is open while the prompt differs from the one written for and the one kept for', async () => {
    const { change, keep, begin } = await readyStory();
    granted(await change(1, OTHER));
    assert.deepEqual(await begin(1), decisionOpen);
    granted(await keep(1, 2));
    granted(await change(2, 'A third beginning.'));
    assert.deepEqual(await begin(1), decisionOpen);
    granted(await change(3, OTHER));
    granted(await begin(1));

    const undone = await readyStory();
    granted(await undone.change(1, OTHER));
    granted(await undone.change(2, PROMPT));
    granted(await undone.begin(1));
  });

  it('SP-335 SP-370 a failed setup is tried again after the Story Prompt was changed and changed back', async () => {
    const owner = await h.participant();
    const { storyId } = await h.startedStory(owner, 0);
    await turnIntoSetup(storyId);
    const attemptId = openingAttempt();
    await h.runAttempt(attemptId, h.storyteller([MODEL_FAILURE]));
    const { change } = beforeTheBeginning(owner, storyId);
    granted(await change(1, OTHER));
    granted(await change(2, PROMPT));

    const retry = granted(
      await h.play.retry(owner, {
        storyId,
        attemptId,
      }),
    );
    const end = await h.runAttempt(
      retry.attemptId,
      h.storyteller(settingUp({ 'keeper.md': 'Ada.' })),
    );

    assert.deepEqual(end, { state: 'published', setup: 1 });
  });

  it('SP-367 keeping the setup closes the decision, and is not possible while another is being written', async () => {
    const { storyId, another, change, keep, begin } = await readyStory();
    await changesNothing(storyId, () => keep(1, 1), { setup: 1 });
    granted(await change(1, OTHER));
    const before = await stored(storyId);

    assert.deepEqual(await keep(1, 2), { setup: 1 });

    assert.deepEqual(await stored(storyId), { ...before, kept: [2] });
    granted(await change(2, 'A third beginning.'));
    granted(await another(1));
    await changesNothing(storyId, () => keep(1, 3), beingWritten);
    await h.runAttempt(h.started.at(-1) ?? '', h.storyteller([MODEL_FAILURE]));
    assert.deepEqual(await keep(1, 3), { setup: 1 });
    granted(await begin(1));
  });

  it('SP-368 the first passage names the current setup and is written with the current prompt', async () => {
    const { storyId, change, keep, begin } = await readyStory();
    granted(await change(1, OTHER));
    granted(await keep(1, 2));

    const answer = granted(await begin(1));

    assert.equal(answer.replayed, false);
    const [step] = await h.rows(
      `select s.kind, s.base, s.configuration_revision, a.id from story_step s
       join story_attempt a on a.step_id = s.id where s.id = $1`,
      [answer.stepId],
    );
    assert.deepEqual(step, {
      kind: 'opening',
      base: 0,
      configuration_revision: 2,
      id: h.started.at(-1),
    });
    const end = await h.runAttempt(
      h.started.at(-1) ?? '',
      h.storyteller(submitting({ text: 'The lamp is lit.' })),
    );
    assert.deepEqual(end, { state: 'published', passage: 1 });
    const [{ count } = {}] = await h.rows(
      `select count(*)::int as count from story_step
       where story_id = $1 and kind = 'opening'`,
      [storyId],
    );
    assert.equal(count, 1);
  });

  it('SP-369 each command sent again is answered as before, also when the state has moved on', async () => {
    const { storyId, another, change, keep, begin } = await readyStory();
    granted(await change(1, OTHER));
    await changesNothing(storyId, () => change(1, OTHER), { revision: 2 });
    granted(await keep(1, 2));
    await changesNothing(storyId, () => keep(1, 2), { setup: 1 });
    const setup = granted(await another(1));
    await changesNothing(storyId, () => another(1), {
      ...setup,
      replayed: true,
    });
    await h.runAttempt(h.started.at(-1) ?? '', h.storyteller([MODEL_FAILURE]));
    granted(await another(2));
    await h.runAttempt(
      h.started.at(-1) ?? '',
      h.storyteller(settingUp({ 'pilot.md': 'Bram.' })),
    );
    const begun = granted(await begin(3));

    await changesNothing(storyId, () => begin(3), {
      ...begun,
      replayed: true,
    });
    await changesNothing(storyId, () => another(1), {
      ...setup,
      replayed: true,
    });
    await changesNothing(storyId, () => change(1, OTHER), { revision: 2 });
    await changesNothing(storyId, () => keep(1, 2), { setup: 1 });
    await changesNothing(storyId, () => begin(1), outOfDate);
    await changesNothing(storyId, () => another(3), outOfDate);
  });

  it('SP-364 SP-369 SP-379 a paid command that names an older Story Prompt is refused and nothing is admitted or charged, unless it was accepted before', async () => {
    const { storyId, another, change, keep, begin } = await readyStory();
    granted(await change(1, OTHER));
    granted(await keep(1, 2));

    await changesNothing(storyId, () => another(1, 1), outOfDate);
    await changesNothing(storyId, () => begin(1, 1), outOfDate);

    const setup = granted(await another(1));
    await h.runAttempt(h.started.at(-1) ?? '', h.storyteller([MODEL_FAILURE]));
    granted(await change(2, 'A third beginning.'));
    await changesNothing(storyId, () => another(1, 2), {
      ...setup,
      replayed: true,
    });
  });

  it('SP-379 a new command is refused with the first reason in the stated order', async () => {
    const { owner, storyId, another, change, keep, begin } = await readyStory();
    const stranger = beforeTheBeginning(await h.participant(), storyId);
    for (const command of [
      () => stranger.another(1),
      () => stranger.change(1, PROMPT),
      () => stranger.keep(1, 1),
      () => stranger.begin(1),
    ]) {
      await changesNothing(storyId, command, notFound);
    }
    granted(await change(1, OTHER));
    await changesNothing(storyId, () => begin(1), decisionOpen);
    await changesNothing(storyId, () => begin(2), outOfDate);
    await changesNothing(storyId, () => keep(2, 2), outOfDate);
    await changesNothing(storyId, () => keep(1, 1), outOfDate);
    await changesNothing(storyId, () => change(1, 'Stale.'), outOfDate);
    granted(await change(2, PROMPT));
    // What the admission of a step refuses comes after all of these.
    await owner.setAllowance('0');
    for (const command of [() => another(1), () => begin(1)]) {
      await changesNothing(storyId, command, {
        refused: 'allowance_used_up',
      });
    }
    await owner.setAllowance('50000000');

    granted(await another(1));
    await changesNothing(storyId, () => begin(1), beingWritten);
    await changesNothing(storyId, () => change(3, OTHER), beingWritten);
    await changesNothing(storyId, () => keep(1, 3), beingWritten);
    await changesNothing(storyId, () => begin(2), outOfDate);
    await changesNothing(storyId, () => change(2, OTHER), outOfDate);
    await h.runAttempt(
      h.started.at(-1) ?? '',
      h.storyteller(settingUp({ 'pilot.md': 'Bram.' })),
    );
    await changesNothing(storyId, () => begin(1), outOfDate);
  });

  it('SP-381 a setup that no longer fits with the changed prompt cannot be kept', async () => {
    const { owner, storyId, another, change, keep } = await readyStory({
      'world.md': 'x'.repeat(30_000),
    });
    granted(await change(1, '€'.repeat(24_000)));
    const { setup } = granted(await h.play.readStory(owner, storyId));
    assert.deepEqual(setup?.commands.keepSetup, { setup: 1, revision: 2 });

    await changesNothing(storyId, () => keep(1, 2), {
      refused: 'setup_too_large',
    });

    granted(await change(2, OTHER));
    granted(await another(1));
  });

  it('SP-382 SP-369 the same command sent twice at once takes effect once', async () => {
    const { storyId, another, change, keep, begin } = await readyStory();
    const before = await stored(storyId);

    const changes = await atOnce(
      storyId,
      () => change(1, OTHER),
      () => change(1, OTHER),
    );
    assert.deepEqual(changes, [{ revision: 2 }, { revision: 2 }]);
    const keeps = await atOnce(
      storyId,
      () => keep(1, 2),
      () => keep(1, 2),
    );
    assert.deepEqual(keeps, [{ setup: 1 }, { setup: 1 }]);
    const setups = await atOnce(
      storyId,
      () => another(1),
      () => another(1),
    );
    const [one, two] = [granted(setups[0]), granted(setups[1])];
    assert.equal(one.stepId, two.stepId);
    assert.notEqual(one.replayed, two.replayed);
    await h.runAttempt(
      h.started.at(-1) ?? '',
      h.storyteller(settingUp({ 'pilot.md': 'Bram.' })),
    );
    const begins = await atOnce(
      storyId,
      () => begin(2),
      () => begin(2),
    );
    const [first, second] = [granted(begins[0]), granted(begins[1])];
    assert.equal(first.stepId, second.stepId);
    assert.notEqual(first.replayed, second.replayed);

    assert.deepEqual(await stored(storyId), {
      ...before,
      steps: 3,
      attempts: 3,
      operations: 3,
      revisions: 2,
      kept: [2, null],
      started: before.started + 2,
    });
  });

  it('SP-382 SP-379 a tab that asks for paid work while another saves the Story Prompt is refused', async () => {
    for (const paid of ['another', 'begin'] as const) {
      const tabs = await readyStory();
      const before = await stored(tabs.storyId);
      const held = await holdStory(h, tabs.storyId);
      const saved = tabs.change(1, OTHER);
      await h.waitUntilBlocked(1);
      const asked = paid === 'another' ? tabs.another(1, 1) : tabs.begin(1, 1);
      await h.waitUntilBlocked(2);
      await held.finish();

      assert.deepEqual(await saved, { revision: 2 });
      assert.deepEqual(await asked, outOfDate);
      assert.deepEqual(await stored(tabs.storyId), {
        ...before,
        revisions: 2,
      });
    }
  });

  it('SP-382 of different commands sent at once none acts on a state that another has changed', async () => {
    const racing = await readyStory();
    const [changed, begun] = await atOnce(
      racing.storyId,
      () => racing.change(1, OTHER),
      () => racing.begin(1),
    );
    assert.deepEqual(
      'refused' in begun ? [changed, begun] : [changed, 'begun'],
      'refused' in begun ? [{ revision: 2 }, outOfDate] : [outOfDate, 'begun'],
    );

    const keeping = await readyStory();
    granted(await keeping.change(1, OTHER));
    const [kept, first] = await atOnce(
      keeping.storyId,
      () => keeping.keep(1, 2),
      () => keeping.begin(1),
    );
    assert.deepEqual(kept, { setup: 1 });
    if ('refused' in first) {
      assert.deepEqual(first, decisionOpen);
    }

    const writing = await readyStory();
    const [another, start] = await atOnce(
      writing.storyId,
      () => writing.another(1),
      () => writing.begin(1),
    );
    assert.deepEqual(
      'refused' in start ? start : another,
      'refused' in start ? beingWritten : outOfDate,
    );
    const counted = await stored(writing.storyId);
    assert.equal(counted.attempts, 2);
    assert.equal(counted.operations, 2);

    const two = await readyStory();
    const texts = await atOnce(
      two.storyId,
      () => two.change(1, OTHER),
      () => two.change(1, 'A third beginning.'),
    );
    assert.equal(texts.filter((answer) => 'refused' in answer).length, 1);
    assert.equal((await stored(two.storyId)).revisions, 2);
  });
});

/** A story whose setup 1 is being written, with every read that tells how it stands. */
async function storyBeingSetUp() {
  const owner = await h.participant();
  const clientKey = randomUUID();
  const { storyId } = granted(
    await h.play.start(owner, {
      clientKey,
      mode: 'scripted',
      prompt: PROMPT,
    }),
  );
  await turnIntoSetup(storyId);
  const read = async (actor: Participant = owner) => {
    const { continuation, setup } = granted(
      await h.play.readStory(actor, storyId),
    );
    return { continuation, setup };
  };
  /** The state in a start and in the list, which say the same. */
  const state = async () => {
    const start = await h.play.readStart(owner, clientKey);
    const { items } = await h.storiesOf(owner);
    assert.deepEqual(
      items.map((item) => item.state),
      [start.state],
    );
    return start.state;
  };
  /** Writes the setup asked for last, or lets it fail. */
  const finish = async (documents?: Readonly<Record<string, string>>) => {
    const attemptId = openingAttempt();
    await h.runAttempt(
      attemptId,
      h.storyteller(documents ? settingUp(documents) : [MODEL_FAILURE]),
    );
    return attemptId;
  };
  const prompts = (actor: Participant = owner) =>
    h.play.readPrompts(actor, storyId);
  return {
    owner,
    storyId,
    read,
    state,
    finish,
    prompts,
    ...beforeTheBeginning(owner, storyId),
  };
}

describe('what is read of a setup', () => {
  const documents = { 'keeper.md': 'Ada.' };
  const writing = { state: 'writing', activity: 'orienting' } as const;
  const failed = (attemptId?: string) => ({
    state: 'failed',
    reason: 'model_failure',
    ...(attemptId && { retry: { attemptId } }),
  });
  const requestSetup = async (
    storyId: string,
    number: number,
    revision = 1,
  ) => ({
    stepId: await setupStepId(storyId, number),
    revision,
  });

  it('SP-373 SP-378 the first setup is told being written, then failed with what may be done', async () => {
    const { storyId, read, state, finish, change } = await storyBeingSetUp();
    assert.deepEqual(await read(), {
      continuation: writing,
      setup: { current: null, decisionOpen: false, commands: {} },
    });
    assert.equal(await state(), 'being_set_up');

    const attemptId = await finish();

    const again = await requestSetup(storyId, 1);
    const setup = { current: null, decisionOpen: false };
    assert.deepEqual(await read(), {
      continuation: failed(attemptId),
      setup: {
        ...setup,
        commands: { requestSetup: again, changePrompt: { revision: 1 } },
      },
    });
    assert.equal(await state(), 'setup_failed');

    // SP-370 refuses the retry of a setup whose Story Prompt has changed.
    granted(await change(1, OTHER));
    assert.deepEqual(await read(), {
      continuation: failed(),
      setup: {
        ...setup,
        commands: {
          requestSetup: { ...again, revision: 2 },
          changePrompt: { revision: 2 },
        },
      },
    });
  });

  it('SP-373 SP-378 a ready setup offers the first passage, or while a decision is open to keep it', async () => {
    const { storyId, read, state, finish, change, keep, begin } =
      await storyBeingSetUp();
    await finish(documents);
    const again = await requestSetup(storyId, 1);
    const beginStory = (revision: number) => ({
      setup: 1,
      revision,
    });
    const ready = (revision: number) => ({
      continuation: null,
      setup: {
        current: 1,
        decisionOpen: false,
        commands: {
          requestSetup: { ...again, revision },
          changePrompt: { revision },
          beginStory: beginStory(revision),
        },
      },
    });
    assert.deepEqual(await read(), ready(1));
    assert.equal(await state(), 'set_up');

    granted(await change(1, OTHER));
    assert.deepEqual(await read(), {
      continuation: null,
      setup: {
        current: 1,
        decisionOpen: true,
        commands: {
          requestSetup: { ...again, revision: 2 },
          changePrompt: { revision: 2 },
          keepSetup: { setup: 1, revision: 2 },
        },
      },
    });
    assert.equal(await state(), 'set_up');

    granted(await keep(1, 2));
    assert.deepEqual(await read(), ready(2));

    granted(await begin(1));
    assert.deepEqual(await read(), {
      continuation: writing,
      setup: undefined,
    });
    assert.equal(await state(), 'being_started');
  });

  it('SP-373 SP-378 another setup being written or failed is told beside the current one', async () => {
    const { storyId, read, state, finish, another } = await storyBeingSetUp();
    await finish(documents);
    granted(await another(1));
    const current = { current: 1, decisionOpen: false };
    assert.deepEqual(await read(), {
      continuation: writing,
      setup: { ...current, commands: {} },
    });
    assert.equal(await state(), 'being_set_up');

    const attemptId = await finish();

    assert.deepEqual(await read(), {
      continuation: failed(attemptId),
      setup: {
        ...current,
        commands: {
          requestSetup: await requestSetup(storyId, 2),
          changePrompt: { revision: 1 },
          beginStory: {
            setup: 1,
            revision: 1,
          },
        },
      },
    });
    assert.equal(await state(), 'set_up');
  });

  it('SP-383 who may play reads the current Story Prompt and the one to go back to, until the story begins', async () => {
    const { finish, prompts, change, keep, begin } = await storyBeingSetUp();
    const first = { revision: 1, prompt: PROMPT };
    const second = { revision: 2, prompt: OTHER };
    const third = { revision: 3, prompt: 'A third beginning.' };
    assert.deepEqual(await prompts(), { current: first });
    await finish(documents);
    assert.deepEqual(await prompts(), { current: first });

    granted(await change(1, second.prompt));
    assert.deepEqual(await prompts(), { current: second, earlier: first });
    granted(await keep(1, 2));
    assert.deepEqual(await prompts(), { current: second });
    granted(await change(2, third.prompt));
    assert.deepEqual(await prompts(), { current: third, earlier: second });

    granted(await keep(1, 3));
    granted(await begin(1));
    assert.deepEqual(await prompts(), notFound);
  });

  it('SP-373 SP-383 who may read but not play sees the state, no command and no Story Prompt', async () => {
    const { owner, storyId, read, finish, prompts, another } =
      await storyBeingSetUp();
    const reader = await h.addMember(storyId, owner, ['read']);
    const stranger = await h.participant();
    await finish(documents);
    granted(await another(1));
    await finish();

    assert.deepEqual(await read(reader), {
      continuation: failed(),
      setup: { current: 1, decisionOpen: false, commands: {} },
    });
    assert.deepEqual(await prompts(reader), notFound);
    assert.deepEqual(await prompts(stranger), notFound);
  });
});

// #280: the host of the harness is to offer two starters with the Story Prompt PROMPT: `harbour`
// with one small document, and `archive` whose documents at hand nearly fill the first passage.
describe('a start from a prepared setup', () => {
  const startOf = (prompt: string) => ({
    clientKey: randomUUID(),
    mode: 'scripted' as const,
    prompt,
    starter: 'harbour',
  });

  it.fails(
    'SP-15 SP-444 is set up at once, with no attempt, no Usage operation and nothing launched',
    async () => {
      const owner = await h.participant();
      const launched = h.started.length;
      const { storyId } = granted(await h.play.start(owner, startOf(PROMPT)));
      assert.deepEqual(await stored(storyId), {
        steps: 1,
        attempts: 0,
        operations: 0,
        revisions: 1,
        kept: [null],
        started: launched,
      });
    },
  );

  it.fails(
    'SP-445 is not refused by a spent allowance or a freeze',
    async () => {
      const owner = await h.participant();
      await owner.retireAllowance();
      await owner.freeze(true);
      granted(await h.play.start(owner, startOf(PROMPT)));
    },
  );

  it.fails(
    'SP-446 with another Story Prompt than the starter has, leaves a decision open',
    async () => {
      const owner = await h.participant();
      const { storyId } = granted(await h.play.start(owner, startOf(OTHER)));
      const { setup } = granted(await h.play.readStory(owner, storyId));
      assert.equal(setup?.decisionOpen, true);
    },
  );

  it.fails(
    "SP-450 is refused when the documents do not fit with this story's own instructions",
    async () => {
      const owner = await h.participant();
      const { id, revision } = await h.novelist();
      const start = () => ({
        ...startOf(PROMPT),
        starter: 'archive',
        profile: { id, revision },
      });
      const before = await h.storiesOf(owner);

      assert.deepEqual(
        await h.play.start(owner, {
          ...start(),
          storytellerPrompt: 'Speak plainly. '.repeat(1_500),
        }),
        { refused: 'setup_too_large' },
      );
      assert.deepEqual(await h.storiesOf(owner), before);
      granted(await h.play.start(owner, start()));
    },
  );
});
