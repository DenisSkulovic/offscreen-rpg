import { expect, test, vi } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import { FileNotFoundError, PermissionError } from '@mastra/core/workspace';
import {
  CorruptContentError,
  calculateDigest,
} from '@offscreen/text-versioning';
import {
  beginsOf,
  editionCheck,
  indexedTexts,
  liveDocuments,
  storedChains,
} from '../../../test/fixtures/statements.js';
import { makeTextService } from '../../../test/fixtures/text-service.js';
import { SnapshotService } from '../../operations/snapshot.service.js';
import { EditionFileService } from '../../reading/files/edition-file.service.js';
import { DocumentVersionRepository } from '../../versions/document-version.repository.js';
import { EditionRepository } from '../../versions/edition.repository.js';
import { EditionFilesystem } from './edition-filesystem.tool.js';
import type { EditionFilesystemOptions } from './edition-filesystem.tool.js';

const collectionId = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ref = { collectionId, edition: 2 };
const modifiedAt = '2026-01-01T00:00:00Z';
const file = {
  documentId: 'doc-1',
  textId: 'text-1',
  utf8Bytes: 5,
  modifiedAt,
};

/** The reads of one file whose stored body is `text`. */
function fileReads(text: string, indexed = text): ExpectedStatement[] {
  return [
    editionCheck(ref),
    liveDocuments(ref, [file], 'a.md'),
    indexedTexts(
      collectionId,
      ['text-1'],
      [{ text_id: 'text-1', digest: calculateDigest(text), text: indexed }],
    ),
  ];
}

function setup(
  statements: readonly ExpectedStatement[] = [],
  options: Partial<EditionFilesystemOptions> = {},
) {
  const versions = new DocumentVersionRepository();
  const files = new EditionFileService(
    new EditionRepository(),
    versions,
    makeTextService(),
  );
  const database = scriptedDatabase(statements);
  const editionFilesystem = new EditionFilesystem(
    database.db,
    new SnapshotService(),
    files,
    { edition: ref, authorize: () => Promise.resolve(), ...options },
  );
  return { editionFilesystem, database };
}

test.each([
  { read: 'readFile' },
  { read: 'readdir' },
  { read: 'exists' },
  { read: 'stat' },
  { read: 'getInfo' },
] as const)(
  'DC-47 DC-133 when the authorization of the consumer throws, $read reads nothing and gives its error',
  async ({ read }) => {
    const denied = new Error('denied');
    const { editionFilesystem, database } = setup([], {
      authorize: () => Promise.reject(denied),
    });

    const reading = editionFilesystem[read]('/a.md');

    await expect(reading).rejects.toBe(denied);
    expect(database.queries()).toStrictEqual([]);
  },
);

test('DC-47 DC-60 DC-77 DC-134 one repeatable-read transaction authorizes first and then reads the whole file', async () => {
  const askedBefore: number[] = [];
  const { editionFilesystem, database } = setup(fileReads('hello'), {
    authorize: () => {
      askedBefore.push(database.queries().length);
      return Promise.resolve();
    },
  });

  const text = await editionFilesystem.readFile('/a.md');

  expect(text).toBe('hello');
  expect(askedBefore).toStrictEqual([0]);
  expect(beginsOf(database).map((begin) => begin.text)).toStrictEqual([
    expect.stringMatching(/isolation level repeatable read/i),
  ]);
});

test('DC-62 the view reports the document whose text a read returned', async () => {
  const onRead = vi.fn();
  const { editionFilesystem } = setup(fileReads('hello'), { onRead });

  await editionFilesystem.readFile('/a.md');

  expect(onRead.mock.calls).toStrictEqual([
    [{ documentId: 'doc-1', path: 'a.md' }],
  ]);
});

test('DC-62 DC-76 a read whose body cannot be verified fails and reports no document', async () => {
  const onRead = vi.fn();
  const { editionFilesystem } = setup(
    [
      ...fileReads('original', 'tampered'),
      storedChains(collectionId, ['text-1'], []),
    ],
    { onRead },
  );

  const reading = editionFilesystem.readFile('/a.md');

  await expect(reading).rejects.toThrow(CorruptContentError);
  expect(onRead).not.toHaveBeenCalled();
});

test.each([
  { read: 'readFile' },
  { read: 'exists' },
  { read: 'stat' },
  { read: 'readdir' },
] as const)(
  'DC-39 DC-123 in a missing edition $read finds nothing and reads nothing more',
  async ({ read }) => {
    const { editionFilesystem } = setup([editionCheck(ref, false)]);

    const reading = editionFilesystem[read]('/a.md');

    await expect(reading).rejects.toThrow(FileNotFoundError);
  },
);

test.each([
  { write: 'writeFile' },
  { write: 'appendFile' },
  { write: 'deleteFile' },
  { write: 'copyFile' },
  { write: 'moveFile' },
  { write: 'mkdir' },
  { write: 'rmdir' },
] as const)(
  'DC-61 DC-123 $write is refused with the path and opens no transaction',
  async ({ write }) => {
    const { editionFilesystem, database } = setup();

    const writing = editionFilesystem[write]('/a');

    await expect(writing).rejects.toThrow(PermissionError);
    await expect(writing).rejects.toMatchObject({ path: '/a' });
    expect(database.statements).toStrictEqual([]);
  },
);

test('DC-60 DC-61 the view names its edition and says that it is read-only', async () => {
  const { editionFilesystem } = setup([editionCheck(ref)]);

  const info = await editionFilesystem.getInfo();

  expect(info).toStrictEqual({
    id: `edition:${collectionId}:2`,
    name: 'edition',
    provider: 'document-collections',
    status: 'ready',
    readOnly: true,
    metadata: { edition: 2 },
  });
});

test.each([
  { name: 'resolveAbsolutePath' },
  { name: 'realpath' },
  { name: 'basePath' },
  { name: 'grep' },
])('DC-61 DC-120 the view offers no $name', ({ name }) => {
  const { editionFilesystem } = setup();

  expect(editionFilesystem).not.toHaveProperty(name);
});

test.each([
  { path: '../etc/passwd' },
  { path: '/a/../b' },
  { path: 'a\\b' },
  { path: 'C:\\x' },
  { path: 'a\0b' },
])(
  'DC-61 DC-120 DC-144 the path "$path" is not found and never looked up',
  async ({ path }) => {
    const { editionFilesystem } = setup([editionCheck(ref)]);

    expect(await editionFilesystem.exists(path)).toBe(false);
    await expect(editionFilesystem.readFile(path)).rejects.toThrow(
      FileNotFoundError,
    );
  },
);

test('DC-60 a file of the view has the size of its document', async () => {
  const { editionFilesystem } = setup([
    editionCheck(ref),
    liveDocuments(ref, [file], 'notes/a.md'),
  ]);

  const stat = await editionFilesystem.stat('/notes/a.md');

  expect(stat).toMatchObject({ type: 'file', size: 5 });
});

test('DC-60 DC-119 a directory of the view lists the documents of the edition', async () => {
  const { editionFilesystem } = setup([
    editionCheck(ref),
    liveDocuments(ref, [
      { path: 'a.md', utf8Bytes: 1, modifiedAt },
      { path: 'notes/b.md', utf8Bytes: 2, modifiedAt },
    ]),
  ]);

  const entries = await editionFilesystem.readdir('/');

  expect(entries).toStrictEqual([
    { name: 'a.md', type: 'file', size: 1 },
    { name: 'notes', type: 'directory' },
  ]);
});
