// Specification: what a publication writes of a passage and of a setup, and the passage a tool
// reads (SP-54, SP-83, SP-84, SP-204, SP-361). Every dependency is a stub; the SQL is proved in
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
    parts.offers,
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
    service.savePassage(tx, step, {
      proposal,
      passage,
      paragraphs: 1,
      libraryEdition: 3,
    }),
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

it('SP-434 a passage whose sealed proposal ends its story is saved as ending it', async () => {
  const { service, saved, db } = passagesOver();
  const passage = await service.prepare(proposal.passage.text);

  await db.transaction((tx) =>
    service.savePassage(tx, sealedRow().step, {
      proposal: { ...proposal, options: [], ends: true },
      passage,
      paragraphs: 1,
      libraryEdition: 3,
    }),
  );

  assert.partialDeepStrictEqual(saved, [{ ends: true }]);
});

it('SP-361 a setup is saved under the number of its step, which every setup step has', async () => {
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

it('SP-413 SP-405 a search reads groups of 50 from below the number given, newest first, to the first passage', async () => {
  const { service, asked } = passagesOver({ publishedCount: 120 });
  const result = await service.searchPublished(STORY, {
    words: ['fog'],
    before: 111,
  });
  assert.deepEqual(asked, [
    [STORY, 111, 50],
    [STORY, 61, 50],
    [STORY, 11, 50],
  ]);
  assert.equal(result.found, 110);
  assert.equal(result.next, undefined);
  assert.equal(result.matches[0]?.number, 110);
});

it('SP-411 a search names the passages whose text is gone', async () => {
  const { service } = passagesOver({ publishedCount: 2, publishedGone: true });
  assert.deepEqual(
    await service.searchPublished(STORY, { words: ['fog'], before: 3 }),
    { matches: [], found: 0, unread: [2, 1] },
  );
});

it('SP-388 a passage keeps its scene, neutral, or a copy of the look before it', async () => {
  const asked = {
    base: '#000000',
    second: '#111111',
    light: '#222222',
    direction: 'below',
    spread: 'soft',
    haze: 'none',
    texture: 'smooth',
  } as const;
  // As it is stored, with what a newer version may have written.
  const before = { format: 9, mood: 'calm' };
  const keptAfter = async (base: number, scene?: typeof asked | 'neutral') => {
    const parts = stubbed({});
    const service = new PublishedPassageService(
      {
        ...parts.passageRecords,
        findPassage: (_tx, _storyId, number) =>
          Promise.resolve(
            number === 4
              ? { number, title: '', textId: 'before', scene: before }
              : undefined,
          ),
      },
      parts.store,
      parts.access,
      parts.offers,
    );
    const passage = await service.prepare(proposal.passage.text);
    await parts.db.transaction((tx) =>
      service.savePassage(tx, sealedRow({}, { base }).step, {
        proposal: { ...proposal, ...(scene && { scene }) },
        passage,
        paragraphs: 1,
        libraryEdition: 3,
      }),
    );
    const row = parts.saved[0];
    assert.ok(typeof row === 'object' && row !== null);
    return 'scene' in row ? row.scene : undefined;
  };
  assert.deepEqual(await keptAfter(4, asked), { format: 1, ...asked });
  assert.equal(await keptAfter(4, 'neutral'), undefined);
  assert.deepEqual(await keptAfter(4), before);
  assert.equal(await keptAfter(0), undefined);
});

it('SP-419 the usable offers of a sealed passage are saved with it, under its number, and none for one without', async () => {
  const { service, offered, db } = passagesOver();
  const passage = await service.prepare(proposal.passage.text);
  const offer = {
    number: 1,
    place: 2,
    shape: 'square',
    title: 'Gate',
    description: 'A gate.',
    prompt: 'A stone gate.',
  };
  const save = (pictures: unknown) =>
    db.transaction((tx) =>
      service.savePassage(tx, sealedRow({}, { base: 4 }).step, {
        proposal: { ...proposal, pictures },
        passage,
        paragraphs: 2,
        libraryEdition: 3,
      }),
    );

  await save([offer]);
  // As a neighbouring release might have sealed it: more fields, and more than is usable.
  await save([{ ...offer, place: 9, mood: 'calm' }, { title: 'No prompt' }]);
  await save(undefined);

  const at = { storyId: STORY, passage: 5 };
  assert.deepEqual(offered, [
    { ...at, pictures: [offer] },
    { ...at, pictures: [offer] },
    { ...at, pictures: [] },
  ]);
});
