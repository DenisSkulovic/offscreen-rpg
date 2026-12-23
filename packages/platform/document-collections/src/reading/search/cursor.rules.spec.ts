import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cursorBinding,
  decodeCursor,
  encodeCursor,
  readCursorPayload,
} from './cursor.rules.js';

const ref = {
  collectionId: '00000000-0000-4000-8000-000000000001',
  edition: 3,
};
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const binding = cursorBinding(ref, 'content', 'dragon');
const forge = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

test('DC-50 cursors round-trip in both modes', () => {
  const key = { score: '0.0607927', path: 'a/b.md', documentId: ID };
  assert.deepEqual(
    decodeCursor(encodeCursor(binding, key), binding, 'content'),
    key,
  );
  for (const score of ['1', '6.08e-02', '1E+2']) {
    assert.equal(
      decodeCursor(encodeCursor(binding, { ...key, score }), binding, 'content')
        ?.score,
      score,
    );
  }
  const meta = encodeCursor(binding, { path: 'a', documentId: ID });
  assert.deepEqual(decodeCursor(meta, binding, 'metadata'), {
    path: 'a',
    documentId: ID,
  });
});

test('DC-50 DC-53 a cursor of another mode, query, edition or collection is refused', () => {
  const key = { score: '1', path: 'a', documentId: ID };
  const cursor = encodeCursor(binding, key);
  const meta = encodeCursor(binding, { path: 'a', documentId: ID });
  assert.equal(decodeCursor(cursor, binding, 'metadata'), undefined);
  assert.equal(decodeCursor(meta, binding, 'content'), undefined);
  for (const other of [
    cursorBinding(ref, 'content', 'other'),
    cursorBinding(ref, 'metadata', 'dragon'),
    cursorBinding({ ...ref, edition: 4 }, 'content', 'dragon'),
    cursorBinding({ ...ref, collectionId: ID }, 'content', 'dragon'),
  ]) {
    assert.equal(decodeCursor(cursor, other, 'content'), undefined);
  }
});

test('DC-53 every malformed cursor is refused', () => {
  for (const bad of [
    '',
    'not base64!',
    'e30',
    forge([]),
    forge({ h: binding, p: 'a', d: 'nope', s: '1' }),
    forge({ h: binding, p: 'a', d: ID, s: 'NaN' }),
    forge({ h: binding, p: 'a', d: ID, s: '-1' }),
    forge({ h: binding, p: 'a', d: ID, s: 1 }),
    forge({ h: binding, p: 'a', d: ID, s: '1', x: 1 }),
    forge({ h: binding, p: '', d: ID, s: '1' }),
    forge({ h: binding, p: 7, d: ID, s: '1' }),
    forge({ h: binding, p: 'a'.repeat(321), d: ID, s: '1' }),
    encodeCursor(binding, {
      score: '1',
      path: 'p'.repeat(5000),
      documentId: ID,
    }),
  ]) {
    assert.equal(
      decodeCursor(bad, binding, 'content'),
      undefined,
      bad.slice(0, 20),
    );
  }
  assert.equal(
    decodeCursor(
      forge({ h: binding, p: 'a'.repeat(320), d: ID, s: '1' }),
      binding,
      'content',
    )?.path.length,
    320,
  );
});

test('DC-53 a payload is one JSON object in at most 4,096 base64url characters', () => {
  assert.deepEqual(readCursorPayload(forge({ a: 1 })), { a: 1 });
  const long = forge({ a: 'x'.repeat(3100) });
  assert.ok(long.length > 4096);
  for (const bad of [
    long,
    forge(null),
    forge(7),
    forge([1]),
    Buffer.from('{').toString('base64url'),
    `${forge({ a: 1 })}=`,
  ]) {
    assert.equal(readCursorPayload(bad), undefined, bad.slice(0, 20));
  }
});
