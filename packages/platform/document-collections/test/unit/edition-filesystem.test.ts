import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import {
  beginsOf,
  editionCheck,
  indexedTexts,
  liveDocuments,
  storedChains,
} from '../fixtures/statements.js';
import { FileNotFoundError, PermissionError } from '@mastra/core/workspace';
import {
  CorruptContentError,
  calculateDigest,
} from '@offscreen/text-versioning';
import { createDocumentCollectionServices } from '../../src/document-collections.module.js';

const ref = {
  collectionId: '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c',
  edition: 2,
};

test('DC-47 a throwing authorize refuses every read with no data query', async () => {
  const fake = scriptedDatabase();
  const fs = createDocumentCollectionServices().mountEdition(fake.db, {
    edition: ref,
    authorize: () => {
      return Promise.reject(new Error('denied'));
    },
  });
  for (const read of [
    () => fs.readFile('/a.md'),
    () => fs.readdir('/'),
    () => fs.exists('/a.md'),
    () => fs.stat('/a.md'),
    () => fs.getInfo?.(),
  ]) {
    await assert.rejects(async () => read(), /denied/);
  }
  assert.deepEqual(fake.queries(), []);
  assert.equal(beginsOf(fake).length, 5);
});

/** The three reads of one readFile of `text` stored at a document of the edition. */
const fileRead = (text: string, indexed = text): ExpectedStatement[] => [
  editionCheck(ref),
  liveDocuments(
    ref,
    [
      {
        documentId: 'doc-1',
        textId: 'text-1',
        utf8Bytes: Buffer.byteLength(text),
        modifiedAt: '2026-01-01T00:00:00Z',
      },
    ],
    'a.md',
  ),
  indexedTexts(
    ref.collectionId,
    ['text-1'],
    [{ text_id: 'text-1', digest: calculateDigest(text), text: indexed }],
  ),
];

test('DC-47 DC-60 DC-77 authorize runs first in the one repeatable-read transaction that reads the whole file', async () => {
  const fake = scriptedDatabase(fileRead('hello'));
  let authorizations = 0;
  const fs = createDocumentCollectionServices().mountEdition(fake.db, {
    edition: ref,
    authorize: () => {
      authorizations += 1;
      assert.equal(fake.queries().length, 0);
      return Promise.resolve();
    },
  });
  assert.equal(await fs.readFile('/a.md'), 'hello');
  assert.equal(authorizations, 1);
  assert.equal(beginsOf(fake).length, 1);
  assert.match(
    beginsOf(fake)[0]?.text ?? '',
    /isolation level repeatable read/i,
  );
});

test('DC-62 the view reports the document id of the body a read returned', async () => {
  const fake = scriptedDatabase(fileRead('hello'));
  const reads: unknown[] = [];
  const fs = createDocumentCollectionServices().mountEdition(fake.db, {
    edition: ref,
    authorize: () => Promise.resolve(),
    onRead: (read) => reads.push(read),
  });
  assert.equal(await fs.readFile('/a.md'), 'hello');
  assert.deepEqual(reads, [{ documentId: 'doc-1', path: 'a.md' }]);
});

test('DC-67 DC-76 indexed text that does not match its digest is never returned; with no committed body the file read fails', async () => {
  const fs = // No stored text answers the fallback decode.
    createDocumentCollectionServices().mountEdition(
      scriptedDatabase([
        ...fileRead('original', 'tampered'),
        storedChains(ref.collectionId, ['text-1'], []),
      ]).db,
      {
        edition: ref,
        authorize: () => Promise.resolve(),
      },
    );
  await assert.rejects(fs.readFile('/a.md'), CorruptContentError);
});

test('DC-61 writes refuse with PermissionError and no transaction opens', async () => {
  const fake = scriptedDatabase();
  const fs = createDocumentCollectionServices().mountEdition(fake.db, {
    edition: ref,
    authorize: () => Promise.resolve(),
  });
  assert.equal(fs.readOnly, true);
  for (const write of [
    () => fs.writeFile('/a', 'x'),
    () => fs.appendFile('/a', 'x'),
    () => fs.deleteFile('/a'),
    () => fs.copyFile('/a', '/b'),
    () => fs.moveFile('/a', '/b'),
    () => fs.mkdir('/d'),
    () => fs.rmdir('/d'),
  ]) {
    await assert.rejects(async () => write(), PermissionError);
  }
  assert.deepEqual(fake.statements, []);
});

test('DC-61 there is no resolveAbsolutePath or host path surface', async () => {
  const fake = scriptedDatabase([editionCheck(ref)]);
  const fs = createDocumentCollectionServices().mountEdition(fake.db, {
    edition: ref,
    authorize: () => Promise.resolve(),
  });
  assert.equal('resolveAbsolutePath' in fs, false);
  assert.equal(fs.basePath, undefined);
  assert.equal(Reflect.get(fs, 'realpath'), undefined);
  const info = await fs.getInfo?.();
  assert.doesNotMatch(JSON.stringify(info), /\/home|\/tmp|[A-Z]:\\/);
});

test('DC-60 readdir derives immediate children and directories from document paths', async () => {
  const stamp = '2026-01-01T00:00:00Z';
  const fake = scriptedDatabase([
    editionCheck(ref),
    liveDocuments(ref, [
      { path: 'a.md', utf8Bytes: 1, modifiedAt: stamp },
      { path: 'notes/b.md', utf8Bytes: 2, modifiedAt: stamp },
      { path: 'notes/deep/c.md', utf8Bytes: 3, modifiedAt: stamp },
    ]),
  ]);
  const fs = createDocumentCollectionServices().mountEdition(fake.db, {
    edition: ref,
    authorize: () => Promise.resolve(),
  });
  assert.deepEqual(await fs.readdir('/'), [
    { name: 'a.md', type: 'file', size: 1 },
    { name: 'notes', type: 'directory' },
  ]);
});

test('DC-61 a path that is not a valid document path is not found, never resolved', async () => {
  for (const bad of ['../etc/passwd', '/a/../b', 'a\\b', 'C:\\x', 'a\0b']) {
    // Only the edition check runs: looking a document up by that path would be refused.
    const fake = scriptedDatabase([editionCheck(ref)]);
    const fs = createDocumentCollectionServices().mountEdition(fake.db, {
      edition: ref,
      authorize: () => Promise.resolve(),
    });
    await assert.rejects(fs.readFile(bad), FileNotFoundError, bad);
    assert.equal(await fs.exists(bad), false, bad);
  }
});

test('DC-60 exists and stat answer for a file and for a directory derived from paths', async () => {
  const stamp = '2026-01-01T00:00:00Z';
  const file = {
    documentId: 'doc-1',
    textId: 'text-1',
    utf8Bytes: 5,
    modifiedAt: stamp,
  };
  const fs = (...reads: ExpectedStatement[]) =>
    createDocumentCollectionServices().mountEdition(
      scriptedDatabase([editionCheck(ref), ...reads]).db,
      {
        edition: ref,
        authorize: () => Promise.resolve(),
      },
    );
  const under = (folder: string, rows: Record<string, unknown>[]) => [
    liveDocuments(ref, rows, `${folder}/`),
    liveDocuments(ref, [], folder),
  ];
  const stat = await fs(liveDocuments(ref, [file], 'notes/a.md')).stat(
    '/notes/a.md',
  );
  assert.equal(stat.type, 'file');
  assert.equal(stat.size, 5);
  assert.equal(
    await fs(...under('notes', [{ path: 'notes/a.md' }])).exists('/notes'),
    true,
  );
  assert.equal(await fs(...under('missing', [])).exists('/missing'), false);
});
