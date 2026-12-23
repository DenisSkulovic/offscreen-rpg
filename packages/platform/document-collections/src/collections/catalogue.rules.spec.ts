import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bindListCursor,
  clampPageLimit,
  decodeListCursor,
  encodeListCursor,
  validateNameQuery,
} from './catalogue.rules.js';

const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const alice = { userId: 'alice' };
const encode = (value: unknown) =>
  Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

test('DC-87 a page holds 50 items unless asked, never fewer than 1 or more than 100', () => {
  for (const [asked, held] of [
    [undefined, 50],
    [0, 50],
    [Number.NaN, 50],
    [-3, 1],
    [1, 1],
    [2.9, 2],
    [100, 100],
    [101, 100],
  ] as const) {
    assert.equal(clampPageLimit(asked), held, String(asked));
  }
});

test('DC-48 DC-88 a filter over 200 UTF-16 units, with NUL or a lone surrogate, is invalid-query', () => {
  for (const [q, reason] of [
    ['a'.repeat(201), 'too-long'],
    ['a'.repeat(199) + '\u{10000}', 'too-long'],
    ['a\0b', 'nul'],
    ['\ud800', 'nul'],
    ['\udfff', 'nul'],
    ['\udc00\ud800', 'nul'],
    ['a\ud801b', 'nul'],
  ] as const) {
    assert.deepEqual(
      validateNameQuery(q),
      { ok: false, result: { kind: 'invalid-query', reason } },
      JSON.stringify(q),
    );
  }
});

test('DC-48 DC-88 no filter, supplementary characters and a filter of 200 units are accepted', () => {
  assert.deepEqual(validateNameQuery(undefined), { ok: true, q: '' });
  for (const q of [
    '',
    '\u{10000}',
    '\u{10ffff}',
    'a\u{1f600}',
    'a'.repeat(198) + '\u{10000}',
    'a'.repeat(200),
  ]) {
    assert.deepEqual(validateNameQuery(q), { ok: true, q }, JSON.stringify(q));
  }
});

test('DC-48 a continuation resumes after its title and id and is bound to the actor, scope and filter', () => {
  const binding = bindListCursor(alice, 'mine', 'a');
  const key = { title: 'Alpha', collectionId: ID };
  const cursor = encodeListCursor(binding, key);
  assert.deepEqual(decodeListCursor(cursor, binding), key);
  for (const other of [
    bindListCursor({ userId: 'bob' }, 'mine', 'a'),
    bindListCursor(alice, 'shared', 'a'),
    bindListCursor(alice, 'mine', 'b'),
  ]) {
    assert.equal(decodeListCursor(cursor, other), undefined);
  }
});

test('DC-48 a malformed continuation is not a position', () => {
  const binding = bindListCursor(alice, 'mine', '');
  const good = { h: binding, t: 'a', c: ID };
  assert.deepEqual(decodeListCursor(encode(good), binding), {
    title: 'a',
    collectionId: ID,
  });
  assert.equal(
    decodeListCursor(encode({ ...good, t: 'a'.repeat(200) }), binding)?.title
      .length,
    200,
  );
  for (const cursor of [
    encode({ ...good, t: '' }),
    encode({ ...good, t: 'a'.repeat(201) }),
    encode({ ...good, t: 7 }),
    encode({ ...good, c: 'not-a-uuid' }),
    encode({ ...good, c: 7 }),
    encode({ ...good, extra: 1 }),
    'not-valid!!!',
    '',
    'e30',
    Buffer.from('{', 'utf8').toString('base64url'),
    encode(null),
    encode([]),
    encode({ h: 'x', t: 'a', c: 'a', extra: 1 }),
    encode({ h: 'x', t: 'a', c: 'a' }),
    'a'.repeat(5000),
  ]) {
    assert.equal(
      decodeListCursor(cursor, binding),
      undefined,
      cursor.slice(0, 30),
    );
  }
});

test('DC-48 a page that ends on any title a collection may have can be continued', () => {
  const at = (title: string) =>
    decodeListCursor(
      encodeListCursor('binding', { title, collectionId: ID }),
      'binding',
    );
  // A title's bound is 200 characters (DC-86); each of these takes two UTF-16 units.
  const longest = '😀'.repeat(200);
  assert.deepEqual(at(longest), { title: longest, collectionId: ID });
  assert.equal(at(`${longest}a`), undefined);
});
