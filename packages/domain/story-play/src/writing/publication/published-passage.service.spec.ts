// Specification: what a publication writes of a passage and of a setup, and the passage a tool
// reads (SP-54, SP-83, SP-84, SP-204, SP-363). Every dependency is a stub; the SQL is proved in
// publication.integration.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { PublishedPassageService } from './published-passage.service.js';
import { STORY } from '../../../test/fixtures/illustration-fixtures.js';
import {
  proposal,
  sealedRow,
  stubbed,
  type Case,
} from '../../../test/fixtures/publication-stubs.js';

function passagesOver(given: Case = {}) {
  const parts = stubbed(given);
  const service = new PublishedPassageService(
    parts.passageRecords,
    parts.store,
    parts.access,
  );
  return { ...parts, service };
}

it('SP-54 a published passage of the story is read for the tool', async () => {
  const { service } = passagesOver();
  assert.deepEqual(await service.readPublished(STORY, 1), {
    number: 1,
    title: 'Night',
    text: 'Fog.',
  });
  assert.equal(await service.readPublished(STORY, 2), undefined);
  const gone = passagesOver({ publishedGone: true });
  assert.equal(await gone.service.readPublished(STORY, 1), undefined);
});

it('SP-83 SP-84 a passage is saved one past its base, with its profile revision and Library edition', async () => {
  const { service, saved, db } = passagesOver();
  const { step } = sealedRow({}, { base: 4 });
  const passage = await service.prepare(proposal.passage.text);
  const number = await db.transaction((tx) =>
    service.savePassage(tx, step, { proposal, passage, libraryEdition: 3 }),
  );
  assert.equal(number, 5);
  assert.deepEqual(saved, [
    {
      storyId: STORY,
      number: 5,
      title: 'Night',
      textId: 'passage-text',
      options: proposal.options,
      profileRevision: 4,
      libraryEdition: 3,
      atHand: [],
      stepId: 'step',
    },
  ]);
});

it('SP-363 a setup is saved under the number of its step, which every setup step has', async () => {
  const { service, savedSetups, db } = passagesOver();
  const save = (setupNumber: number | null) =>
    db.transaction((tx) =>
      service.saveSetup(
        tx,
        sealedRow({}, { kind: 'setup', setupNumber }).step,
        { atHand: ['a.md'], libraryEdition: 3 },
      ),
    );
  assert.equal(await save(2), 2);
  await assert.rejects(save(null), /a setup step has no number/);
  assert.deepEqual(savedSetups, [
    { storyId: STORY, number: 2, libraryEdition: 3, atHand: ['a.md'] },
  ]);
});

it('SP-204 an erased story is refused before anything of it is written', async () => {
  const { service, db } = passagesOver({ erased: true });
  await assert.rejects(
    db.transaction((tx) => service.refuseErased(tx, STORY)),
    { name: 'PublicationCancelled' },
  );
});

// Not built: a passage has no look yet.
it.todo(
  'SP-388 a passage keeps its scene, neutral, or a copy of the look before it',
);
