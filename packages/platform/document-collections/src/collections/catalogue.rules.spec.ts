import { expect, test } from 'vitest';
import {
  bindListCursor,
  decodeListCursor,
  encodeListCursor,
  validateNameQuery,
} from './catalogue.rules.js';

const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const alice = { userId: 'alice' };
const binding = bindListCursor(alice, 'mine', 'a');
const good = { h: binding, t: 'a', c: ID };

function forge(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

test.each([
  { name: 'over 200 units', filter: 'a'.repeat(201), reason: 'too_long' },
  {
    name: 'over 200 units by an emoji',
    filter: `${'a'.repeat(199)}\u{10000}`,
    reason: 'too_long',
  },
  { name: 'with NUL', filter: 'a\0b', reason: 'nul' },
  { name: 'that is a high surrogate', filter: '\ud800', reason: 'nul' },
  { name: 'that is a low surrogate', filter: '\udfff', reason: 'nul' },
  { name: 'of a reversed pair', filter: '\udc00\ud800', reason: 'nul' },
  { name: 'with a lone surrogate', filter: 'a\ud801b', reason: 'nul' },
])(
  'DC-48 DC-88 DC-113 a filter $name is an invalid query',
  ({ filter, reason }) => {
    expect(validateNameQuery(filter)).toStrictEqual({
      ok: false,
      result: { kind: 'invalid_query', reason },
    });
  },
);

test.each([
  { name: 'left out', filter: undefined, used: '' },
  { name: 'empty', filter: '', used: '' },
  { name: 'of an emoji', filter: 'a\u{1f600}', used: 'a\u{1f600}' },
  {
    name: 'of 200 units',
    filter: 'a'.repeat(200),
    used: 'a'.repeat(200),
  },
  {
    name: 'of 200 units that ends with an emoji',
    filter: `${'a'.repeat(198)}\u{10000}`,
    used: `${'a'.repeat(198)}\u{10000}`,
  },
])('DC-48 DC-88 a filter $name is accepted', ({ filter, used }) => {
  expect(validateNameQuery(filter)).toStrictEqual({ ok: true, q: used });
});

test('DC-48 a continuation resumes after its title and id', () => {
  const key = { title: 'Alpha', collectionId: ID };

  const cursor = encodeListCursor(binding, key);

  expect(decodeListCursor(cursor, binding)).toStrictEqual(key);
});

test.each([
  { name: 'actor', other: bindListCursor({ userId: 'bob' }, 'mine', 'a') },
  { name: 'scope', other: bindListCursor(alice, 'shared', 'a') },
  { name: 'filter', other: bindListCursor(alice, 'mine', 'b') },
])(
  'DC-48 DC-113 a continuation of another $name is not a position',
  ({ other }) => {
    const cursor = encodeListCursor(binding, {
      title: 'Alpha',
      collectionId: ID,
    });

    expect(decodeListCursor(cursor, other)).toBe(undefined);
  },
);

test.each([
  { name: 'with an empty title', cursor: forge({ ...good, t: '' }) },
  {
    name: 'with a title of 201 characters',
    cursor: forge({ ...good, t: 'a'.repeat(201) }),
  },
  { name: 'with a title that is no text', cursor: forge({ ...good, t: 7 }) },
  { name: 'with an id that is no UUID', cursor: forge({ ...good, c: 'x' }) },
  { name: 'with an id that is no text', cursor: forge({ ...good, c: 7 }) },
  { name: 'with an extra field', cursor: forge({ ...good, extra: 1 }) },
  { name: 'with no field', cursor: 'e30' },
  { name: 'that is no base64url', cursor: 'not-valid!!!' },
  { name: 'that is empty', cursor: '' },
  { name: 'that is null', cursor: forge(null) },
  { name: 'that is a list', cursor: forge([]) },
  { name: 'over 4,096 characters', cursor: 'a'.repeat(5000) },
])('DC-48 DC-113 a continuation $name is not a position', ({ cursor }) => {
  expect(decodeListCursor(cursor, binding)).toBe(undefined);
});

test('DC-48 DC-86 a page that ends on the longest title can be continued', () => {
  // A title holds 200 characters; each of these takes two UTF-16 units.
  const key = { title: '😀'.repeat(200), collectionId: ID };

  const cursor = encodeListCursor(binding, key);

  expect(decodeListCursor(cursor, binding)).toStrictEqual(key);
});

// (not built)
test.todo(
  'DC-159 a continuation of the catalogue does not hold the title it goes on after',
);
