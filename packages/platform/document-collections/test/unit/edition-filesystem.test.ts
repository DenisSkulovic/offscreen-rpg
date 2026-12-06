import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PermissionError } from '@mastra/core/workspace';
import {
  editionFilesystem,
  toLogicalPath,
} from '../../src/adapters/mastra-filesystem/edition-filesystem.js';
import type { Db, Tx } from '../../src/operations.js';

/** A transaction double: every query chain is recorded and resolves to canned rows. */
function fakeDb(rows: unknown[] = []) {
  const log: string[] = [];
  const txs: unknown[] = [];
  let queue = [...rows];
  const tx = new Proxy({} as object, {
    get(_target, method: string) {
      return () => {
        log.push(`query:${method}`);
        const chain: unknown = new Proxy(() => undefined, {
          get: (_t, key) =>
            key === 'then'
              ? (resolve: (value: unknown) => void) =>
                  resolve(queue.shift() ?? [])
              : () => chain,
        });
        return chain;
      };
    },
  });
  const db = {
    transaction: async (fn: (tx: Tx) => Promise<unknown>) => {
      log.push('begin');
      txs.push(tx);
      return fn(tx as Tx);
    },
  } as unknown as Db;
  return {
    db,
    log,
    txs,
    tx,
    reset: (next: unknown[]) => (queue = [...next]),
  };
}

const ref = {
  collectionId: '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c',
  edition: 2,
};

test('a throwing authorize refuses every read with no data query', async () => {
  const fake = fakeDb();
  const fs = editionFilesystem({
    db: fake.db,
    edition: ref,
    authorize: async () => {
      throw new Error('denied');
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

test('authorize receives the same transaction as the data read, first', async () => {
  const fake = fakeDb([
    [{ edition: 2 }],
    [{ digest: 'd1', utf8Bytes: 5, modifiedAt: '2026-01-01T00:00:00Z' }],
    { rows: [{ digest: 'd1', text: 'hello' }] },
  ]);
  const seen: unknown[] = [];
  const fs = editionFilesystem({
    db: fake.db,
    edition: ref,
    authorize: async (tx) => {
      seen.push(tx);
      assert.equal(
        fake.log.some((entry) => entry.startsWith('query:')),
        false,
      );
    },
  });
  assert.equal(await fs.readFile('/a.md'), 'hello');
  assert.deepEqual(seen, [fake.tx]);
  assert.equal(fake.txs.length, 1);
});

test('writes refuse with PermissionError and no transaction opens', async () => {
  const fake = fakeDb();
  const fs = editionFilesystem({
    db: fake.db,
    edition: ref,
    authorize: async () => {},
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

test('there is no resolveAbsolutePath or host path surface', async () => {
  const fake = fakeDb([[{ edition: 2 }]]);
  const fs = editionFilesystem({
    db: fake.db,
    edition: ref,
    authorize: async () => {},
  });
  assert.equal('resolveAbsolutePath' in fs, false);
  assert.equal(fs.basePath, undefined);
  assert.equal(fs.realpath, undefined);
  const info = await fs.getInfo?.();
  assert.doesNotMatch(JSON.stringify(info), /\/home|\/tmp|[A-Z]:\\/);
});

test('readdir derives immediate children and directories from document paths', async () => {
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
    authorize: async () => {},
  });
  assert.deepEqual(await fs.readdir('/'), [
    { name: 'a.md', type: 'file', size: 1 },
    { name: 'notes', type: 'directory' },
  ]);
});

test('paths that no document can have are not found, never resolved', () => {
  assert.equal(toLogicalPath('/'), '');
  assert.equal(toLogicalPath('a/b.md'), 'a/b.md');
  assert.equal(toLogicalPath('/a/b.md'), 'a/b.md');
  for (const bad of ['../etc/passwd', '/a/../b', 'a\\b', 'C:\\x', 'a\0b']) {
    assert.equal(toLogicalPath(bad), undefined, bad);
  }
});
