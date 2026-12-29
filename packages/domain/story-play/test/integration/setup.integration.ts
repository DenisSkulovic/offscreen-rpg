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

  it.todo('SP-358 a start admits the first setup step and no opening step');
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
  it.todo(
    'SP-364 another setup names the latest setup step and is written with the current prompt',
  );
  it.todo(
    'SP-365 the Story Prompt can be changed until the story begins, which starts and costs nothing',
  );
  it.todo(
    'SP-366 a decision is open while the prompt differs from the one written for and the one kept for',
  );
  it.todo(
    'SP-367 keeping the setup closes the decision, and is not possible while another is being written',
  );
  it.todo(
    'SP-368 the first passage names the current setup and is written with the current prompt',
  );
  it.todo(
    'SP-369 each command sent again is answered as before, also when the state has moved on',
  );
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
    assert.equal(view.continuation.retry.attemptId, attemptId);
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
      const maximum = h.policy.setup.scripted.cap;
      const retry = () => h.play.retry(owner, { storyId, attemptId, maximum });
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
  it.todo(
    'SP-373 the story view tells the state of the setup, an open decision and each possible command',
  );
  it.todo(
    'SP-374 a setup, an opening and a continuation each have their cap and work limits',
  );
  it.todo(
    'SP-378 a start and the list tell a setup being written, ready and failed apart',
  );
  it.todo(
    'SP-379 a new command is refused with the first reason in the stated order',
  );
  it.todo(
    'SP-381 a setup that no longer fits with the changed prompt cannot be kept',
  );
  it.todo(
    'SP-382 of commands sent at the same time none acts on a state that another has changed',
  );
  it.todo(
    'SP-383 who may play reads the current Story Prompt and the one to go back to',
  );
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
        maximum: h.policy.setup.scripted.cap,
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
    assert.match(refused, /publish: .*128/);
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
