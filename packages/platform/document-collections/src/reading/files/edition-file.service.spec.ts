import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Tx } from '@offscreen/db';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import {
  DirectoryNotFoundError,
  FileNotFoundError,
  IsDirectoryError,
  NotDirectoryError,
} from '@mastra/core/workspace';
import { calculateDigest } from '@offscreen/text-versioning';
import { createTextStore } from '@offscreen/text-versioning/store';
import {
  indexedTexts,
  liveDocuments,
} from '../../../test/fixtures/statements.js';
import { DocumentTextService } from '../../texts/document-text.service.js';
import { SearchTextRepository } from '../../texts/search-text.repository.js';
import { DocumentVersionRepository } from '../../versions/document-version.repository.js';
import { EditionRepository } from '../../versions/edition.repository.js';
import { EditionFileService } from './edition-file.service.js';

const versions = new DocumentVersionRepository();
const files = new EditionFileService(
  new EditionRepository(),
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
const { collectionId } = ref;

/** A database of these statements; reads run inside one transaction. */
function fakeTx(...expected: ExpectedStatement[]) {
  const fake = scriptedDatabase(expected);
  return {
    fake,
    within: <T>(read: (tx: Tx) => Promise<T>) => fake.db.transaction(read),
  };
}

const verified = (text: string) =>
  indexedTexts(
    collectionId,
    ['text-1'],
    [{ text_id: 'text-1', digest: calculateDigest(text), text }],
  );

const stamp = '2026-01-01T00:00:00Z';
const fileRow = {
  documentId: 'doc-1',
  textId: 'text-1',
  utf8Bytes: 5,
  modifiedAt: stamp,
};
const fileAt = (path: string, rows: Record<string, unknown>[] = [fileRow]) => ({
  ...liveDocuments(ref, rows, path),
  statement: /from "collection_document_version" .*"path" = /,
});
const anyUnder = (folder: string, found: boolean): ExpectedStatement => ({
  ...liveDocuments(
    ref,
    found ? [{ path: `${folder}/a` }] : [],
    `${folder}/`,
    1,
  ),
});

test('DC-60 a file is read by its logical path with its document id', async () => {
  const { within } = fakeTx(fileAt('a.md'), verified('hello'));
  assert.deepEqual(await within((tx) => files.readFile(tx, ref, '/a.md')), {
    documentId: 'doc-1',
    path: 'a.md',
    text: 'hello',
  });
});

test('DC-60 DC-61 reading a directory, a missing file or an invalid path fails by its kind', async () => {
  await assert.rejects(
    fakeTx(fileAt('dir', []), anyUnder('dir', true)).within((tx) =>
      files.readFile(tx, ref, '/dir'),
    ),
    IsDirectoryError,
  );
  await assert.rejects(
    fakeTx(fileAt('no', []), anyUnder('no', false)).within((tx) =>
      files.readFile(tx, ref, '/no'),
    ),
    FileNotFoundError,
  );
  const root = fakeTx();
  await assert.rejects(
    root.within((tx) => files.readFile(tx, ref, '/')),
    IsDirectoryError,
  );
  const invalid = fakeTx();
  await assert.rejects(
    invalid.within((tx) => files.readFile(tx, ref, '../x')),
    FileNotFoundError,
  );
  await assert.rejects(
    invalid.within((tx) => files.statFile(tx, ref, '../x')),
    FileNotFoundError,
  );
  await assert.rejects(
    invalid.within((tx) => files.readDirectory(tx, ref, '../x')),
    DirectoryNotFoundError,
  );
  assert.equal(
    await invalid.within((tx) => files.fileExists(tx, ref, '../x')),
    false,
  );
  assert.deepEqual(invalid.fake.queries(), []);
});

test('DC-60 exists answers for a file, a directory derived from paths, and neither', async () => {
  const exists = (path: string, ...reads: ExpectedStatement[]) =>
    fakeTx(...reads).within((tx) => files.fileExists(tx, ref, path));
  assert.equal(await exists('/notes/a.md', fileAt('notes/a.md')), true);
  assert.equal(
    await exists('/notes', fileAt('notes', []), anyUnder('notes', true)),
    true,
  );
  assert.equal(
    await exists('/missing', fileAt('missing', []), anyUnder('missing', false)),
    false,
  );
  assert.equal(await exists('/'), true);
});

test('DC-60 stat gives a file its size and date, and a directory the date of the edition', async () => {
  const stat = (path: string, ...reads: ExpectedStatement[]) =>
    fakeTx(...reads).within((tx) => files.statFile(tx, ref, path));
  const date = new Date(stamp);
  assert.deepEqual(await stat('/notes/a.md', fileAt('notes/a.md')), {
    name: 'a.md',
    path: '/notes/a.md',
    type: 'file',
    size: 5,
    createdAt: date,
    modifiedAt: date,
  });
  const created: ExpectedStatement = {
    statement: 'from "collection_edition"',
    values: [collectionId, 2],
    answer: [{ createdAt: stamp }],
  };
  assert.deepEqual(
    await stat('/n', fileAt('n', []), anyUnder('n', true), created),
    {
      name: 'n',
      path: '/n',
      type: 'directory',
      size: 0,
      createdAt: date,
      modifiedAt: date,
    },
  );
  assert.equal((await stat('/', created)).path, '/');
  await assert.rejects(
    stat('/no', fileAt('no', []), anyUnder('no', false)),
    FileNotFoundError,
  );
});

test('DC-60 a directory listing refuses a file and a folder with nothing under it; the root may be empty', async () => {
  const list = (path: string, ...reads: ExpectedStatement[]) =>
    fakeTx(...reads).within((tx) => files.readDirectory(tx, ref, path));
  await assert.rejects(list('/a.md', fileAt('a.md')), NotDirectoryError);
  await assert.rejects(
    list('/no', fileAt('no', []), liveDocuments(ref, [], 'no/')),
    DirectoryNotFoundError,
  );
  assert.deepEqual(await list('/', liveDocuments(ref, [])), []);
  assert.deepEqual(
    await list(
      '/notes',
      fileAt('notes', []),
      liveDocuments(
        ref,
        [{ path: 'notes/b.md', utf8Bytes: 2, modifiedAt: stamp }],
        'notes/',
      ),
    ),
    [{ name: 'b.md', type: 'file', size: 2 }],
  );
});
