// Specification: what a participant (SP-96, SP-99) and a briefing (SP-53, SP-278) read of a story's
// Library, over documents held in memory.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { LibraryService } from './library.service.js';
import type { StoryAccessService } from '../story/story-access.service.js';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { createLibraryServices } from '@offscreen/library';
import { LibraryRepository } from './library.repository.js';
import { MemoryLibraryReading } from '@offscreen/library/testing';
import {
  OWN,
  reading,
  records,
  settled,
  STORY,
} from '../../test/fixtures/library-reading.js';

const ACTOR = { userId: 'participant' };

const NOTHING = { refused: 'not_found' };

const unasked = () => {
  throw new Error('a read asked to change the Library');
};

const managed = { readCurrentEdition: unasked, commitEdition: unasked };

type Access = Pick<
  StoryAccessService,
  'inTransaction' | 'inSnapshot' | 'mayRead' | 'readLibraryId'
>;

function readsOver(
  given: {
    libraryId?: string | undefined;
    records?: typeof records;
    library?: typeof reading;
  } = {},
) {
  const { db } = scriptedDatabase([]);
  const libraryId = 'libraryId' in given ? given.libraryId : OWN;
  const access: Access = {
    inTransaction: (work) => db.transaction(work),
    inSnapshot: (work) => db.transaction(work),
    mayRead: () => settled(true),
    readLibraryId: () => settled(libraryId),
  };
  return new LibraryService(
    createLibraryServices({ reading: given.library ?? reading, managed })
      .reading,
    given.records ?? records,
    access,
  );
}

const service = readsOver();

const at = (passage: number, documentId = 'bell') => ({
  storyId: STORY,
  passage,
  documentId,
});

it('SP-96 the list of a passage holds every document of its edition, page by page', async () => {
  const first = await service.listForParticipant(ACTOR, at(2));
  assert.deepEqual(first, {
    items: [
      {
        documentId: 'bell',
        path: 'notes/bell.md',
        versionId: 'bell@2',
        atHand: true,
      },
      {
        documentId: 'map',
        path: 'places/map.md',
        versionId: 'map@1',
        atHand: false,
      },
    ],
    next: 'map',
  });
  const rest = await service.listForParticipant(ACTOR, {
    ...at(2),
    cursor: 'map',
  });
  assert.ok('items' in rest);
  assert.deepEqual(
    [rest.items.map(({ path }) => path), rest.next],
    [['plan.md', 'stray.md'], undefined],
  );
});

it('SP-306 a cursor the Library does not know at the passage is an invalid request', async () => {
  assert.deepEqual(
    await service.listForParticipant(ACTOR, { ...at(2), cursor: 'nobody' }),
    { refused: 'invalid_request' },
  );
});

it('SP-96 a document is read at the version of the passage, or at an earlier one that is named', async () => {
  assert.deepEqual(await service.readForParticipant(ACTOR, at(2)), {
    documentId: 'bell',
    path: 'notes/bell.md',
    versionId: 'bell@2',
    text: '\nIt rings.\nTwice.',
    content: 'present',
  });
  const earlier = await service.readForParticipant(ACTOR, {
    ...at(2),
    versionId: 'bell@0',
  });
  assert.ok('text' in earlier);
  assert.equal(earlier.text, 'A bell.');
});

it('SP-96 nothing that the Library did not hold by the passage is read by id', async () => {
  for (const answer of [
    await service.readForParticipant(ACTOR, {
      ...at(1),
      versionId: 'bell@2',
    }),
    await service.readForParticipant(ACTOR, at(2, 'torn')),
    await service.readForParticipant(ACTOR, at(2, 'tides')),
    await service.readForParticipant(ACTOR, at(2, 'nobody')),
    await service.readHistory(ACTOR, at(2, 'torn')),
    await service.readHistory(ACTOR, at(2, 'tides')),
    await service.readHistory(ACTOR, at(2, 'nobody')),
  ]) {
    assert.deepEqual(answer, NOTHING);
  }
});

it('SP-96 a history goes up to the passage and names the passage each version came with', async () => {
  assert.deepEqual(await service.readHistory(ACTOR, at(3)), [
    { versionId: 'bell@0', passage: 1 },
    { versionId: 'bell@2', passage: 2 },
  ]);
  assert.deepEqual(await service.readHistory(ACTOR, at(1)), [
    { versionId: 'bell@0', passage: 1 },
  ]);
});

it('SP-99 a passage or a Library that is not there is answered as not found', async () => {
  const without = readsOver({ libraryId: undefined });
  const lost = readsOver({ libraryId: 'lost' });
  for (const answer of [
    await service.listForParticipant(ACTOR, at(9)),
    await service.listForParticipant(ACTOR, { ...at(9), cursor: 'map' }),
    await without.listForParticipant(ACTOR, at(2)),
    await lost.listForParticipant(ACTOR, at(2)),
    await lost.readForParticipant(ACTOR, at(2)),
    await lost.readHistory(ACTOR, at(2)),
  ]) {
    assert.deepEqual(answer, NOTHING);
  }
});

it('SP-278 the documents at hand are read as of their passage; one that is gone is left out', async () => {
  assert.deepEqual(await service.readAtHand(STORY, 1), [
    { path: 'notes/bell.md', text: 'A bell.' },
  ]);
  assert.deepEqual(await service.readAtHand(STORY, 9), []);
  await assert.rejects(
    service.readAtHand(STORY, 3),
    /document at hand torn\.md cannot be read/,
  );
});

