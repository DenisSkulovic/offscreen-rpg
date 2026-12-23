import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_BATCH_BYTES,
  MAX_BATCH_CHANGES,
  prepareBatch,
} from './batch.rules.js';

const uuid = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const create = (path: string, body = 'x') => ({
  kind: 'create',
  path,
  title: 'T',
  mediaType: 'text/markdown',
  body,
});
const batch = (changes: unknown[]) => ({
  collectionId: uuid,
  operationId: uuid,
  changes,
});
const kindOf = (input: unknown) => prepareBatch(input).kind;

test('DC-27 DC-85 two changes to one document, an empty batch or more than 256 changes is invalid-input', () => {
  assert.equal(kindOf(batch([create('a.md'), create('b.md')])), 'ok');
  assert.equal(
    kindOf(
      batch([
        { kind: 'remove', documentId: uuid, expectedVersionId: uuid },
        {
          kind: 'rename',
          documentId: uuid,
          expectedVersionId: uuid,
          path: 'z',
        },
      ]),
    ),
    'invalid-input',
  );
  assert.equal(kindOf(batch([])), 'invalid-input');
  assert.equal(prepareBatch(batch([]), { allowEmpty: true }).kind, 'ok');
  assert.equal(MAX_BATCH_CHANGES, 256);
  const creates = (n: number) =>
    batch(Array.from({ length: n }, (_, i) => create(`f${String(i)}`)));
  assert.equal(kindOf(creates(256)), 'ok');
  assert.equal(kindOf(creates(257)), 'invalid-input');
});

test('DC-85 the bodies of one batch hold at most 8 MiB together', () => {
  assert.equal(MAX_BATCH_BYTES, 8_388_608);
  const half = 'a'.repeat(4 * 1024 * 1024);
  assert.equal(kindOf(batch([create('a', half), create('b', half)])), 'ok');
  assert.equal(
    kindOf(batch([create('a', half), create('b', `${half}a`)])),
    'invalid-input',
  );
});

test('DC-17 DC-19 a bad path or body is invalid-input and names its change, never its text', () => {
  const result = prepareBatch(
    batch([create('a', 'secret-body\ud800'), create('a/../b', 'secret-two')]),
  );
  assert.ok(result.kind === 'invalid-input');
  assert.deepEqual(result.issues, [
    'changes.0.body: ill-formed',
    'changes.1.path: dot-segment',
  ]);
});

test('DC-83 a refused shape names fields and rules, never document text', () => {
  const result = prepareBatch({ ...batch([create('a', 'secret')]), x: 1 });
  assert.ok(result.kind === 'invalid-input');
  assert.match(result.issues[0] ?? '', /^\(input\): /);
  assert.doesNotMatch(JSON.stringify(result), /secret/);
});

test('DC-30 the batch digest input holds body hashes, not bodies, and is stable across retries', () => {
  const first = prepareBatch(batch([create('a.md', 'secret body')]));
  const second = prepareBatch(batch([create('a.md', 'secret body')]));
  assert.ok(first.kind === 'ok' && second.kind === 'ok');
  assert.ok(!JSON.stringify(first.batch.digestInput).includes('secret body'));
  assert.deepEqual(first.batch.digestInput, second.batch.digestInput);
});

test('DC-20 a rename is prepared as an update of the path alone, a create without labels has none', () => {
  const result = prepareBatch({
    ...batch([
      { kind: 'rename', documentId: uuid, expectedVersionId: uuid, path: 'z' },
      create('n.md'),
    ]),
    baseEdition: 2,
    title: 'Name',
  });
  assert.ok(result.kind === 'ok');
  assert.equal(result.batch.baseEdition, 2);
  assert.equal(result.batch.title, 'Name');
  const [renamed, created] = result.batch.changes;
  assert.deepEqual(renamed, {
    kind: 'update',
    documentId: uuid,
    expectedVersionId: uuid,
    path: 'z',
  });
  assert.ok(created?.kind === 'create');
  assert.deepEqual(created.labels, []);
});
