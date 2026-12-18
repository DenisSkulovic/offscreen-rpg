import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeTransaction } from '../fixtures/fake-tx.js';
import { FileNotFoundError, PermissionError } from '@mastra/core/workspace';
import type { Db, Tx } from '@offscreen/db';
import { CorruptContentError, digestOf } from '@offscreen/text-versioning';
import { editionFilesystem } from '../../src/index.js';

/** A transaction double: every query chain is recorded and resolves to canned rows. */
function fakeDb(rows: unknown[] = []) {
  const log: string[] = [];
  const txs: unknown[] = [];
  let queue = [...rows];
  const tx = new Proxy(
    {},
    {
      get(_target, method: string) {
        return () => {
          log.push(`query:${method}`);
          const chain: unknown = new Proxy(() => undefined, {
            get: (_t, key) =>
              key === 'then'
                ? (resolve: (value: unknown) => void) => {
                    resolve(queue.shift() ?? []);
                  }
                : () => chain,
          });
          return chain;
        };
      },
    },
  );
  const isolation: unknown[] = [];
  const db = {
    transaction: async (
      fn: (tx: Tx) => Promise<unknown>,
      config?: { isolationLevel?: string },
    ) => {
      log.push('begin');
      txs.push(tx);
      isolation.push(config?.isolationLevel);
      return fn(fakeTransaction(tx));
    },
  } as unknown as Db;
  return {
    db,
    log,
    txs,
    isolation,
    tx,
    reset: (next: unknown[]) => (queue = [...next]),
  };
}

const ref = {
  collectionId: '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c',
  edition: 2,
};

test('DC-47 a throwing authorize refuses every read with no data query', async () => {
  const fake = fakeDb();
  const fs = editionFilesystem({
    db: fake.db,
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
  assert.deepEqual(
    fake.log.filter((entry) => entry.startsWith('query:')),
    [],
  );
  assert.equal(fake.log.filter((entry) => entry === 'begin').length, 5);
});

/** Canned answers for one readFile of `text` stored at a document of the edition. */
const fileRead = (text: string, indexed = text): unknown[] => [
  [{ edition: 2 }],
  [
    {
      documentId: 'doc-1',
      digest: digestOf(text),
      utf8Bytes: Buffer.byteLength(text),
      modifiedAt: '2026-01-01T00:00:00Z',
    },
  ],
  { rows: [{ digest: digestOf(text), text: indexed }] },
];

test('DC-47 DC-60 DC-77 authorize runs first in the one repeatable-read transaction that reads the whole file', async () => {
  const fake = fakeDb(fileRead('hello'));
  const seen: unknown[] = [];
  const fs = editionFilesystem({
    db: fake.db,
    edition: ref,
    authorize: (tx) => {
      seen.push(tx);
      assert.equal(
        fake.log.some((entry) => entry.startsWith('query:')),
        false,
      );
      return Promise.resolve();
    },
  });
  assert.equal(await fs.readFile('/a.md'), 'hello');
  assert.deepEqual(seen, [fake.tx]);
  assert.equal(fake.txs.length, 1);
  assert.deepEqual(fake.isolation, ['repeatable read']);
});

test('DC-62 the view reports the document id of the body a read returned', async () => {
  const fake = fakeDb(fileRead('hello'));
  const reads: unknown[] = [];
  const fs = editionFilesystem({
    db: fake.db,
    edition: ref,
    authorize: () => Promise.resolve(),
    onRead: (read) => reads.push(read),
  });
  assert.equal(await fs.readFile('/a.md'), 'hello');
  assert.deepEqual(reads, [{ documentId: 'doc-1', path: 'a.md' }]);
});

test('DC-67 DC-76 indexed text that does not match its digest is never returned; with no committed body the file read fails', async () => {
  const fs = editionFilesystem({
    // No committed content row answers the fallback decode.
    db: fakeDb([...fileRead('original', 'tampered'), { rows: [] }]).db,
    edition: ref,
    authorize: () => Promise.resolve(),
  });
  await assert.rejects(fs.readFile('/a.md'), CorruptContentError);
});

test('DC-61 writes refuse with PermissionError and no transaction opens', async () => {
  const fake = fakeDb();
  const fs = editionFilesystem({
    db: fake.db,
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
  assert.deepEqual(fake.log, []);
});

test('DC-61 there is no resolveAbsolutePath or host path surface', async () => {
  const fake = fakeDb([[{ edition: 2 }]]);
  const fs = editionFilesystem({
    db: fake.db,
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
  const fake = fakeDb([
    [{ edition: 2 }],
    [
      { path: 'a.md', utf8Bytes: 1, modifiedAt: stamp },
      { path: 'notes/b.md', utf8Bytes: 2, modifiedAt: stamp },
      { path: 'notes/deep/c.md', utf8Bytes: 3, modifiedAt: stamp },
    ],
  ]);
  const fs = editionFilesystem({
    db: fake.db,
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
    const fake = fakeDb([[{ edition: 2 }], [{ edition: 2 }]]);
    const fs = editionFilesystem({
      db: fake.db,
      edition: ref,
      authorize: () => Promise.resolve(),
    });
    await assert.rejects(fs.readFile(bad), FileNotFoundError, bad);
    assert.equal(await fs.exists(bad), false, bad);
    // Only the edition check ran: no document was looked up by that path.
    assert.equal(
      fake.log.filter((entry) => entry.startsWith('query:')).length,
      2,
      bad,
    );
  }
});

test('DC-60 exists and stat answer for a file and for a directory derived from paths', async () => {
  const stamp = '2026-01-01T00:00:00Z';
  const file = {
    documentId: 'doc-1',
    digest: 'd',
    utf8Bytes: 5,
    modifiedAt: stamp,
  };
  const fs = (rows: unknown[]) =>
    editionFilesystem({
      db: fakeDb(rows).db,
      edition: ref,
      authorize: () => Promise.resolve(),
    });
  const stat = await fs([[{ edition: 2 }], [file]]).stat('/notes/a.md');
  assert.equal(stat.type, 'file');
  assert.equal(stat.size, 5);
  assert.equal(
    await fs([[{ edition: 2 }], [], [{ path: 'notes/a.md' }]]).exists('/notes'),
    true,
  );
  assert.equal(await fs([[{ edition: 2 }], [], []]).exists('/missing'), false);
});