it('SP-351 around a passage: its documents at hand, then those of the passage before it, each once, at its own edition and only where it is there', async () => {
  const atHand: Record<number, string[]> = {
    1: ['stray.md', 'notes/bell.md', 'gone.md'],
    2: ['places/map.md', 'notes/bell.md'],
  };
  const around = readsOver({
    records: {
      ...records,
      findPassage: async (tx, storyId, number) => {
        const row = await records.findPassage(tx, storyId, number);
        return row && { ...row, atHand: atHand[number] };
      },
    },
  });
  assert.deepEqual(await around.readAroundPassage(STORY, 2), [
    { path: 'notes/bell.md', text: '\nIt rings.\nTwice.' },
    { path: 'places/map.md', text: 'The harbor.' },
    { path: 'stray.md', text: 'A stray note.' },
  ]);
  assert.deepEqual(await around.readAroundPassage(STORY, 1), [
    { path: 'notes/bell.md', text: 'A bell.' },
    { path: 'stray.md', text: 'A stray note.' },
  ]);
  assert.deepEqual(await around.readAroundPassage(STORY, 9), []);
});

const content = createDocumentCollectionServices();

const LIBRARY = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';

/** The service over a scripted database; the story is readable as `mayRead` says. */
function libraryOver(mayRead: boolean) {
  const { db, statements } = scriptedDatabase([]);
  const access: Access = {
    inTransaction: (work) => db.transaction(work),
    inSnapshot: (work) => db.transaction(work),
    mayRead: () => Promise.resolve(mayRead),
    readLibraryId: () => Promise.resolve(LIBRARY),
  };
  const service = new LibraryService(
    createLibraryServices(content).reading,
    new LibraryRepository(),
    access,
  );
  return { service, statements };
}

it('SP-99 SP-96 a person who may not read the story finds none of its Library', async () => {
  const { service, statements } = libraryOver(false);
  const actor = { userId: 'stranger' };
  const at = { storyId: 'story', passage: 1, documentId: 'document' };
  for (const answer of [
    await service.listForParticipant(actor, at),
    await service.readForParticipant(actor, at),
    await service.readHistory(actor, at),
  ]) {
    assert.deepEqual(answer, { refused: 'not_found' });
  }
  assert.ok(statements.every((s) => !/^\s*select/i.test(s.text)));
});

/**
 * Two setups, then passage 1. The second setup, edition 2, has a bell of its own and leaves the
 * tides out; passage 1, edition 3, changed that bell and removed the stray note.
 */
const staged = new MemoryLibraryReading(
  {
    [OWN]: [
      { id: 'old-bell', path: 'bell.md', from: 1, text: 'A bell.' },
      { id: 'old-bell', path: 'bell.md', from: 2, text: null },
      { id: 'bell', path: 'bell.md', from: 2, text: 'A cracked bell.' },
      { id: 'bell', path: 'bell.md', from: 3, text: 'It rings.' },
      { id: 'tides', path: 'tides.md', from: 1, text: 'Low at noon.' },
      { id: 'tides', path: 'tides.md', from: 2, text: null },
      { id: 'stray', path: 'stray.md', from: 2, text: 'A stray note.' },
      { id: 'stray', path: 'stray.md', from: 3, text: null },
    ],
  },
  2,
);

/** The reads of a story whose current setup is edition 2, before its passage 1 or after it. */
function stagedReads(passages: readonly number[] = [0, 1]) {
  const rows: Record<number, { libraryEdition: number; atHand: string[] }> = {
    0: { libraryEdition: 2, atHand: ['bell.md'] },
    1: { libraryEdition: 3, atHand: [] },
  };
  return readsOver({
    library: staged,
    records: {
      findPassage: (_tx, _storyId, number) =>
        settled(passages.includes(number) ? rows[number] : undefined),
      listPassageEditions: () =>
        settled(passages.includes(1) ? [{ number: 1, edition: 3 }] : []),
    },
  });
}

it('SP-372 a history gives of the setups only the newest version, with passage 0', async () => {
  const reads = stagedReads();
  assert.deepEqual(await reads.readHistory(ACTOR, at(1)), [
    { versionId: 'bell@2', passage: 0 },
    { versionId: 'bell@3', passage: 1 },
  ]);
  assert.deepEqual(await reads.readHistory(ACTOR, at(0)), [
    { versionId: 'bell@2', passage: 0 },
  ]);
});

it('SP-372 what only an earlier setup held is not there, also when its version or passage is named', async () => {
  const reads = stagedReads();
  for (const passage of [0, 1]) {
    for (const answer of [
      await reads.readForParticipant(ACTOR, {
        ...at(passage, 'old-bell'),
        versionId: 'old-bell@1',
      }),
      await reads.readForParticipant(ACTOR, at(passage, 'tides')),
      await reads.readForParticipant(ACTOR, {
        ...at(passage, 'tides'),
        versionId: 'tides@1',
      }),
      await reads.readHistory(ACTOR, at(passage, 'tides')),
    ]) {
      assert.deepEqual(answer, NOTHING);
    }
  }
});

it('SP-372 SP-96 what a passage removed after the setup is still read by its id', async () => {
  const read = await stagedReads().readForParticipant(ACTOR, at(1, 'stray'));
  assert.ok('text' in read);
  assert.equal(read.text, 'A stray note.');
});

it('SP-351 SP-371 the documents at hand around passage 1 are also those of the setup', async () => {
  const around = await stagedReads().readAroundPassage(STORY, 1);
  assert.deepEqual(around, [{ path: 'bell.md', text: 'It rings.' }]);
});
