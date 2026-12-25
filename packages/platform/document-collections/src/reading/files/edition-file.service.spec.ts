import { expect, test } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import {
  DirectoryNotFoundError,
  FileNotFoundError,
  IsDirectoryError,
  NotDirectoryError,
} from '@mastra/core/workspace';
import { calculateDigest } from '@offscreen/text-versioning';
import {
  indexedTexts,
  liveDocuments,
} from '../../../test/fixtures/statements.js';
import { makeTextService } from '../../../test/fixtures/text-service.js';
import { DocumentVersionRepository } from '../../versions/document-version.repository.js';
import { EditionRepository } from '../../versions/edition.repository.js';
import { EditionFileService } from './edition-file.service.js';

const versions = new DocumentVersionRepository();

const files = new EditionFileService(
  new EditionRepository(),
  versions,
  makeTextService(),
);

const ref = {
  collectionId: '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c',
  edition: 2,
};

const { collectionId } = ref;

const stamp = '2026-01-01T00:00:00Z';

const fileRow = {
  documentId: 'doc-1',
  textId: 'text-1',
  utf8Bytes: 5,
  modifiedAt: stamp,
};

/** A database of these statements; reads run inside one transaction. */
function fakeTx(...expected: ExpectedStatement[]) {
  const fake = scriptedDatabase(expected);
  return {
    fake,
    within: <T>(read: (tx: Tx) => Promise<T>) => fake.db.transaction(read),
  };
}

function verified(text: string): ExpectedStatement {
  return indexedTexts(
    collectionId,
    ['text-1'],
    [{ text_id: 'text-1', digest: calculateDigest(text), text }],
  );
}

function fileAt(
  path: string,
  rows: Record<string, unknown>[] = [fileRow],
): ExpectedStatement {
  return {
    ...liveDocuments(ref, rows, path),
    statement: /from "collection_document_version" .*"path" = /,
  };
}

function anyUnder(folder: string, found: boolean): ExpectedStatement {
  return {
    ...liveDocuments(
      ref,
      found ? [{ path: `${folder}/a` }] : [],
      `${folder}/`,
      1,
    ),
  };
}

test('DC-60 a file is read by its logical path with its document id', async () => {
  const { within } = fakeTx(fileAt('a.md'), verified('hello'));
  expect(await within((tx) => files.readFile(tx, ref, '/a.md'))).toStrictEqual({
    documentId: 'doc-1',
    path: 'a.md',
    text: 'hello',
  });
});

test('DC-60 DC-61 reading a directory, a missing file or an invalid path fails by its kind', async () => {
  await expect(
    fakeTx(fileAt('dir', []), anyUnder('dir', true)).within((tx) =>
      files.readFile(tx, ref, '/dir'),
    ),
  ).rejects.toThrow(IsDirectoryError);
  await expect(
    fakeTx(fileAt('no', []), anyUnder('no', false)).within((tx) =>
      files.readFile(tx, ref, '/no'),
    ),
  ).rejects.toThrow(FileNotFoundError);
  const root = fakeTx();
  await expect(
    root.within((tx) => files.readFile(tx, ref, '/')),
  ).rejects.toThrow(IsDirectoryError);
  const invalid = fakeTx();
  await expect(
    invalid.within((tx) => files.readFile(tx, ref, '../x')),
  ).rejects.toThrow(FileNotFoundError);
  await expect(
    invalid.within((tx) => files.statFile(tx, ref, '../x')),
  ).rejects.toThrow(FileNotFoundError);
  await expect(
    invalid.within((tx) => files.readDirectory(tx, ref, '../x')),
  ).rejects.toThrow(DirectoryNotFoundError);
  expect(await invalid.within((tx) => files.fileExists(tx, ref, '../x'))).toBe(
    false,
  );
  expect(invalid.fake.queries()).toStrictEqual([]);
});

test('DC-60 exists answers for a file, a directory derived from paths, and neither', async () => {
  const exists = (path: string, ...reads: ExpectedStatement[]) =>
    fakeTx(...reads).within((tx) => files.fileExists(tx, ref, path));
  expect(await exists('/notes/a.md', fileAt('notes/a.md'))).toBe(true);
  expect(
    await exists('/notes', fileAt('notes', []), anyUnder('notes', true)),
  ).toBe(true);
  expect(
    await exists('/missing', fileAt('missing', []), anyUnder('missing', false)),
  ).toBe(false);
  expect(await exists('/')).toBe(true);
});

test('DC-60 stat gives a file its size and date, and a directory the date of the edition', async () => {
  const stat = (path: string, ...reads: ExpectedStatement[]) =>
    fakeTx(...reads).within((tx) => files.statFile(tx, ref, path));
  const date = new Date(stamp);
  expect(await stat('/notes/a.md', fileAt('notes/a.md'))).toStrictEqual({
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
  expect(
    await stat('/n', fileAt('n', []), anyUnder('n', true), created),
  ).toStrictEqual({
    name: 'n',
    path: '/n',
    type: 'directory',
    size: 0,
    createdAt: date,
    modifiedAt: date,
  });
  expect((await stat('/', created)).path).toBe('/');
  await expect(
    stat('/no', fileAt('no', []), anyUnder('no', false)),
  ).rejects.toThrow(FileNotFoundError);
});

test('DC-60 a directory listing refuses a file and a folder with nothing under it; the root may be empty', async () => {
  const list = (path: string, ...reads: ExpectedStatement[]) =>
    fakeTx(...reads).within((tx) => files.readDirectory(tx, ref, path));
  await expect(list('/a.md', fileAt('a.md'))).rejects.toThrow(
    NotDirectoryError,
  );
  await expect(
    list('/no', fileAt('no', []), liveDocuments(ref, [], 'no/')),
  ).rejects.toThrow(DirectoryNotFoundError);
  expect(await list('/', liveDocuments(ref, []))).toStrictEqual([]);
  expect(
    await list(
      '/notes',
      fileAt('notes', []),
      liveDocuments(
        ref,
        [{ path: 'notes/b.md', utf8Bytes: 2, modifiedAt: stamp }],
        'notes/',
      ),
    ),
  ).toStrictEqual([{ name: 'b.md', type: 'file', size: 2 }]);
});
