import { expect, test } from 'vitest';
import { cursorBinding, decodeCursor, encodeCursor } from './cursor.rules.js';

const ref = {
  collectionId: '00000000-0000-4000-8000-000000000001',
  edition: 3,
};
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const binding = cursorBinding(ref, 'content', 'dragon');
const good = { h: binding, p: 'a', d: ID, s: '1' };

function forge(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

test.each([
  { score: '0.0607927' },
  { score: '1' },
  { score: '6.08e-02' },
  { score: '1E+2' },
])(
  'DC-50 a content search resumes after a hit with the score $score',
  ({ score }) => {
    const key = { score, path: 'a/b.md', documentId: ID };

    const cursor = encodeCursor(binding, key);

    expect(decodeCursor(cursor, binding, 'content')).toStrictEqual(key);
  },
);

test('DC-51 a metadata search resumes after a path and id', () => {
  const key = { path: 'a', documentId: ID };

  const cursor = encodeCursor(binding, key);

  expect(decodeCursor(cursor, binding, 'metadata')).toStrictEqual(key);
});

test.each([
  { name: 'query', other: cursorBinding(ref, 'content', 'other') },
  { name: 'mode', other: cursorBinding(ref, 'metadata', 'dragon') },
  {
    name: 'edition',
    other: cursorBinding({ ...ref, edition: 4 }, 'content', 'dragon'),
  },
  {
    name: 'collection',
    other: cursorBinding({ ...ref, collectionId: ID }, 'content', 'dragon'),
  },
])(
  'DC-50 DC-53 DC-115 a continuation of another $name is not a position',
  ({ other }) => {
    const cursor = encodeCursor(binding, {
      score: '1',
      path: 'a',
      documentId: ID,
    });

    expect(decodeCursor(cursor, other, 'content')).toBe(undefined);
  },
);

test.each([
  { mode: 'metadata', key: { score: '1', path: 'a', documentId: ID } },
  { mode: 'content', key: { path: 'a', documentId: ID } },
] as const)(
  'DC-53 DC-115 a position of the other mode is none of the $mode search',
  ({ mode, key }) => {
    const cursor = encodeCursor(binding, key);

    expect(decodeCursor(cursor, binding, mode)).toBe(undefined);
  },
);

test.each([
  { name: 'that is empty', cursor: '' },
  { name: 'that is no base64url', cursor: 'not base64!' },
  { name: 'without a field', cursor: 'e30' },
  { name: 'that is a list', cursor: forge([]) },
  {
    name: 'with an id that is no UUID',
    cursor: forge({ ...good, d: 'nope' }),
  },
  { name: 'with the score NaN', cursor: forge({ ...good, s: 'NaN' }) },
  { name: 'with a negative score', cursor: forge({ ...good, s: '-1' }) },
  { name: 'with a score that is no text', cursor: forge({ ...good, s: 1 }) },
  { name: 'with a further field', cursor: forge({ ...good, x: 1 }) },
  { name: 'with an empty path', cursor: forge({ ...good, p: '' }) },
  { name: 'with a path that is no text', cursor: forge({ ...good, p: 7 }) },
  {
    name: 'with a path over 320 units',
    cursor: forge({ ...good, p: 'a'.repeat(321) }),
  },
  { name: 'over 4,096 characters', cursor: 'a'.repeat(4097) },
])('DC-53 DC-115 a continuation $name is not a position', ({ cursor }) => {
  expect(decodeCursor(cursor, binding, 'content')).toBe(undefined);
});

test('DC-53 DC-86 a position on a path of 320 units is read', () => {
  const path = 'a'.repeat(320);

  const key = decodeCursor(forge({ ...good, p: path }), binding, 'content');

  expect(key).toStrictEqual({ score: '1', path, documentId: ID });
});
