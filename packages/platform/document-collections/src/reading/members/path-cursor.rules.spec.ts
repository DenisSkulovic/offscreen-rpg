import { expect, test } from 'vitest';
import { decodePathCursor, encodePathCursor } from './path-cursor.rules.js';

const view = ['c', 2];

function forge(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

test('DC-40 a continuation resumes after its path in the same view', () => {
  const cursor = encodePathCursor(view, 'a/b.md');

  expect(decodePathCursor(view, cursor)).toBe('a/b.md');
});

test.each([
  { name: 'of another view', cursor: encodePathCursor(['c', 3], 'a.md') },
  { name: 'that is no base64url', cursor: '!!' },
  {
    name: 'that is no JSON',
    cursor: Buffer.from('{', 'utf8').toString('base64url'),
  },
  { name: 'that is null', cursor: forge(null) },
  { name: 'that is a number', cursor: forge(7) },
  { name: 'without its view', cursor: forge({ p: 'a.md' }) },
  { name: 'with a forged view', cursor: forge({ h: 'x', p: 'a.md' }) },
  { name: 'with NUL in its path', cursor: encodePathCursor(view, 'a\0b') },
  {
    name: 'over 4,096 characters',
    cursor: encodePathCursor(view, 'p'.repeat(4000)),
  },
])('DC-40 DC-53 a continuation $name is not a position', ({ cursor }) => {
  expect(decodePathCursor(view, cursor)).toBe(undefined);
});

// (not built)
test.todo(
  'DC-159 a continuation of a preview does not hold the path it goes on after',
);
