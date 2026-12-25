import { expect, test } from 'vitest';
import { readCursorPayload } from './cursor-payload.rules.js';

function forge(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

test('DC-113 DC-115 a payload is one JSON object', () => {
  expect(readCursorPayload(forge({ a: 1 }))).toStrictEqual({ a: 1 });
});

test('DC-113 DC-115 a payload of exactly 4,096 characters is read', () => {
  const longest = forge({ a: 'x'.repeat(3064) });

  const payload = readCursorPayload(longest);

  expect(longest.length).toBe(4096);
  expect(payload).toStrictEqual({ a: 'x'.repeat(3064) });
});

test.each([
  { name: 'over 4,096 characters', cursor: forge({ a: 'x'.repeat(3065) }) },
  { name: 'of null', cursor: forge(null) },
  { name: 'of a number', cursor: forge(7) },
  { name: 'of a list', cursor: forge([1]) },
  {
    name: 'that is no JSON',
    cursor: Buffer.from('{').toString('base64url'),
  },
  { name: 'with padding', cursor: `${forge({ a: 1 })}=` },
])('DC-113 DC-115 a payload $name is not read', ({ cursor }) => {
  expect(readCursorPayload(cursor)).toBe(undefined);
});
