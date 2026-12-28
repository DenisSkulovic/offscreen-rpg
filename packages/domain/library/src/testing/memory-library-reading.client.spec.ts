// Specification: what the reads in memory answer of the documents a test names (LIB-43, LIB-44), as the
// reads of Document Collections would.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { MemoryLibraryReading } from './memory-library-reading.client.js';

const documents = {
  library: [
    { id: 'bell', path: 'b.md', from: 0, text: 'A bell.' },
    { id: 'bell', path: 'b.md', from: 2, text: 'It rings.' },
    { id: 'map', path: 'c.md', from: 1, text: 'The harbor.' },
    { id: 'map', path: 'c.md', from: 2, text: null },
    { id: 'plan', path: 'a.md', from: 1, text: 'The twist.' },
    {
      id: 'torn',
      path: 'd.md',
      from: 2,
      versionId: 'torn-v',
      digest: 'torn-d',
    },
  ],
};

const reading = new MemoryLibraryReading(documents);

const inside = <T>(work: (tx: Tx) => Promise<T>) =>
  scriptedDatabase([]).db.transaction(work);

const authorize = () => Promise.resolve();

const at = (edition: number) => ({ collectionId: 'library', edition });

const list = (
  edition: number,
  page: { afterPath?: string; limit?: number } = {},
  over = reading,
) =>
  inside(async (tx) => {
    const answered = await over.listDocumentsAt(tx, {
      ref: at(edition),
      authorize,
      ...page,
    });
    assert.equal(answered.kind, 'ok');
    return [answered.documents.map((d) => d.path), answered.nextAfterPath];
  });

it('LIB-43 an edition holds what was saved by it and nothing removed by then, by path', async () => {
  assert.deepEqual(await list(0), [['b.md'], undefined]);
  assert.deepEqual(await list(1, { limit: 9 }), [
    ['a.md', 'b.md', 'c.md'],
    undefined,
  ]);
  assert.deepEqual(await list(2, { limit: 9 }), [
    ['a.md', 'b.md', 'd.md'],
    undefined,
  ]);
});

it('LIB-44 a page holds what the caller asks, two where it asks none, never more than the test allows', async () => {
  assert.deepEqual(await list(1), [['a.md', 'b.md'], 'b.md']);
  assert.deepEqual(await list(1, { afterPath: 'b.md' }), [['c.md'], undefined]);
  assert.deepEqual(await list(1, { limit: 1 }), [['a.md'], 'a.md']);
  const narrow = new MemoryLibraryReading(documents, 1);
  assert.deepEqual(await list(1, { limit: 9 }, narrow), [['a.md'], 'a.md']);
});

it('LIB-43 documents are listed by an exact path or the start of one', async () => {
  const paths = (by: { path?: string; pathPrefix?: string }) =>
    inside(async (tx) => {
      const answered = await reading.listDocumentsByPathAt(tx, {
        ref: at(1),
        authorize,
        ...by,
      });
      assert.equal(answered.kind, 'ok');
      return answered.documents.map((d) => d.path);
    });
  assert.deepEqual(await paths({ path: 'c.md' }), ['c.md']);
  assert.deepEqual(await paths({ pathPrefix: 'b' }), ['b.md']);
  assert.deepEqual(await paths({ path: 'b' }), []);
});

it('LIB-43 a text is read at a version live at the edition; no readable text is not available', async () => {
  const read = (edition: number, documentId: string, versionId: string) =>
    inside((tx) =>
      reading.readDocumentAt(tx, {
        ref: at(edition),
        documentId,
        versionId,
        authorize,
      }),
    );
  const found = await read(1, 'bell', 'bell@0');
  assert.ok(found.kind === 'ok');
  assert.equal(found.text, 'A bell.');
  for (const answer of [
    await read(2, 'bell', 'bell@0'),
    await read(2, 'map', 'map@1'),
    await read(2, 'torn', 'torn-v'),
  ]) {
    assert.equal(answer.kind, 'not_available');
  }
});

it('LIB-43 a history gives the versions up to the edition, newest first, one a page', async () => {
  const history = (documentId: string, beforeEdition?: number) =>
    inside((tx) =>
      reading.readDocumentHistory(tx, at(2), documentId, {
        authorize,
        beforeEdition,
      }),
    );
  const newest = await history('bell');
  assert.ok(newest.kind === 'ok');
  assert.deepEqual(
    [newest.versions.map((v) => v.versionId), newest.nextBeforeEdition],
    [['bell@2'], 2],
  );
  const oldest = await history('bell', 2);
  assert.ok(oldest.kind === 'ok');
  assert.deepEqual(
    oldest.versions.map((v) => [v.versionId, v.toEdition]),
    [['bell@0', 2]],
  );
  assert.deepEqual(await history('bell', 0), { kind: 'ok', versions: [] });
  assert.equal((await history('nobody')).kind, 'not_available');
});

it('LIB-44 a page of a history holds what the caller asks, never more than the test allows', async () => {
  const versions = async (over: MemoryLibraryReading) => {
    const answered = await inside((tx) =>
      over.readDocumentHistory(tx, at(2), 'bell', { authorize, limit: 9 }),
    );
    assert.ok(answered.kind === 'ok');
    return [
      answered.versions.map((v) => v.versionId),
      answered.nextBeforeEdition,
    ];
  };
  assert.deepEqual(await versions(reading), [['bell@2', 'bell@0'], undefined]);
  const narrow = new MemoryLibraryReading(documents, 1);
  assert.deepEqual(await versions(narrow), [['bell@2'], 2]);
});

it('LIB-43 the changes of an edition are what it did to each document, by id', async () => {
  const changes = (edition: number, afterDocumentId?: string) =>
    inside((tx) =>
      reading.readEditionChanges(tx, at(edition), {
        afterDocumentId,
        limit: 2,
      }),
    );
  const read = await changes(2);
  assert.ok(read.kind === 'ok');
  assert.deepEqual(
    read.changes.map((c) => [
      c.documentId,
      c.before?.versionId,
      c.after?.versionId,
    ]),
    [
      ['bell', 'bell@0', 'bell@2'],
      ['map', 'map@1', undefined],
    ],
  );
  const rest = await changes(2, 'map');
  assert.ok(rest.kind === 'ok');
  assert.deepEqual(rest.changes, [
    {
      documentId: 'torn',
      before: null,
      after: {
        versionId: 'torn-v',
        path: 'd.md',
        title: 'torn',
        digest: 'torn-d',
      },
    },
  ]);
  assert.equal((await changes(0)).kind, 'not_available');
});

it('LIB-43 a Library that the test names none of is not available', async () => {
  const answered = await inside((tx) =>
    reading.listDocumentsAt(tx, {
      ref: { collectionId: 'lost', edition: 1 },
      authorize,
    }),
  );
  assert.equal(answered.kind, 'not_available');
});
