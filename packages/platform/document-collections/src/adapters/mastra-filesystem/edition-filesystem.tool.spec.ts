import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { FileNotFoundError, PermissionError } from '@mastra/core/workspace';
import {
  CorruptContentError,
  calculateDigest,
} from '@offscreen/text-versioning';
import { createTextStore } from '@offscreen/text-versioning/store';
import {
  beginsOf,
  editionCheck,
  indexedTexts,
  liveDocuments,
  storedChains,
} from '../../../test/fixtures/statements.js';
import { SnapshotService } from '../../operations/snapshot.service.js';
import { EditionFileService } from '../../reading/files/edition-file.service.js';
import { DocumentTextService } from '../../texts/document-text.service.js';
import { SearchTextRepository } from '../../texts/search-text.repository.js';
import { DocumentVersionRepository } from '../../versions/document-version.repository.js';
import { EditionRepository } from '../../versions/edition.repository.js';
import {
  EditionFilesystem,
  type EditionFilesystemOptions,
} from './edition-filesystem.tool.js';

const versions = new DocumentVersionRepository();
const editions = new EditionRepository();
const files = new EditionFileService(
  editions,
  versions,
  new DocumentTextService(
    new SearchTextRepository(),
    versions,
    createTextStore(),
  ),
);

const ref = {
  collectionId: '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c',
  edition: 2,
};
const mount = (
  reads: ExpectedStatement[] = [],
  options: Partial<EditionFilesystemOptions> = {},
) => {
  const fake = scriptedDatabase(reads);
  const fs = new EditionFilesystem(
    fake.db,
    new SnapshotService(),
    files,
    editions,
    {
      edition: ref,
      authorize: () => Promise.resolve(),
      ...options,
    },
  );
  return { fake, fs };
};

test('DC-47 a throwing authorize refuses every read with no data query', async () => {
  const { fake, fs } = mount([], {
    authorize: () => Promise.reject(new Error('denied')),
  });
  for (const read of [
    () => fs.readFile('/a.md'),
    () => fs.readdir('/'),
    () => fs.exists('/a.md'),
    () => fs.stat('/a.md'),
    () => fs.getInfo(),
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
  let authorizations = 0;
  const { fake, fs } = mount(fileRead('hello'), {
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
  const reads: unknown[] = [];
  const { fs } = mount(fileRead('hello'), {
    onRead: (read) => reads.push(read),
  });
  assert.equal(await fs.readFile('/a.md'), 'hello');
  assert.deepEqual(reads, [{ documentId: 'doc-1', path: 'a.md' }]);
});

test('DC-62 DC-76 a read that fails reports no document and returns no text', async () => {
  const reads: unknown[] = [];
  const { fs } = mount(
    [
      ...fileRead('original', 'tampered'),
      // No stored text answers the fallback decode.
      storedChains(ref.collectionId, ['text-1'], []),
    ],
    { onRead: (read) => reads.push(read) },
  );
  await assert.rejects(fs.readFile('/a.md'), CorruptContentError);
  assert.deepEqual(reads, []);
});

test('DC-39 a missing edition reads nothing else and is not found', async () => {
  for (const run of ['readFile', 'exists', 'stat', 'readdir'] as const) {
    const { fs } = mount([editionCheck(ref, false)]);
    await assert.rejects(fs[run]('/a.md'), FileNotFoundError, run);
  }
});

test('DC-61 every write refuses with PermissionError naming the path and opens no transaction', async () => {
  const { fake, fs } = mount();
  assert.equal(fs.readOnly, true);
  for (const write of [
    () => fs.writeFile('/a'),
    () => fs.appendFile('/a'),
    () => fs.deleteFile('/a'),
    () => fs.copyFile('/a'),
    () => fs.moveFile('/a'),
    () => fs.mkdir('/a'),
    () => fs.rmdir('/a'),
    () => fs.writeFile(),
  ]) {
    await assert.rejects(
      async () => write(),
      (error: unknown) =>
        error instanceof PermissionError && /^\/a?$/.test(error.path),
    );
  }
  assert.deepEqual(fake.statements, []);
});

test('DC-60 DC-61 the view names its edition and has no host path surface', async () => {
  const { fs } = mount([editionCheck(ref)]);
  assert.equal(fs.id, `edition:${ref.collectionId}:2`);
  for (const absent of [
    'resolveAbsolutePath',
    'realpath',
    'basePath',
    'grep',
  ]) {
    assert.equal(Reflect.get(fs, absent), undefined, absent);
  }
  assert.equal('resolveAbsolutePath' in fs, false);
  const info = await fs.getInfo();
  assert.deepEqual(info, {
    id: fs.id,
    name: 'edition',
    provider: 'document-collections',
    status: 'ready',
    readOnly: true,
    metadata: { edition: 2 },
  });
});

test('DC-61 a path that is not a valid document path is not found, never resolved', async () => {
  for (const bad of ['../etc/passwd', '/a/../b', 'a\\b', 'C:\\x', 'a\0b']) {
    // Only the edition check runs: looking a document up by that path would be refused.
    const { fs } = mount([editionCheck(ref)]);
    await assert.rejects(fs.readFile(bad), FileNotFoundError, bad);
    assert.equal(await fs.exists(bad), false, bad);
  }
});

test('DC-60 stat and readdir answer from the documents of the mounted edition', async () => {
  const stamp = '2026-01-01T00:00:00Z';
  const file = {
    documentId: 'doc-1',
    textId: 'text-1',
    utf8Bytes: 5,
    modifiedAt: stamp,
  };
  const stat = await mount([
    editionCheck(ref),
    liveDocuments(ref, [file], 'notes/a.md'),
  ]).fs.stat('/notes/a.md');
  assert.equal(stat.type, 'file');
  assert.equal(stat.size, 5);
  const listed = await mount([
    editionCheck(ref),
    liveDocuments(ref, [
      { path: 'a.md', utf8Bytes: 1, modifiedAt: stamp },
      { path: 'notes/b.md', utf8Bytes: 2, modifiedAt: stamp },
    ]),
  ]).fs.readdir('/');
  assert.deepEqual(listed, [
    { name: 'a.md', type: 'file', size: 1 },
    { name: 'notes', type: 'directory' },
  ]);
});
