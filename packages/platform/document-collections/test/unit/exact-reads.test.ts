import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listDocumentsAt, readDocumentAt } from '../../src/index.js';
import type { Tx } from '../../src/operations.js';

/** A transaction double: every query is recorded and resolves to canned rows. */
function fakeTx(rows: unknown[] = []) {
  const log: string[] = [];
  const queue = [...rows];
  const tx = new Proxy({} as object, {
    get(_target, method: string) {
      return () => {
        log.push(method);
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
  }) as Tx;
  return { tx, log };
}

const ref = {
  collectionId: '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c',
  edition: 2,
};
const allow = async (): Promise<void> => undefined;

test('a throwing authorize refuses both exact reads before any query', async () => {
  const fake = fakeTx();
  const authorize = async () => {
    throw new Error('denied');
  };
  await assert.rejects(
    readDocumentAt(fake.tx, { ref, documentId: 'd', authorize }),
    /denied/,
  );
  await assert.rejects(listDocumentsAt(fake.tx, { ref, authorize }), /denied/);
  assert.deepEqual(fake.log, []);
});

test('a missing edition is not available and reads no document', async () => {
  const fake = fakeTx([[]]);
  assert.deepEqual(
    await readDocumentAt(fake.tx, { ref, documentId: 'd', authorize: allow }),
    { kind: 'not-available' },
  );
  assert.equal(fake.log.length, 1);
  const again = fakeTx([[]]);
  assert.deepEqual(await listDocumentsAt(again.tx, { ref, authorize: allow }), {
    kind: 'not-available',
  });
});

test('a version that is not live at the edition is not available', async () => {
  const fake = fakeTx([[{ edition: 2 }], []]);
  assert.deepEqual(
    await readDocumentAt(fake.tx, {
      ref,
      documentId: 'd',
      versionId: 'old',
      authorize: allow,
    }),
    { kind: 'not-available' },
  );
});

test('a list result maps rows and pages by the last path', async () => {
  const row = (path: string) => ({
    documentId: path,
    versionId: `v-${path}`,
    path,
    title: path,
    mediaType: 'text/markdown',
    labels: [],
    utf8Bytes: 1,
  });
  const fake = fakeTx([[{ edition: 2 }], [row('a'), row('b'), row('c')]]);
  const page = await listDocumentsAt(fake.tx, {
    ref,
    limit: 2,
    authorize: allow,
  });
  assert.equal(page.kind, 'ok');
  if (page.kind !== 'ok') return;
  assert.deepEqual(
    page.documents.map((d) => d.path),
    ['a', 'b'],
  );
  assert.equal(page.nextAfterPath, 'b');
});
