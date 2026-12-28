import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { provision, type Harness } from '../fixtures/harness.js';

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

/** A step of the story as the database takes it, with what its opening was written with. */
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
     from story_step where story_id = $5 and kind = 'opening'`,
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
  it.todo(
    'SP-359 a setup ends with documents and no passage, and nothing starts after it',
  );
  it.todo(
    'SP-360 a setup is given its own Library as empty, whatever an earlier one left',
  );
  it.todo(
    'SP-361 a published setup replaces the one before, and a failed one leaves it',
  );
  it.todo(
    'SP-362 a setup is checked against the replacement to be published and for its fit into the first passage',
  );
  it.todo(
    'SP-363 a published setup finishes its step in every read, in a repeated publication and in recovery',
  );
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
  it.todo(
    'SP-370 an old retry of a setup is refused once it could replace what came later',
  );
  it.todo('SP-371 passage 0 stands for the current setup');
  it.todo(
    'SP-372 only the newest version by the current setup is given, with passage 0',
  );
  it.todo(
    'SP-373 the story view tells the state of the setup, an open decision and each possible command',
  );
  it.todo(
    'SP-374 a setup, an opening and a continuation each have their cap and work limits',
  );
  it.todo(
    'SP-375 the inspection of a setup shows what it published, also when it was replaced',
  );
  it.todo(
    'SP-378 a start and the list tell a setup being written, ready and failed apart',
  );
  it.todo(
    'SP-379 a new command is refused with the first reason in the stated order',
  );
  it.todo(
    'SP-380 a setup without a document, or with more than 128, is refused for correction',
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
