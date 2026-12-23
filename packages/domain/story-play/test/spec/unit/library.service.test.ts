// Specification: every read of a story's Libraries (SP-55, SP-62, SP-96). Document Collections reads
// scripted rows; what is stored is proved in the integration suites.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { LibraryRepository } from '../../../src/library/library.repository.js';
import { LibraryService } from '../../../src/library/library.service.js';

const content = createDocumentCollectionServices();

const LIBRARY = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
/** The most documents one page of a collection holds. */
const PAGE = 100;

const pathOf = (n: number) => `notes/${String(n).padStart(4, '0')}.md`;
const documentRow = (n: number) => ({
  documentId: `document-${String(n)}`,
  versionId: `version-${String(n)}`,
  path: pathOf(n),
  title: 'Note',
  mediaType: 'text/markdown',
  labels: [],
  utf8Bytes: 4,
  digest: `digest-${String(n)}`,
});
const documents = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => documentRow(from + i));

const edition = (exists: boolean): ExpectedStatement => ({
  statement: 'from "collection_edition"',
  values: [LIBRARY, 3],
  answer: exists ? [{ edition: 3 }] : [],
});

/** The service over a scripted database; the story is readable as `mayRead` says. */
function libraryOver(script: ExpectedStatement[] = [], mayRead = true) {
  const { db, statements } = scriptedDatabase(script);
  const service = new LibraryService(
    content.reading,
    content.search,
    new LibraryRepository(),
    {
      inTransaction: (work) => db.transaction(work),
      inSnapshot: (work) => db.transaction(work),
      mayRead: () => Promise.resolve(mayRead),
      readLibraryId: () => Promise.resolve(LIBRARY),
    },
  );
  return { service, db, statements };
}

const read = (script: ExpectedStatement[]) => {
  const { service, db } = libraryOver(script);
  return db.transaction((tx) =>
    service.listLive(tx, { collectionId: LIBRARY, edition: 3 }),
  );
};

it('SP-62 the documents of every page are known, each once, by path', async () => {
  const live = await read([
    edition(true),
    {
      statement: /"path" > \$\d+/,
      values: [LIBRARY, pathOf(PAGE - 1)],
      answer: documents(PAGE, 2),
    },
    {
      statement: 'from "collection_document_version"',
      values: [LIBRARY],
      times: 1,
      answer: documents(0, PAGE + 1),
    },
  ]);
  assert.equal(live.size, PAGE + 2);
  assert.deepEqual(live.get(pathOf(PAGE + 1)), {
    documentId: `document-${String(PAGE + 1)}`,
    versionId: `version-${String(PAGE + 1)}`,
    digest: `digest-${String(PAGE + 1)}`,
  });
});

it('SP-62 a Library whose edition is gone is an error, never an empty Library', async () => {
  await assert.rejects(read([edition(false)]), /Library edition is missing/);
});

it('SP-55 a call naming a Library the step does not have is refused before anything is read', async () => {
  const { service, statements } = libraryOver();
  const scope = {
    own: { collectionId: LIBRARY, edition: 3 },
    references: [{ collectionId: 'other', edition: 1, alias: 'Lore' }],
  };
  await assert.rejects(
    service.listDocuments(scope, { library: 'nowhere' }),
    /unknown-library/,
  );
  assert.ok(statements.every((s) => !s.text.startsWith('select')));
});

it('SP-99 SP-96 a person who may not read the story finds none of its Library', async () => {
  const { service, statements } = libraryOver([], false);
  const actor = { userId: 'stranger' };
  const at = { storyId: 'story', passage: 1, documentId: 'document' };
  for (const answer of [
    await service.listForParticipant(actor, at),
    await service.readForParticipant(actor, at),
    await service.readHistory(actor, at),
  ]) {
    assert.deepEqual(answer, { refused: 'not_found' });
  }
  assert.ok(statements.every((s) => !s.text.startsWith('select')));
});
